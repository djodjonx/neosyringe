import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { neoSyringePlugin } from '../src/index';
import neoSyringeTransformer from '../src/transformer';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../package.json'));
const tspc = require.resolve('ts-patch/bin/tspc.js');
const transformer = path.resolve(here, '../dist/transformer.cjs');
const syringeTypes = path.resolve(here, '../../neosyringe/dist/index.d.mts');
const golden = readFileSync(path.join(here, 'fixtures/t03c2/valid.container.js.txt'), 'utf8');

const MISSING_TYPES = `export interface ILogger { log(m: string): string }
export class ConsoleLogger implements ILogger { log(m: string) { return "log:" + m; } }
export class Db { q() { return 1; } }
export class Unregistered { z = 1 }
export class UserService { constructor(readonly logger: ILogger, readonly db: Db) {} }
`;

const MISSING_CONTAINER = `import { defineBuilderConfig, useInterface } from "@djodjonx/neosyringe";
import { ConsoleLogger, Db, UserService, Unregistered, type ILogger } from "./types";
export const container = defineBuilderConfig({ name: "A", injections: [{ token: Db }, { token: UserService }] });
`;

const VALID_TYPES = `export interface ILogger { log(m: string): string }
export class ConsoleLogger implements ILogger { log(m: string) { return 'log:' + m; } }
export class Db { q() { return 1; } }
export class Unregistered { z = 1 }
export class UserService { constructor(readonly logger: ILogger, readonly db: Db) {} }
`;

const VALID_CONTAINER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, Db, UserService, type ILogger } from './types';
export const container = defineBuilderConfig({
  name: 'A',
  injections: [
    { token: useInterface<ILogger>(), provider: ConsoleLogger },
    { token: Db },
    { token: UserService },
  ],
});
`;

const ANY_CALL = `import { defineBuilderConfig, useInterface } from "@djodjonx/neosyringe";
export class Db {}
export const container = defineBuilderConfig({ name: "A", injections: [{ token: Db }] });
export const bad = container.resolve(useInterface<any>());
`;

const RESOLVE_TYPES = 'export class Unregistered { z = 1 }\n';

const RESOLVE_CALL = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Unregistered } from './types';
export class Db {}
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] });
export const missing = container.resolve(Unregistered);
`;

// Line 8 is the bare return. b.ts is three lines, shorter than this file, and still a marker.
const SHAPE_A = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export function make() {
  const name = 'A';
  const injections = [{ token: Db }];
  const options = { name, injections };
  const ready = true;
  return defineBuilderConfig({ name, injections });
}
`;

const SHAPE_B = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export const container = defineBuilderConfig({ name: 'B', injections: [{ token: Db }] });
`;

const UNKNOWN_KEY = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export const container = defineBuilderConfig({
  name: 'A',
  injections: [{ token: Db, lifecyle: 'transient' }],
});
`;

function callSite(text: string, needle: string): { line: number; column: number } {
  const at = text.indexOf(needle);
  const lineBreak = text.lastIndexOf('\n', at);
  return { line: text.slice(0, at).split('\n').length, column: at - lineBreak };
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 't03c2-'));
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

function runTspc(dir: string, args: readonly string[] = []): { status: number | null; stdout: string; stderr: string } {
  const ran = spawnSync(process.execPath, [tspc, '-p', 'tsconfig.json', '--pretty', 'false', ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

function missingFile(name: string): string {
  return `import { defineBuilderConfig } from "@djodjonx/neosyringe";
export interface ILogger { log(m: string): string }
export class Needs { constructor(readonly logger: ILogger) {} }
export const container = defineBuilderConfig({ name: "${name}", injections: [{ token: Needs }] });
`;
}

describe('t03c2 transformer diagnostics', () => {
  it('missing provider prints one diagnostic line', () => {
    const dir = project({ 'types.ts': MISSING_TYPES, 'container.ts': MISSING_CONTAINER });
    const ran = runTspc(dir);
    expect(ran.stdout).toMatch(/^container\.ts\(3,89\): error TS9995: \[NeoSyringe\]/m);
    expect(ran.stderr).not.toContain('at compileWith');
  }, 60_000);

  it('two errors in two files print two lines', () => {
    const dir = project({ 'a.ts': missingFile('A'), 'b.ts': missingFile('B') });
    const ran = runTspc(dir);
    const lines = ran.stdout.split('\n').filter((line) => /error TS9995: \[NeoSyringe\]/.test(line));
    expect(lines.filter((line) => line.startsWith('a.ts('))).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith('b.ts('))).toHaveLength(1);
  }, 60_000);

  it('a failing program exits 1 and emits nothing', () => {
    const dir = project({
      'types.ts': MISSING_TYPES,
      'container.ts': MISSING_CONTAINER,
      'valid.ts': 'export const n = 1;\n',
    });
    const ran = runTspc(dir);
    expect(ran.status).toBe(1);
    expect(ran.stdout).toMatch(/^container\.ts\(3,89\): error TS9995: \[NeoSyringe\]/m);
    expect(existsSync(path.join(dir, 'out/container.js'))).toBe(false);
    expect(existsSync(path.join(dir, 'out/valid.js'))).toBe(false);
  }, 60_000);

  it('incremental build reports the same line', () => {
    const dir = project({ 'types.ts': MISSING_TYPES, 'container.ts': MISSING_CONTAINER });
    const info = path.join(dir, 'b.tsbuildinfo');
    const args = ['--incremental', '--tsBuildInfoFile', info];
    const first = runTspc(dir, args);
    const second = runTspc(dir, args);
    expect(first.stdout).toMatch(/^container\.ts\(3,89\): error TS9995: \[NeoSyringe\]/m);
    expect(first.status).toBe(1);
    expect(second.stdout).toMatch(/^container\.ts\(3,89\): error TS9995: \[NeoSyringe\]/m);
    // The files of the refused build are still owed, so the second run is refused in the same way: status 1, no .js written.
    expect(second.status).toBe(1);
    expect(existsSync(path.join(dir, 'out/container.js'))).toBe(false);
  }, 60_000);

  it('unknown key prints the line and column of the key', () => {
    const at = callSite(UNKNOWN_KEY, 'lifecyle');
    expect(at).toEqual({ line: 5, column: 29 });
    const dir = project({ 'unknown.ts': UNKNOWN_KEY });
    const ran = runTspc(dir);
    expect(ran.stdout).toMatch(/^unknown\.ts\(5,29\): error TS\d+: \[NeoSyringe\] NEO_CONFIG_UNSUPPORTED: unknown registration key 'lifecyle'/m);
    expect(ran.status).toBe(1);
    expect(existsSync(path.join(dir, 'out/unknown.js'))).toBe(false);
  }, 60_000);

  it('useInterface<any>() is reported at the call', () => {
    const dir = project({ 'any.ts': ANY_CALL });
    const ran = runTspc(dir);
    expect(ran.stdout).toMatch(/^any\.ts\(4,38\): error TS9994: \[NeoSyringe\]/m);
  }, 60_000);

  it('bundler path carries the call position', () => {
    const dir = project({ 'any.ts': ANY_CALL });
    const previous = process.cwd();
    process.chdir(dir);
    let start: number | undefined;
    try {
      const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json' });
      if (Array.isArray(plugin) || typeof plugin.transform !== 'function') throw new Error('hook transform attendu');
      const transform = plugin.transform as (code: string, id: string) => unknown;
      try {
        transform(ANY_CALL, path.join(dir, 'any.ts'));
      } catch (error: unknown) {
        const carried = (error as { analysisErrors?: { origin: { start: number } }[] }).analysisErrors;
        start = carried?.[0]?.origin.start;
      }
    } finally {
      process.chdir(previous);
    }
    expect(start).toBe(ANY_CALL.indexOf('useInterface<any>()'));
  }, 60_000);

  it('a shape error is reported once, in its own file', () => {
    const site = callSite(SHAPE_A, 'return defineBuilderConfig');
    const call = { line: site.line, column: site.column + 'return '.length };
    expect(call).toEqual({ line: 8, column: 10 });
    expect(SHAPE_B.split('\n').length).toBeLessThan(SHAPE_A.split('\n').length);
    // The marker file b.ts is transformed before z.ts, so the shape error of z.ts is first met while b.ts is the file in hand.
    const dir = project({ 'b.ts': SHAPE_B, 'z.ts': SHAPE_A });
    const ran = runTspc(dir);
    expect(ran.stdout).toMatch(/^z\.ts\(8,10\): error TS9994: \[NeoSyringe\]/m);
    const lines = ran.stdout.split('\n').filter((line) => line.startsWith('z.ts(8,10): error TS9994: [NeoSyringe]'));
    expect(lines).toHaveLength(1);
    expect(ran.stderr).not.toContain('Debug Failure');
    expect(ran.stderr).not.toMatch(/\n\s+at /);
    expect(ran.status).not.toBe(0);
  }, 60_000);

  it('a shape error met from two marker files is one global diagnostic', () => {
    const dir = project({ 'b.ts': SHAPE_B, 'z.ts': SHAPE_A });
    const previous = process.cwd();
    let shape: readonly ts.Diagnostic[] = [];
    try {
      process.chdir(dir);
      const parsed = ts.getParsedCommandLineOfConfigFile(path.join(dir, 'tsconfig.json'), {}, {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: () => undefined,
      });
      if (parsed === undefined) throw new Error('tsconfig of the fixture not read');
      const program = ts.createProgram(parsed.fileNames, parsed.options);
      const next = neoSyringeTransformer(program, undefined, {}, { ts });
      shape = next.getGlobalDiagnostics().filter((diagnostic) => diagnostic.code === 9994);
    } finally {
      process.chdir(previous);
    }
    expect(shape.map((diagnostic) => [path.basename(diagnostic.file?.fileName ?? ''), diagnostic.start])).toEqual([
      ['z.ts', SHAPE_A.indexOf('defineBuilderConfig({ name, injections })')],
    ]);
  }, 60_000);

  it('resolve of an unregistered token is reported at the resolve call', () => {
    const dir = project({ 'types.ts': RESOLVE_TYPES, 'resolve.ts': RESOLVE_CALL });
    const ran = runTspc(dir);
    expect(ran.stdout).toMatch(/^resolve\.ts\(5,24\): error TS9995: \[NeoSyringe\] NEO_MISSING_PROVIDER/m);
  }, 60_000);

  it('T06-TQ11 transformer reports the missing token through typeof', () => {
    const defs = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class A {}
export class B {}
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: A }] });
`;
    const ok = `import { container, A } from './defs';
export const registered = (c: typeof container) => c.resolve(A);
`;
    const bad = `import { container as main, B } from './defs';
export const missing = (c: typeof main) => c.resolve(B);
`;
    const clean = runTspc(project({ 'defs.ts': defs, 'ok.ts': ok }));
    expect(clean.status).toBe(0);

    const ran = runTspc(project({ 'defs.ts': defs, 'ok.ts': ok, 'bad.ts': bad }));
    const site = callSite(bad, 'c.resolve(B)');
    expect(ran.status).toBe(1);
    expect(ran.stdout).toContain(
      `bad.ts(${site.line},${site.column}): error TS9995: [NeoSyringe] NEO_MISSING_PROVIDER: 'B' is not in container`,
    );
    expect(ran.stdout).not.toContain('NEO_UNKNOWN_CONTAINER');
  }, 60_000);

  it('valid project emits the same JS as before', () => {
    const dir = project({ 'types.ts': VALID_TYPES, 'container.ts': VALID_CONTAINER });
    const ran = runTspc(dir);
    expect(ran.status).toBe(0);
    const emitted = readFileSync(path.join(dir, 'out/container.js'), 'utf8');
    expect(emitted).toContain('class NeoContainer_');
    expect(emitted).toBe(golden);
  }, 60_000);
});
