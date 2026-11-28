#!/usr/bin/env node
// scripts/ci/candidate.mjs
// Packs every public package of a clean worktree once and writes the candidate manifest outside the repository:
//   node scripts/ci/candidate.mjs --out <dir> [--root <dir>]
// -> <dir>/archives/*.tgz and <dir>/candidate.json ({ sourceSha, packages: [{ name, version, sourceSha, integrity, file }] }).
// Does not build: it needs a prebuilt packages/*/dist. A dirty worktree is refused. The archives are the ones
// every later step installs (consumer-dist --candidate), so nothing is packed twice.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { artifactSetOf, integrityOf, packOnce, QualificationRefused, sourceShaOf } from './lib/candidate.mjs';

function option(name) {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
}

const repo = realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const root = realpathSync(path.resolve(option('--root') ?? repo));
const outArg = option('--out');

try {
  if (!outArg) throw new Error('usage: node scripts/ci/candidate.mjs --out <dir> [--root <dir>]');
  const out = path.resolve(outArg);
  mkdirSync(out, { recursive: true });
  const outReal = realpathSync(out);
  if (outReal === root || outReal.startsWith(`${root}${path.sep}`)) {
    throw new Error(`the output folder is inside the repository: ${outReal}`);
  }
  const sourceSha = sourceShaOf(root);
  const archives = path.join(outReal, 'archives');
  mkdirSync(archives, { recursive: true });
  const packagesDir = path.join(root, 'packages');
  const packages = [];
  for (const name of readdirSync(packagesDir).sort()) {
    const dir = path.join(packagesDir, name);
    if (!existsSync(path.join(dir, 'package.json'))) continue;
    if (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).private === true) continue;
    const packed = packOnce(dir, archives);
    packages.push({
      name: packed.name,
      version: packed.version,
      sourceSha,
      integrity: integrityOf(readFileSync(packed.tarball)),
      file: path.relative(outReal, packed.tarball).split(path.sep).join('/'),
    });
  }
  const manifest = { sourceSha, packages };
  writeFileSync(path.join(outReal, 'candidate.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`candidate ${sourceSha} ${artifactSetOf(manifest)} (${packages.length} archives)`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(error instanceof QualificationRefused ? `REFUSED: ${error.code}: ${message}` : message);
  process.exit(1);
}
