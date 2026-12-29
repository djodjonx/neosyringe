import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { originalPositionFor, TraceMap } from '@jridgewell/trace-mapping';
import * as ts from 'typescript';
import { applyMappedEdits, sourceLocationOf } from '../src/index';

// #592: the errors of builds run one after the other on one buildinfo, as `tsc` runs them.

// Each test runs several real builds: a CI machine needs more than the 5 s default.
vi.setConfig({ testTimeout: 30_000 });
afterAll(() => {
  vi.resetConfig();
});

const here = path.dirname(fileURLToPath(import.meta.url));
const syringeTypes = path.resolve(here, '../../neosyringe/dist/index.d.mts');

/** `a.ts` is rewritten: it has a call above `Shape`, so the build writes `Shape` at another offset. */
const CALL_A = `import { useInterface } from '@djodjonx/neosyringe';
export function id(): unknown { return useInterface<P>(); }
export interface Shape { a: number }
export interface P { n: number }
`;
/** The call removed, `Shape` at the offset it has in `CALL_A`. */
const NO_CALL_A = CALL_A.replace("import { useInterface } from '@djodjonx/neosyringe';", (line) => '//'.padEnd(line.length))
  .replace('return useInterface<P>();', 'return 0;'.padEnd('return useInterface<P>();'.length));
/** `b.ts` is never rewritten. Its error names a place in `a.ts`. */
const B = `import type { Shape } from './a';
export const s: Shape = { a: 'one' };
`;
const B_ERROR = "b.ts:2:27 TS2322 Type 'string' is not assignable to type 'number'.";
const B_NAMING_A = `${B_ERROR} -> a.ts:3:26`;

const CONTAINER = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export const container = defineBuilderConfig({
  injections: [{ token: Db }],
});
export const port: number = '3000';
`;
const PORT_ERROR = "main.ts:6:14 TS2322 Type 'string' is not assignable to type 'number'.";
/** Brings the declarations of the package into the program of a project that has no call yet. */
const TYPES_ONLY = "import type {} from '@djodjonx/neosyringe';\nexport const c = 1;\n";
/** A missing provider: a NeoSyringe error, which stops the rewrite of every file. */
const BROKEN = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Missing {}
export class Service { constructor(readonly missing: Missing) {} }
export const broken = defineBuilderConfig({ injections: [{ token: Service }] });
`;

const dirs: string[] = [];
const previousCwd = process.cwd();

afterEach(() => {
  process.chdir(previousCwd);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
}

/** A tmp project, the cwd set to it: the transformer reads `process.cwd()`. */
function project(files: Record<string, string>): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'source-builds-'))).replace(/\\/g, '/');
  dirs.push(dir);
  mkdirSync(`${dir}/src`);
  write(`${dir}/src`, files);
  process.chdir(dir);
  return dir;
}

interface Built {
  program: ts.Program;
  host: ts.CompilerHost;
  options: ts.CompilerOptions;
}

/**
 * The program one build compiles: the one of `tsc` alone, or the one the transformer gives. Each build has a module graph of
 * its own, as the process of a next build has one.
 */
async function programOf(dir: string, more: ts.CompilerOptions, compiler: 'transformer' | 'tsc'): Promise<Built> {
  vi.resetModules();
  const { default: transform } = await import('../src/transformer');
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    types: [],
    skipLibCheck: true,
    baseUrl: dir,
    paths: { '@djodjonx/neosyringe': [syringeTypes] },
    rootDir: `${dir}/src`,
    outDir: `${dir}/out`,
    incremental: true,
    tsBuildInfoFile: `${dir}/out/tsconfig.tsbuildinfo`,
    ...more,
  };
  const host = ts.createIncrementalCompilerHost(options);
  const roots = readdirSync(`${dir}/src`).map((name) => `${dir}/src/${name}`);
  const program = ts.createProgram(roots, options, host);
  return { program: compiler === 'tsc' ? program : transform(program, host, {}, { ts }), host, options };
}

function placeOf({ file, start }: Pick<ts.Diagnostic, 'file' | 'start'>): string {
  if (file === undefined || start === undefined) return '-';
  const { line, character } = file.getLineAndCharacterOfPosition(start);
  return `${path.basename(file.fileName)}:${line + 1}:${character + 1}`;
}

/** `file:line:column TScode message -> related places`, as the user reads it. */
function shown(diagnostic: ts.Diagnostic): string {
  const related = (diagnostic.relatedInformation ?? []).map(placeOf);
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
  return `${placeOf(diagnostic)} TS${diagnostic.code} ${message}${related.length > 0 ? ` -> ${related.join(' ')}` : ''}`;
}

/** The errors of one build of a builder program, which reads the buildinfo of the build before and writes its own. */
async function build(dir: string, more: ts.CompilerOptions = {}, compiler: 'transformer' | 'tsc' = 'transformer'): Promise<string[]> {
  const { program, host, options } = await programOf(dir, more, compiler);
  const builder = ts.createEmitAndSemanticDiagnosticsBuilderProgram(program, host, ts.readBuilderProgram(options, host));
  const found = [...builder.getGlobalDiagnostics(), ...builder.getSemanticDiagnostics(), ...builder.emit().diagnostics];
  return ts.sortAndDeduplicateDiagnostics(found).map(shown);
}

describe('errors of builds on one buildinfo', () => {
  it('a rewritten file gives its error at the source, also once the buildinfo was written again', async () => {
    const dir = project({ 'main.ts': CONTAINER, 'other.ts': 'export const other = 1;\n' });
    for (const other of [1, 2, 3]) {
      write(`${dir}/src`, { 'other.ts': `export const other = ${other};\n` });
      expect(await build(dir), `build ${other}`).toEqual([PORT_ERROR]);
    }
  });

  it('a file that names a rewritten one keeps its error once the call is removed', async () => {
    const dir = project({ 'a.ts': CALL_A, 'b.ts': B });
    const declaration = { declaration: true };
    expect(await build(dir, declaration)).toEqual([B_NAMING_A]);
    write(`${dir}/src`, { 'a.ts': NO_CALL_A });
    expect(await build(dir, declaration), 'the call removed').toEqual([B_NAMING_A]);
    expect(await build(dir, declaration), 'the build after').toEqual([B_NAMING_A]);
  });

  it.each([CALL_A, NO_CALL_A])('tsc alone reads the error of a file that is not rewritten, at its place (a.ts: %#)', async (a) => {
    const dir = project({ 'a.ts': a, 'b.ts': B, 'c.ts': TYPES_ONLY });
    const declaration = { declaration: true };
    await build(dir, declaration);
    expect(await build(dir, declaration, 'tsc')).toEqual([`${B_ERROR} -> -`]);
  });

  it('a related place cached before the first call is on the source once its file is rewritten', async () => {
    const dir = project({ 'a.ts': NO_CALL_A, 'b.ts': B, 'c.ts': TYPES_ONLY });
    const declaration = { declaration: true };
    expect(await build(dir, declaration)).toEqual([B_NAMING_A]);
    write(`${dir}/src`, { 'a.ts': CALL_A });
    expect(await build(dir, declaration), 'the first call added').toEqual([B_NAMING_A]);
  });

  it('a related place cached while another file is rewritten is on the source once its own is', async () => {
    const dir = project({ 'a.ts': NO_CALL_A, 'b.ts': B, 'main.ts': CONTAINER });
    const declaration = { declaration: true };
    expect(await build(dir, declaration)).toEqual([B_NAMING_A, PORT_ERROR]);
    write(`${dir}/src`, { 'a.ts': CALL_A });
    expect(await build(dir, declaration), 'the first call added').toEqual([B_NAMING_A, PORT_ERROR]);
  });

  it('a related place read by a build that rewrites nothing stays on the source for the next one', async () => {
    // `c.ts` keeps the declarations of the package in every build: the call coming back brings no new file, `b.ts` stays unchecked.
    const dir = project({ 'a.ts': CALL_A, 'b.ts': B, 'c.ts': TYPES_ONLY });
    const declaration = { declaration: true };
    await build(dir, declaration);
    write(`${dir}/src`, { 'a.ts': NO_CALL_A });
    await build(dir, declaration);
    write(`${dir}/src`, { 'a.ts': CALL_A });
    expect(await build(dir, declaration), 'the call back').toEqual([B_NAMING_A]);
  });

  it('a NeoSyringe error stops the rewrite: the error beside it keeps its related place', async () => {
    const dir = project({ 'a.ts': CALL_A, 'b.ts': B, 'c.ts': TYPES_ONLY });
    const declaration = { declaration: true };
    await build(dir, declaration);
    write(`${dir}/src`, { 'c.ts': BROKEN });
    const broken = await build(dir, declaration);
    expect(broken).toContain(B_NAMING_A);
    expect(broken.filter((line) => line.includes('[NeoSyringe]'))).toHaveLength(1);
    write(`${dir}/src`, { 'c.ts': TYPES_ONLY });
    expect(await build(dir, declaration), 'the NeoSyringe error fixed').toEqual([B_NAMING_A]);
  });

  it.each([{ declaration: true }, { composite: true }])('a declaration error follows a source that moves under a config (%o)', async (more) => {
    const source = `${CONTAINER}export const Anon = class { protected x = 1; };\n`;
    const dir = project({ 'main.ts': source });
    const of = (port: number): string[] => [
      `main.ts:${port}:14 TS2322 Type 'string' is not assignable to type 'number'.`,
      `main.ts:${port + 1}:14 TS4094 Property 'x' of exported anonymous class type may not be private or protected. -> main.ts:${port + 1}:14`,
    ];
    expect(await build(dir, more)).toEqual(of(6));
    expect(await build(dir, more), 'nothing changed').toEqual(of(6));
    write(`${dir}/src`, { 'main.ts': source.replace('  injections', '\n\n  injections') });
    expect(await build(dir, more), 'two lines added inside the config').toEqual(of(8));
  });

  it('a copied file whose lines move is emitted again under declaration, with the new lines in its map', async () => {
    const partial = `import { definePartialConfig } from '@djodjonx/neosyringe';
export class Db {}
export const part = definePartialConfig({
  injections: [{
    token: Db,
    useFactory: true,
    dependencies: [],
    provider: () => {
      console.log('in the factory');
      return new Db();
    },
  }],
});
`;
    const dir = project({
      'partial.ts': partial,
      'main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { part } from './partial';
export const container = defineBuilderConfig({ extends: [part], injections: [] });
`,
    });
    const more = { declaration: true, sourceMap: true };
    /** The line of `partial.ts` the map of `main.js` gives the copied log call. */
    const loggedAt = (): number | null => {
      const lines = readFileSync(`${dir}/out/main.js`, 'utf8').split('\n');
      const line = lines.findIndex((text) => text.includes('in the factory'));
      const map = new TraceMap(readFileSync(`${dir}/out/main.js.map`, 'utf8'));
      return originalPositionFor(map, { line: line + 1, column: (lines[line] ?? '').indexOf('console') }).line;
    };
    expect(await build(dir, more)).toEqual([]);
    expect(loggedAt()).toBe(9);
    // A first edit: from then on the builder knows the declarations of `partial.ts`, and emits `main.ts` again only when they change.
    write(`${dir}/src`, { 'partial.ts': `${partial}// edited\n` });
    await build(dir, more);
    write(`${dir}/src`, { 'partial.ts': partial.replace('export class Db {}', 'export class Db {}\n\n') });
    await build(dir, more);
    expect(loggedAt(), 'two lines added above the factory').toBe(11);
  });

  it('an error of generated code is at its defineBuilderConfig call and says so', async () => {
    const dir = project({
      'main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export default defineBuilderConfig({ injections: [{ token: Db }] });
`,
    });
    const found = await build(dir, { noUnusedLocals: true, noUnusedParameters: true });
    const generated = found.filter((line) => line.startsWith('main.ts:3:'));
    expect(generated.length, found.join('\n')).toBeGreaterThan(0);
    for (const line of generated) {
      expect(line).toMatch(/^main\.ts:3:16 TS6133 '.+' is declared but its value is never read\. This error comes from the code generated for container default and has no line in the source\.$/);
    }
  });

  it('an error in the factory of a partial is in the file of the partial, once', async () => {
    const dir = project({
      'partial.ts': `import { definePartialConfig } from '@djodjonx/neosyringe';
export class Db {}
export const part = definePartialConfig({
  injections: [{
    token: Db,
    useFactory: true,
    dependencies: [],
    provider: () => {
      const count: number = 'one';
      return new Db();
    },
  }],
});
`,
      'main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { part } from './partial';
export const container = defineBuilderConfig({ extends: [part], injections: [] });
`,
    });
    expect(await build(dir)).toEqual(["partial.ts:9:13 TS2322 Type 'string' is not assignable to type 'number'."]);
  });

  it('in a copied factory, a token call and a name of another file are at what the build replaced', async () => {
    const dir = project({
      'partial.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
export class Db {}
export interface Port { n: number }
export const LIMIT = 'ten';
export declare function num(n: number): void;
export const part = definePartialConfig({
  injections: [{
    token: Db,
    useFactory: true,
    dependencies: [],
    provider: () => {
      num(LIMIT);
      num(useInterface<Port>());
      return new Db();
    },
  }],
});
`,
      'main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { part } from './partial';
export const container = defineBuilderConfig({ extends: [part], injections: [] });
`,
    });
    const found = await build(dir);
    expect(found.map((line) => line.split(' ').slice(0, 2).join(' ')), found.join('\n')).toEqual(['partial.ts:12:11 TS2345', 'partial.ts:13:11 TS2345']);
  });

  it('the errors asked of the program itself are at the source', async () => {
    const dir = project({ 'main.ts': `${CONTAINER}export const Anon = class { protected x = 1; };\nexport const open = ;\n` });
    const { program } = await programOf(dir, { declaration: true }, 'transformer');
    const main = program.getSourceFile(`${dir}/src/main.ts`);
    expect(program.getSyntacticDiagnostics(main).map(shown)).toEqual(['main.ts:8:21 TS1109 Expression expected.']);
    expect(program.getSemanticDiagnostics(main).map(shown)).toContain(PORT_ERROR);
    expect(program.getDeclarationDiagnostics(main).map(placeOf)).toContain('main.ts:7:14');
  });
});

describe('a line and a column of the rewritten text, asked by the build command', () => {
  it('gives the source, the file a copy comes from, and the words of generated code', () => {
    const text = 'const a = make(value);\nconst b = 1;\n';
    const other = 'export const y = 2;\nexport const factory = () => other;\n';
    const call = text.indexOf('make');
    const written = 'build(other).wrap()';
    const edit = {
      start: call, end: text.indexOf(';'), text: written, container: { name: 'App', at: call },
      copies: [{ gen: written.indexOf('other'), orig: other.indexOf('other'), length: 'other'.length, source: 1 }],
    };
    const edited = applyMappedEdits(text, [edit], 'a.ts', [{ name: 'b.ts', text: other }]);
    const record = { ...edited, originalText: text, copied: [{ file: '/p/b.ts', text: other }] };
    const column = (needle: string): number => edited.code.indexOf(needle);

    // The second letter of `other`, on the second line of `b.ts`.
    expect(sourceLocationOf(record, 0, column('ther)'))).toEqual({ file: '/p/b.ts', line: 1, character: 30 });
    expect(sourceLocationOf(record, 0, column('.wrap'))).toEqual({
      line: 0, character: call, note: 'This error comes from the code generated for container App and has no line in the source.',
    });
    expect(sourceLocationOf(record, 1, 'const '.length)).toEqual({ line: 1, character: 'const '.length });
  });
});
