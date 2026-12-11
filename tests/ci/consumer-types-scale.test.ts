import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { assertTarballFromBuild } from '../../scripts/ci/lib/tarball-proof.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'scripts/ci/consumer-types-scale.mjs');

function scale(args: readonly string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

const packageDir = path.join(root, 'packages/neosyringe');
const scratch: string[] = [];

/** A real `pnpm pack` tarball of the build on disk. The mtime guard of `--pack` alone is left to CI. */
function packedArchive(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-archive-'));
  scratch.push(dir);
  const packed = spawnSync('pnpm', ['pack', '--pack-destination', dir], {
    cwd: packageDir,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  expect(packed.status, `${packed.stdout}\n${packed.stderr}`).toBe(0);
  const tarball = readdirSync(dir).find((name) => name.endsWith('.tgz'));
  if (tarball === undefined) throw new Error('pnpm pack made no tarball');
  const archive = path.join(dir, tarball);
  expect(assertTarballFromBuild(archive, packageDir).distFiles).toBeGreaterThan(0);
  return archive;
}

describe('consumer-types scale', () => {
  afterEach(() => {
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('P1 1000 inline registrations have no TS2589', () => {
    const run = scale(['1000']);
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(output).not.toContain('TS2589');
    expect(run.status, output).toBe(0);
  }, 180_000);

  it('P2 10000 inline registrations have no TS2589', () => {
    const run = scale(['10000']);
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(output).not.toContain('TS2589');
    expect(run.status, output).toBe(0);
  }, 180_000);

  it('P3b 10000 inline registrations with a bad factory at start, middle and end are refused at the bad entry', () => {
    for (const where of ['start', 'middle', 'end'] as const) {
      const run = scale(['10000', '--bad', where]);
      const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
      expect(output, where).not.toContain('TS2589');
      expect(run.status, output).toBe(0);
      // The script exits 0 only when the checker reported the bad entry itself (line or type named): `code=TS...` is its proof line.
      expect(output, where).toMatch(new RegExp(`ok bad=${where} line=\\d+ code=TS\\d+`));
    }
  }, 180_000);

  it('W12 1000 inline registrations from the packed archive have no TS2589', () => {
    const run = scale(['1000', '--pack', packedArchive()]);
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(output).not.toContain('TS2589');
    expect(run.status, output).toBe(0);
    expect(output).toContain('from=archive');
    expect(output).toContain('types=extracted/package/dist/index.d.mts');
  }, 180_000);

  it('W13 10000 inline registrations from the packed archive have no TS2589', () => {
    const run = scale(['10000', '--pack', packedArchive()]);
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(output).not.toContain('TS2589');
    expect(run.status, output).toBe(0);
    expect(output).toContain('from=archive');
    expect(output).toContain('types=extracted/package/dist/index.d.mts');
  }, 180_000);

  it('D1 1000 and 1100 distinct classes have no TS2590', () => {
    for (const size of ['1000', '1100']) {
      const run = scale([size, '--distinct']);
      const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
      expect(output, size).not.toContain('TS2590');
      expect(run.status, output).toBe(0);
      expect(output, size).toContain(`ok size=${size} from=source`);
    }
  }, 180_000);

  it('D2 10000 distinct classes from the source have no TS2590 and no TS2589', () => {
    const run = scale(['10000', '--distinct']);
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(output).not.toContain('TS2590');
    expect(output).not.toContain('TS2589');
    expect(run.status, output).toBe(0);
    expect(output).toContain('from=source');
  }, 300_000);

  it('D3 10000 distinct classes from the packed archive have no TS2590 and no TS2589', () => {
    const run = scale(['10000', '--distinct', '--pack', packedArchive()]);
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(output).not.toContain('TS2590');
    expect(output).not.toContain('TS2589');
    expect(run.status, output).toBe(0);
    expect(output).toContain('from=archive');
    expect(output).toContain('types=extracted/package/dist/index.d.mts');
  }, 300_000);

  it('D4 5000 distinct classes with a bad factory at start, middle and end are refused at the bad entry', () => {
    // The consumer file has 5000 import lines and 3 header lines before its first row.
    const lines = { start: 5004, middle: 7504, end: 10003 } as const;
    for (const where of ['start', 'middle', 'end'] as const) {
      const run = scale(['5000', '--distinct', '--bad', where]);
      const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
      expect(output, where).not.toContain('TS2589');
      expect(run.status, output).toBe(0);
      expect(output, where).toMatch(new RegExp(`ok bad=${where} line=${lines[where]} code=TS\\d+`));
    }
  }, 300_000);
});
