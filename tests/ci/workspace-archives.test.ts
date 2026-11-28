import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { integrityOf } from '../../scripts/ci/lib/candidate.mjs';
import { placeArchives } from './helpers/archives';

// B5 (topic 08, workspace-consumer): with NEOSYRINGE_CANDIDATE the mini-monorepo installs the archives of the candidate,
// not archives packed again from the build on disk. The installed workspace itself is tests/ci/workspace-consumer.test.ts.

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** A candidate folder with two real archives and their manifest; returns the manifest path and the archive files. */
function candidate(): { manifest: string; files: string[] } {
  const dir = temp('neosyringe-workspace-archives-');
  mkdirSync(path.join(dir, 'archives'));
  const packages = ['core', 'cli'].map((name) => {
    const folder = path.join(dir, 'build', name, 'package');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: `@acme/${name}`, version: '1.0.0' }));
    const file = `archives/djodjonx-neosyringe-${name}-1.0.0.tgz`;
    const packed = spawnSync('tar', ['-czf', path.join(dir, file), '-C', path.dirname(folder), 'package'], { encoding: 'utf8' });
    expect(packed.status, packed.stderr).toBe(0);
    return { name: `@acme/${name}`, version: '1.0.0', sourceSha: 'a'.repeat(40), integrity: integrityOf(readFileSync(path.join(dir, file))), file };
  });
  const manifest = path.join(dir, 'candidate.json');
  writeFileSync(manifest, JSON.stringify({ sourceSha: 'a'.repeat(40), packages }));
  return { manifest, files: packages.map((pkg) => path.join(dir, pkg.file)) };
}

describe('B5 workspace-consumer archives', () => {
  it('G12 with a candidate manifest the archives are the candidate ones, byte for byte, and nothing is packed', () => {
    const { manifest, files } = candidate();
    const dest = temp('neosyringe-workspace-dest-');
    // The repository named here has no package: packing from it would throw.
    const source = placeArchives(dest, manifest, path.join(dest, 'no-repository'), ['core', 'cli']);
    expect(source).toBe('candidate');
    expect(readdirSync(dest).sort()).toEqual(files.map((file) => path.basename(file)).sort());
    for (const file of files) expect(readFileSync(path.join(dest, path.basename(file)))).toEqual(readFileSync(file));
  });

  it('G12 without a candidate manifest the archives are packed from the repository build, and a missing build is an error', () => {
    const dest = temp('neosyringe-workspace-dest-');
    expect(() => placeArchives(dest, undefined, path.join(dest, 'no-repository'), ['core'])).toThrow(/ENOENT/);
    expect(() => placeArchives(dest, '', path.join(dest, 'no-repository'), ['core'])).toThrow(/ENOENT/);
  });
});
