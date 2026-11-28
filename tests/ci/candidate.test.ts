import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  artifactSetOf,
  QualificationRefused,
  readCandidate,
  verifyCandidate,
} from '../../scripts/ci/lib/candidate.mjs';
import type { CandidateManifest, CandidatePackage } from '../../scripts/ci/lib/candidate.mjs';
import { isRecord, listField, parseJson, stringField } from './helpers/json';

// B1 (topic 08): a candidate is one source SHA and the archives packed from it. One changed byte, two source SHAs or a
// dirty worktree are refused with a named code and the message of the topic 08 reference. The fixtures are real
// tarballs in a folder outside the repository.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const candidateCli = path.join(root, 'scripts/ci/candidate.mjs');
const consumerDist = path.join(root, 'scripts/ci/consumer-dist.mjs');
const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The manifest `text`, each field read as what it must be. */
function manifestOf(text: string): CandidateManifest {
  const parsed = parseJson(text);
  if (!isRecord(parsed)) throw new Error('candidate.json is not an object');
  const packages = listField(parsed, 'packages', (entry): CandidatePackage | undefined => {
    if (!isRecord(entry)) return undefined;
    return {
      name: stringField(entry, 'name'),
      version: stringField(entry, 'version'),
      sourceSha: stringField(entry, 'sourceSha'),
      integrity: stringField(entry, 'integrity'),
      file: stringField(entry, 'file'),
    };
  });
  return { sourceSha: stringField(parsed, 'sourceSha'), packages };
}

function temp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function sha512(bytes: Uint8Array): string {
  return `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
}

/** A real `.tgz` of a one-file package, and its entry of the manifest. */
function archive(dir: string, name: string, version: string, sourceSha = SHA): CandidatePackage {
  const folder = path.join(dir, 'build', name.replace('/', '__'), 'package');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, version }));
  writeFileSync(path.join(folder, 'index.js'), `export const name = ${JSON.stringify(name)};\n`);
  mkdirSync(path.join(dir, 'archives'), { recursive: true });
  const file = `archives/${name.replace('/', '__')}-${version}.tgz`;
  const packed = spawnSync('tar', ['-czf', path.join(dir, file), '-C', path.dirname(folder), 'package'], { encoding: 'utf8' });
  expect(packed.status, packed.stderr).toBe(0);
  return { name, version, sourceSha, integrity: sha512(readFileSync(path.join(dir, file))), file };
}

/** A candidate folder: two archives and `candidate.json`. `mutate` edits the manifest before it is written. */
function candidateFolder(mutate: (manifest: { sourceSha: string; packages: CandidatePackage[] }) => void = () => {}): string {
  const dir = temp('neosyringe-candidate-');
  const manifest = {
    sourceSha: SHA,
    packages: [archive(dir, '@acme/one', '1.0.0'), archive(dir, '@acme/two', '2.0.0')],
  };
  mutate(manifest);
  writeFileSync(path.join(dir, 'candidate.json'), JSON.stringify(manifest, null, 2));
  return dir;
}

/** The refusal a call throws, as `{ code, message }`; fails when it throws something else or nothing. */
function refusalOf(call: () => unknown): { code: string; message: string } {
  try {
    call();
  } catch (error) {
    if (error instanceof QualificationRefused) return { code: error.code, message: error.message };
    throw error;
  }
  return expect.unreachable('the call did not throw');
}

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
  });
  expect(ran.status, `${ran.stdout}\n${ran.stderr}`).toBe(0);
  return ran.stdout.trim();
}

/** A committed git repository with one public package that has a source and a build, and nothing else. */
function fixtureRepo(): string {
  const repo = temp('neosyringe-candidate-repo-');
  const pkg = path.join(repo, 'packages/one');
  mkdirSync(path.join(pkg, 'src'), { recursive: true });
  writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({
    name: '@acme/one',
    version: '1.0.0',
    type: 'module',
    main: './dist/index.js',
    exports: { '.': { default: './dist/index.js' } },
  }));
  writeFileSync(path.join(pkg, 'src/index.ts'), 'export const one = 1;\n');
  mkdirSync(path.join(pkg, 'dist'), { recursive: true });
  writeFileSync(path.join(pkg, 'dist/index.js'), 'export const one = 1;\n');
  writeFileSync(path.join(repo, '.gitignore'), 'dist/\n');
  git(repo, 'init', '-q');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'fixture');
  return repo;
}

function runCandidate(args: readonly string[]) {
  const ran = spawnSync(process.execPath, [candidateCli, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  return { status: ran.status, output: `${ran.stdout}\n${ran.stderr}` };
}

describe('B1 candidate', () => {
  it('B1 one changed byte in an archive is refused as archive changed', () => {
    const dir = candidateFolder();
    const manifest = path.join(dir, 'candidate.json');
    expect(verifyCandidate(readCandidate(manifest))).toBe(true);
    const file = path.join(dir, 'archives/@acme__two-2.0.0.tgz');
    const bytes = readFileSync(file);
    const last = bytes.length - 1;
    bytes[last] = (bytes[last] ?? 0) ^ 1;
    writeFileSync(file, bytes);
    expect(refusalOf(() => verifyCandidate(readCandidate(manifest)))).toEqual({
      code: 'ARCHIVE_CHANGED',
      message: 'archive changed: @acme/two',
    });
  });

  it('B1 two source SHAs are refused as mixed source revisions', () => {
    const dir = candidateFolder((manifest) => {
      const [first, second] = manifest.packages;
      if (first === undefined || second === undefined) throw new Error('fixture has two packages');
      manifest.packages = [first, { ...second, sourceSha: OTHER_SHA }];
    });
    expect(refusalOf(() => verifyCandidate(readCandidate(path.join(dir, 'candidate.json'))))).toEqual({
      code: 'MIXED_SOURCE_SHA',
      message: 'mixed source revisions',
    });
  });

  it('B1 an archive that is gone is refused as archive changed', () => {
    const dir = candidateFolder();
    rmSync(path.join(dir, 'archives/@acme__one-1.0.0.tgz'));
    expect(refusalOf(() => readCandidate(path.join(dir, 'candidate.json')))).toEqual({
      code: 'ARCHIVE_CHANGED',
      message: 'archive changed: @acme/one',
    });
  });

  it('B1 a source SHA that is not 40 hex digits, an empty set and a repeated package are refused by name', () => {
    const read = (mutate: (manifest: { sourceSha: string; packages: CandidatePackage[] }) => void) =>
      refusalOf(() => verifyCandidate(readCandidate(path.join(candidateFolder(mutate), 'candidate.json'))));
    expect(read((manifest) => { manifest.sourceSha = 'abc123'; })).toEqual({
      code: 'INVALID_SOURCE_SHA',
      message: 'invalid source SHA',
    });
    expect(read((manifest) => { manifest.packages = []; })).toEqual({ code: 'NO_PACKAGES', message: 'no packages' });
    expect(read((manifest) => {
      const [first] = manifest.packages;
      if (first === undefined) throw new Error('fixture has packages');
      manifest.packages = [first, first];
    })).toEqual({ code: 'INVALID_PACKAGE_SET', message: 'invalid package set' });
    expect(read((manifest) => {
      const [first] = manifest.packages;
      if (first === undefined) throw new Error('fixture has packages');
      manifest.packages = [{ ...first, version: '' }];
    })).toEqual({ code: 'INVALID_PACKAGE_SET', message: 'invalid package set' });
  });

  it('B1 a required check that did not pass is refused as unverified', () => {
    const candidate = readCandidate(path.join(candidateFolder(), 'candidate.json'));
    expect(verifyCandidate({ ...candidate, checks: { lint: 'passed' } }, ['lint'])).toBe(true);
    expect(refusalOf(() => verifyCandidate({ ...candidate, checks: { lint: 'failed' } }, ['lint']))).toEqual({
      code: 'UNVERIFIED_CHECK',
      message: 'unverified check: lint',
    });
    expect(refusalOf(() => verifyCandidate(candidate, ['lint'])).code).toBe('UNVERIFIED_CHECK');
  });

  it('B1 the artifact set changes with any archive and not with the order of the manifest', () => {
    const dir = candidateFolder();
    const candidate = readCandidate(path.join(dir, 'candidate.json'));
    const set = artifactSetOf(candidate);
    expect(set).toMatch(/^sha512-/);
    expect(artifactSetOf({ packages: [...candidate.packages].reverse() })).toBe(set);
    const [first, second] = candidate.packages;
    if (first === undefined || second === undefined) throw new Error('fixture has two packages');
    expect(artifactSetOf({ packages: [first, { ...second, integrity: sha512(Buffer.from('other')) }] })).not.toBe(set);
    expect(artifactSetOf({ packages: [first] })).not.toBe(set);
  });

  it('B1 a dirty worktree is refused by candidate.mjs', () => {
    const repo = fixtureRepo();
    const out = temp('neosyringe-candidate-out-');
    writeFileSync(path.join(repo, 'packages/one/src/untracked.ts'), 'export const two = 2;\n');
    const ran = runCandidate(['--root', repo, '--out', out]);
    expect(ran.status).toBe(1);
    expect(ran.output).toContain('REFUSED: DIRTY_TREE: worktree is dirty');
    expect(existsSync(path.join(out, 'candidate.json'))).toBe(false);
  });

  it('B1 candidate.mjs packs a clean worktree once: the archive bytes equal the manifest', () => {
    const repo = fixtureRepo();
    const out = temp('neosyringe-candidate-out-');
    const ran = runCandidate(['--root', repo, '--out', out]);
    expect(ran.status, ran.output).toBe(0);
    expect(existsSync(path.join(out, 'candidate.json'))).toBe(true);
    const manifest = manifestOf(readFileSync(path.join(out, 'candidate.json'), 'utf8'));
    expect(manifest.sourceSha).toBe(git(repo, 'rev-parse', 'HEAD'));
    expect(manifest.packages.map((pkg) => [pkg.name, pkg.version, pkg.sourceSha])).toEqual([['@acme/one', '1.0.0', manifest.sourceSha]]);
    const [pkg] = manifest.packages;
    if (pkg === undefined) throw new Error('manifest has one package');
    expect(pkg.file).toBe('archives/acme-one-1.0.0.tgz');
    expect(pkg.integrity).toBe(sha512(readFileSync(path.join(out, pkg.file))));
    expect(verifyCandidate(readCandidate(path.join(out, 'candidate.json')))).toBe(true);
    expect(ran.output).toContain(`candidate ${manifest.sourceSha} ${artifactSetOf(manifest)}`);
  });

  it('B1 candidate.mjs refuses an output folder inside the repository', () => {
    const repo = fixtureRepo();
    const ran = runCandidate(['--root', repo, '--out', path.join(repo, 'out')]);
    expect(ran.status).toBe(1);
    expect(ran.output).toContain('the output folder is inside the repository');
  });

  it('B1 consumer-dist --candidate refuses a changed archive before it installs anything', () => {
    const dir = candidateFolder();
    const file = path.join(dir, 'archives/@acme__one-1.0.0.tgz');
    const bytes = readFileSync(file);
    const last = bytes.length - 1;
    bytes[last] = (bytes[last] ?? 0) ^ 1;
    writeFileSync(file, bytes);
    const ran = spawnSync(process.execPath, [consumerDist, '--candidate', path.join(dir, 'candidate.json')], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    expect(ran.status).toBe(1);
    expect(`${ran.stdout}\n${ran.stderr}`).toContain('archive changed: @acme/one');
    expect(`${ran.stdout}`).not.toContain('installed tarballs');
  }, 300_000);

  it('B2 consumer-dist installs the archives of a candidate without packing again and audits each installed package', () => {
    const source = readFileSync(consumerDist, 'utf8');
    expect(source).toContain("process.argv.indexOf('--candidate')");
    expect(source).toContain('verifyCandidate(candidate)');
    expect(source).toContain('none packed again');
    expect(source).toContain('assertPackedClean(dir)');
    // The pack of the default path sits in the other branch of the `--candidate` test.
    const candidateBranch = source.slice(source.indexOf("process.argv.indexOf('--candidate')"), source.indexOf('} else {', source.indexOf("process.argv.indexOf('--candidate')")));
    expect(candidateBranch).not.toContain("'pack'");
  });
});
