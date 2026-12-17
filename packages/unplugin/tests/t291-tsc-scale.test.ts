import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * t291: the generated tables must typecheck at 3000 registrations. The container is written by the real `tspc`
 * (ts-patch with the built transformer), as a consumer builds it. The four dispatch tables and the closed root sets
 * once held one typed literal element per registration, and `tspc` stopped with TS2590 ("union type too complex").
 */

const COUNT = 3000;

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../package.json'));
const tspc = require.resolve('ts-patch/bin/tspc.js');
const transformer = path.resolve(here, '../dist/transformer.cjs');
const syringeTypes = path.resolve(here, '../../neosyringe/dist/index.d.mts');

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 't291-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      outDir: 'out',
      paths: { '@djodjonx/neosyringe': [syringeTypes] },
      plugins: [{ transform: transformer, transformProgram: true }],
    },
    include: ['*.ts'],
  }));
  return dir;
}

function runTspc(dir: string): { status: number | null; stdout: string; stderr: string } {
  const ran = spawnSync(process.execPath, [tspc, '-p', 'tsconfig.json', '--pretty', 'false'], {
    cwd: dir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

const HEAD = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";

function classes(): string {
  return Array.from({ length: COUNT }, (_, index) => `export class K${index} { readonly slot = ${index}; }`).join('\n');
}

/** One open container of `COUNT` distinct classes. */
function classesSource(): string {
  const injections = Array.from({ length: COUNT }, (_, index) => `{ token: K${index} }`).join(', ');
  return `${HEAD}${classes()}
export const box = defineBuilderConfig({ name: 'Box', injections: [${injections}] });
`;
}

/** One open container of `COUNT` factory registrations, each a class token with its own factory. */
function factoriesSource(): string {
  const injections = Array.from({ length: COUNT }, (_, index) =>
    `{ token: K${index}, useFactory: true, dependencies: [], provider: () => new K${index}() }`).join(', ');
  return `${HEAD}${classes()}
export const box = defineBuilderConfig({ name: 'Box', injections: [${injections}] });
`;
}

/** One closed container whose roots are the `COUNT` classes. */
function closedSource(): string {
  const roots = Array.from({ length: COUNT }, (_, index) => `K${index}`).join(', ');
  const injections = Array.from({ length: COUNT }, (_, index) => `{ token: K${index} }`).join(', ');
  return `${HEAD}${classes()}
export const box = defineBuilderConfig({ name: 'Box', optimization: { mode: 'closed', roots: [${roots}] }, injections: [${injections}] });
`;
}

describe('t291 tspc at 3000 registrations', () => {
  it('t291 tspc builds one container of 3000 classes', () => {
    const dir = project({ 'container.ts': classesSource() });
    const ran = runTspc(dir);
    expect(`${ran.stdout}${ran.stderr}`).not.toContain('TS2590');
    expect(ran.status).toBe(0);
  }, 300_000);

  it('t291 tspc builds one container of 3000 factory registrations', () => {
    const dir = project({ 'container.ts': factoriesSource() });
    const ran = runTspc(dir);
    expect(`${ran.stdout}${ran.stderr}`).not.toContain('TS2590');
    expect(ran.status).toBe(0);
  }, 300_000);

  it('t291 the built JavaScript resolves index 0, 1500 and 2999', async () => {
    const dir = project({ 'container.ts': classesSource() });
    const ran = runTspc(dir);
    expect(ran.status, `${ran.stdout}${ran.stderr}`).toBe(0);
    // The output is an ES module: its folder says so, and the module is loaded as `tspc` wrote it.
    writeFileSync(path.join(dir, 'out/package.json'), JSON.stringify({ type: 'module' }));
    const built: Record<string, unknown> = await import(pathToFileURL(path.join(dir, 'out/container.js')).href);
    const box = built['box'] as { resolve(token: unknown): unknown; destroy(): Promise<void> };
    try {
      for (const index of [0, 1500, 2999]) {
        const token = built[`K${index}`] as new () => { slot: number };
        const first = box.resolve(token);
        expect(first).toBeInstanceOf(token);
        expect((first as { slot: number }).slot).toBe(index);
        expect(box.resolve(token)).toBe(first);
      }
    } finally {
      void box.destroy();
    }
  }, 300_000);

  it('t291 tspc builds a closed container of 3000 roots', () => {
    const dir = project({ 'container.ts': closedSource() });
    const ran = runTspc(dir);
    expect(`${ran.stdout}${ran.stderr}`).not.toContain('TS2590');
    expect(ran.status).toBe(0);
  }, 300_000);
});
