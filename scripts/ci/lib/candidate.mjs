// scripts/ci/lib/candidate.mjs
// A release candidate: one source SHA and the archives packed from it. verifyCandidate is the topic 08 reference core
// (implementation/src/reference/t08-release.mjs) without its topic 11 decision, which the global gate replaces.
// Every refusal is a QualificationRefused: the message is the one of the reference, `.code` names the cause.
import { createHash } from 'node:crypto';
import crossSpawn from 'cross-spawn';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { assertDistNewerThanSrc, assertTarballFromBuild, declaredEntries } from './tarball-proof.mjs';

/** A refusal of the qualification. `code` is stable, `message` says which archive, command or check. */
export class QualificationRefused extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'QualificationRefused';
    this.code = code;
  }
}

/** `sha512-` and the base64 digest of `bytes`, the format of an npm integrity field. */
export function integrityOf(bytes) {
  return `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
}

/**
 * Refuses a candidate that is not one build of one revision: a bad or mixed source SHA, a bad package set, an archive
 * whose bytes do not hash to the recorded integrity, a required check that did not pass. `packages[].bytes` are the
 * bytes on disk now (see readCandidate).
 */
export function verifyCandidate(candidate, requiredChecks = []) {
  if (!/^[a-f0-9]{40}$/.test(candidate.sourceSha ?? '')) {
    throw new QualificationRefused('INVALID_SOURCE_SHA', 'invalid source SHA');
  }
  if (!candidate.packages?.length) throw new QualificationRefused('NO_PACKAGES', 'no packages');
  const seen = new Set();
  for (const pkg of candidate.packages) {
    if (!pkg.name || !pkg.version || seen.has(pkg.name)) {
      throw new QualificationRefused('INVALID_PACKAGE_SET', 'invalid package set');
    }
    seen.add(pkg.name);
    if (pkg.sourceSha !== candidate.sourceSha) {
      throw new QualificationRefused('MIXED_SOURCE_SHA', 'mixed source revisions');
    }
    if (integrityOf(pkg.bytes) !== pkg.integrity) {
      throw new QualificationRefused('ARCHIVE_CHANGED', `archive changed: ${pkg.name}`);
    }
  }
  for (const check of requiredChecks) {
    if (candidate.checks?.[check] !== 'passed') {
      throw new QualificationRefused('UNVERIFIED_CHECK', `unverified check: ${check}`);
    }
  }
  return true;
}

/** The identity of the whole set: a digest of the sorted `name@version=integrity` lines. */
export function artifactSetOf(candidate) {
  const lines = candidate.packages
    .map((pkg) => `${pkg.name}@${pkg.version}=${pkg.integrity}`)
    .sort();
  return integrityOf(lines.join('\n'));
}

/**
 * The manifest at `manifestPath` with the bytes of each archive as they are on disk now. `file` is relative to the
 * manifest folder. An archive that is gone is an archive that changed.
 */
export function readCandidate(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const dir = path.dirname(path.resolve(manifestPath));
  const packages = (manifest.packages ?? []).map((pkg) => {
    const file = path.resolve(dir, pkg.file);
    if (!existsSync(file)) throw new QualificationRefused('ARCHIVE_CHANGED', `archive changed: ${pkg.name}`);
    return { ...pkg, file, bytes: readFileSync(file) };
  });
  return { ...manifest, packages, manifestPath: path.resolve(manifestPath) };
}

/** The commit of `root`, refused while the worktree has any change, staged, unstaged or untracked. */
export function sourceShaOf(root) {
  const git = (args) => crossSpawn.sync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const status = git(['status', '--porcelain']);
  if (status.status !== 0) throw new QualificationRefused('DIRTY_TREE', `not a git worktree: ${root}`);
  if (status.stdout.trim() !== '') throw new QualificationRefused('DIRTY_TREE', 'worktree is dirty');
  const head = git(['rev-parse', 'HEAD']);
  return head.stdout.trim();
}

/**
 * `pnpm pack` of `packageDir` into `destDir`, once, proved to carry the build on disk (a declared entry exists and is
 * newer than the sources, the dist files equal the disk). Returns the tarball path and the manifest of the package.
 * pack-archive.mjs `packFresh` needs a `types` field, which the CLI package does not have.
 */
export function packOnce(packageDir, destDir) {
  const pkg = JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
  const entries = declaredEntries(pkg);
  for (const rel of entries) {
    if (!existsSync(path.join(packageDir, rel))) {
      throw new Error(`prebuilt dist is missing: ${path.join(packageDir, rel)}. Build first.`);
    }
  }
  const packed = crossSpawn.sync('pnpm', ['pack', '--json', '--pack-destination', destDir], {
    cwd: packageDir,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (packed.status !== 0) throw new Error(`pnpm pack failed for ${pkg.name}\n${packed.stdout}\n${packed.stderr}`);
  const output = packed.stdout ?? '';
  const parsed = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
  const filename = parsed.filename ?? parsed.name;
  if (typeof filename !== 'string' || !filename.endsWith('.tgz')) throw new Error(`pnpm pack json has no tarball:\n${output}`);
  const tarball = path.isAbsolute(filename) ? filename : path.join(destDir, filename);
  for (const rel of entries) assertDistNewerThanSrc(path.join(packageDir, rel), path.join(packageDir, 'src'));
  assertTarballFromBuild(tarball, packageDir);
  return { tarball, name: pkg.name, version: pkg.version };
}
