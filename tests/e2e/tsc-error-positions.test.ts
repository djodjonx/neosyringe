import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { skipOnNative } from './helpers/native-skip';
import { removeTree } from './helpers/remove-tree';

// #592: a type error of a file the transformer rewrote is given at its source. The reference is `tsc --noEmit` on the same
// project, which never loads the transformer. Needs `pnpm build`.
// TypeScript 7.1 has its cases in packages/cli/tests/cli-on-ts71.test.ts.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fromPlugin = createRequire(path.join(REPO, 'packages/unplugin/package.json'));
const TSPC = fromPlugin.resolve('ts-patch/bin/tspc.js');
const TSC = path.join(path.dirname(createRequire(path.join(REPO, 'package.json')).resolve('typescript/package.json')), 'bin/tsc');
const MINUTE = 60_000;

const dirs: string[] = [];
const children: ChildProcess[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) {
    const ended = new Promise((resolve) => child.once('exit', resolve));
    if (child.exitCode === null && child.kill()) await ended;
  }
  for (const dir of dirs.splice(0)) await removeTree(dir);
});

const IMPORTS = "import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n";
const HEAD = `${IMPORTS}export interface Port { n: number }
export class Db {}
declare function num(n: number): void;
export const used: unknown = [definePartialConfig, useInterface];
`;

/** Errors above the container, under it, and ones that start at a quote, a `[` and a `{` after a word. */
const AROUND = `${HEAD}export const above: number = 'above';
export const container = defineBuilderConfig({
  injections: [{ token: Db }],
});
export const port: number = "3000";
export function quote(): void { num("x"); }
export function bracket(): void { num( [1]); }
export function brace(): void { num( {}); }
export function call(): void { num(useInterface<Port>()); }
`;

/** A file the transformer rewrites for its token calls only. */
const TOKENS = `import { useInterface } from '@djodjonx/neosyringe';
export interface Clock { now(): number }
declare function num(n: number): void;
export function call(): void { num(useInterface<Clock>()); }
export const after: number = 'after';
`;

const FACTORY = `${HEAD}export const container = defineBuilderConfig({
  injections: [{
    token: Db,
    useFactory: true,
    dependencies: [],
    provider: () => {
      const count: number = 'one';
      num(useInterface<Port>()); num("two"); num(count);
      return new Db();
    },
  }],
});
`;

const PARTIAL = `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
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
      const count: number = 'one';
      num(count);
      return new Db();
    },
  }],
});
`;
const EXTENDS = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { part } from './partial.js';
export const container = defineBuilderConfig({
  name: 'Extended',
  extends: [part],
  injections: [],
});
export const port: number = "3000";
export const Anon = class { protected x = 1; };
`;

const TWO = `${HEAD}// é € 😀 before every error
export const first = defineBuilderConfig({
  name: 'First',
  injections: [{ token: Db }],
});
export const text = 'é€😀'; export const between: number = text;
export class Other {}
export const second = defineBuilderConfig({
  name: 'Second',
  injections: [{ token: Other }],
});
export const last: number = 'é€😀';
`.replaceAll('\n', '\r\n');

interface Problem {
  /** `file(line,column)`. */
  at: string;
  code: string;
  text: string;
}

function problemsOf(stdout: string): Problem[] {
  const found: Problem[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const head = /^(.*\(\d+,\d+\)): error (TS\d+): (.*)$/.exec(line);
    const last = found.at(-1);
    if (head) found.push({ at: head[1] ?? '', code: head[2] ?? '', text: head[3] ?? '' });
    else if (last && line.startsWith('  ')) last.text += `\n${line}`;
    else if (/error TS\d+/.test(line)) found.push({ at: '', code: /TS\d+/.exec(line)?.[0] ?? '', text: line });
  }
  return found;
}

/** Sorted `file(line,column) code`, one per printed error: a repeated error stays repeated. */
const places = (problems: Problem[]): string[] => problems.map((problem) => `${problem.at} ${problem.code}`).toSorted();

function write(dir: string, name: string, text: string): void {
  writeFileSync(path.join(dir, 'src', name), text);
}

function project(files: Record<string, string>, compilerOptions: Record<string, unknown> = {}): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'error-positions-')));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'src'));
  mkdirSync(path.join(dir, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(REPO, 'packages/neosyringe'), path.join(dir, 'node_modules/@djodjonx/neosyringe'), 'junction');
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2022', 'DOM'], types: [], strict: true, skipLibCheck: true,
      rootDir: 'src', outDir: 'dist',
      plugins: [{ transform: path.join(REPO, 'packages/unplugin/dist/transformer.cjs'), transformProgram: true }],
      ...compilerOptions,
    },
    include: ['src'],
  }));
  for (const [name, text] of Object.entries(files)) write(dir, name, text);
  return dir;
}

function run(dir: string, ...args: string[]): string {
  const ran = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' });
  return ran.stdout + ran.stderr;
}

/** One run of the patched tsc. */
const patched = (dir: string, ...args: string[]): Problem[] => problemsOf(run(dir, TSPC, '-p', '.', '--pretty', 'false', ...args));

/** What the compiler alone says of the source program. */
const alone = (dir: string, ...args: string[]): Problem[] => problemsOf(run(dir, TSC, '-p', '.', '--noEmit', '--pretty', 'false', ...args));

/** The patched tsc, with an emit and without one, says what the compiler alone says: `count` errors, at the same places. */
function expectAsAlone(dir: string, count: number): Problem[] {
  const expected = places(alone(dir));
  expect(expected, 'the errors of the compiler alone').toHaveLength(count);
  const emitted = patched(dir);
  expect(places(emitted), 'tspc').toEqual(expected);
  expect(places(patched(dir, '--noEmit')), 'tspc --noEmit').toEqual(expected);
  return emitted;
}

/** `(line,column)` of the first occurrence of `needle` in a source file, as tsc counts them. */
function positionOf(dir: string, name: string, needle: string): string {
  const lines = readFileSync(path.join(dir, 'src', name), 'utf8').split(/\r?\n/);
  const line = lines.findIndex((text) => text.includes(needle));
  if (line < 0) throw new Error(`no line of ${name} holds ${needle}`);
  return `src/${name}(${line + 1},${(lines[line] ?? '').indexOf(needle) + 1})`;
}

const words = (name: string): string => `comes from the code generated for container ${name} and has no line in the source`;
const count = (text: string, part: string): number => text.split(part).length - 1;

/** A program whose generated code has errors of its own: unused names, under a container with no name and no variable. */
const UNUSED = `${IMPORTS}export interface Log { log(): void }
export class Console implements Log { log(): void {} }
export class Service { constructor(readonly log: Log) {} }
export const used: unknown = [definePartialConfig];
export default defineBuilderConfig({
  injections: [{ token: useInterface<Log>(), provider: Console }, { token: Service }],
});
`;
const STRICT_UNUSED = { noUnusedLocals: true, noUnusedParameters: true };

/**
 * `noUnusedLocals` also reports the imports whose every use the build replaced. They are no error of generated code: they sit on
 * the import, where they already were before this line.
 */
const ofAnImport = (problem: Problem): boolean => problem.code === 'TS6133' && /\([12],\d+\)$/.test(problem.at);

/** The errors of the generated code of `file`: all at the `defineBuilderConfig` of the line that holds `needle`, words once. */
function expectGenerated(problems: Problem[], at: string, name: string): void {
  expect(problems.length, 'errors of the generated code').toBeGreaterThan(0);
  for (const problem of problems) {
    expect(`${problem.at} ${problem.code}`).toBe(`${at} TS6133`);
    expect(count(problem.text, words(name)), problem.text).toBe(1);
  }
}

/** Every file of one build holds an error of the source (A1), one of a partial of another file (A3) and generated ones (A9). */
const MIXED = { 'around.ts': AROUND, 'partial.ts': PARTIAL, 'extends.ts': EXTENDS, 'unused.ts': UNUSED };

/** The compiler alone with an emit, which is what says the declaration errors beside the others. It writes in a folder of its own. */
const EMIT_ALONE = ['--noEmit', 'false', '--outDir', 'alone', '--incremental', 'false', '--composite', 'false', '--declaration', 'true'];

function expectMixed(dir: string, problems: Problem[], label: string): void {
  const reference = alone(dir, ...EMIT_ALONE, '--noUnusedLocals', 'false', '--noUnusedParameters', 'false');
  expect(places(reference).filter((place) => place.endsWith('TS4094')), 'the declaration error of the compiler alone').toHaveLength(1);
  const generated = problems.filter((problem) => problem.text.includes('comes from the code generated'));
  const written = problems.filter((problem) => !generated.includes(problem) && !ofAnImport(problem));
  expect(places(written), label).toEqual(places(reference));
  expect(generated.filter((problem) => problem.at.startsWith('src/unused.ts')).length, `${label}: generated`).toBeGreaterThan(0);
  for (const problem of generated) {
    expect(count(problem.text, 'comes from the code generated'), `${label}: words once`).toBe(1);
    const file = /^[^(]*/.exec(problem.at)?.[0].slice('src/'.length) ?? '';
    expect(problem.at, label).toBe(positionOf(dir, file, 'defineBuilderConfig({'));
  }
}

/** `b.ts` is never rewritten. Its error names the type of `a.ts`, which is rewritten while it calls `useInterface`. */
const HELD_A = `import { useInterface } from '@djodjonx/neosyringe';
export interface Shape { a: number }
export interface P { n: number }
export function id(): unknown { return useInterface<P>(); }
`;
/** The last call and its import removed: the declarations of `a.ts` do not change, so `b.ts` is not checked again. */
const PLAIN_A = `export interface Shape { a: number }
export interface P { n: number }
export function id(): unknown { return 0; }
`;
const HELD_B = `import type { Shape } from './a.js';
export const s: Shape = { a: 'one' };
`;
const HELD_ERRORS = ['src/b.ts(2,27) TS2322'];
const HELD_MODES: { label: string; options: Record<string, unknown>; args: string[] }[] = [
  { label: 'tsc -b', options: { composite: true }, args: ['-b', 'tsconfig.json'] },
  { label: 'tsc -p', options: { incremental: true, declaration: true }, args: ['-p', '.'] },
];

/** A call above `Shape`: the build writes `Shape` at another offset. Without the call, `Shape` stays at its offset. */
const CALL_ABOVE_A = `import { useInterface } from '@djodjonx/neosyringe';
export function id(): unknown { return useInterface<P>(); }
export interface Shape { a: number }
export interface P { n: number }
`;
const CALL_GONE_A = CALL_ABOVE_A.replace('return useInterface<P>();', 'return 0;'.padEnd('return useInterface<P>();'.length));
/** `a.ts` before its first call: a comment in place of the import, so nothing moves when the call is added. */
const NEVER_CALLED_A = CALL_GONE_A.replace("import { useInterface } from '@djodjonx/neosyringe';", (line) => '//'.padEnd(line.length));
const EDITED_B = `${HELD_B}export const edited = 1;\n`;
/** A rewritten file with one type error. */
const HELD_CONTAINER = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export const container = defineBuilderConfig({ injections: [{ token: Db }] });
export const port: number = '3000';
`;
/** The type `b.ts` names is under a container: the build writes it far below its source line. */
const UNDER_A = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export const container = defineBuilderConfig({ injections: [{ token: Db }] });
export interface Shape { a: number }
`;

/** A container with a missing provider: a NeoSyringe error, which stops the rewrite of every file. */
const BROKEN_C = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Missing {}
export class Service { constructor(readonly missing: Missing) {} }
export const broken = defineBuilderConfig({ injections: [{ token: Service }] });
`;
const SOUND_C = 'export const c = 1;\n';

/** The report with its code frames, which is where a related place is shown, without the colors. */
const framed = (dir: string, args: string[]): string => run(dir, TSPC, ...args, '--pretty', 'true').replace(/\x1b\[[0-9;]*m/g, '');

/** The error of `b.ts`, once, and no marker of the cache shown as a message. */
function expectHeld(report: string, label: string): void {
  expect(places(problemsOf(report)), `${label}\n${report}`).toEqual(HELD_ERRORS);
  expect(report, label).not.toContain('TS0');
}

/** The reports of a `--watch`: each one is read once its `Watching for file changes` line is out. */
function watch(dir: string, pretty = 'false'): () => Promise<string> {
  const child = spawn(process.execPath, [TSPC, '-p', '.', '--watch', '--pretty', pretty, '--preserveWatchOutput'], { cwd: dir });
  children.push(child);
  let output = '';
  let read = 0;
  child.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
  child.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
  return async () => {
    const end = Date.now() + MINUTE;
    for (;;) {
      const done = /Watching for file changes\./.exec(output.slice(read));
      if (done) {
        const report = output.slice(read, read + done.index);
        read += done.index + done[0].length;
        return report;
      }
      if (Date.now() > end || child.exitCode !== null) throw new Error(`no report:\n${output.slice(read)}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
}

// On 7.1 the built core reads the native package, and the transformer of ts-patch stops on the classic program it is given.
describe.skipIf(skipOnNative('the tsc transformer (ts-patch) is refused on 7.1: cli-on-ts71.test.ts holds these cases there'))('the positions of a type error on tsc', () => {
  it('as tsc alone', { timeout: 2 * MINUTE }, () => {
    const dir = project({ 'around.ts': AROUND, 'tokens.ts': TOKENS });
    const errors = expectAsAlone(dir, 8);
    expect(places(errors)).toContain(`${positionOf(dir, 'around.ts', 'useInterface<Port>());')} TS2345`);
    expect(places(errors)).toContain(`${positionOf(dir, 'tokens.ts', 'useInterface<Clock>());')} TS2345`);
    expect(errors.filter((error) => error.text.includes('generated'))).toEqual([]);
  });

  it('factory', { timeout: MINUTE }, () => {
    const dir = project({ 'main.ts': FACTORY });
    const errors = expectAsAlone(dir, 3);
    expect(places(errors)).toContain(`${positionOf(dir, 'main.ts', "count: number = 'one'")} TS2322`);
  });

  it('partial', { timeout: MINUTE }, () => {
    const dir = project({ 'partial.ts': PARTIAL, 'main.ts': EXTENDS });
    const errors = expectAsAlone(dir, 4);
    expect(errors.filter((error) => error.at.startsWith('src/partial.ts'))).toHaveLength(3);
  });

  it('CRLF and two containers', { timeout: MINUTE }, () => {
    const dir = project({ 'main.ts': TWO });
    const errors = expectAsAlone(dir, 2);
    expect(places(errors)).toContain(`${positionOf(dir, 'main.ts', 'between')} TS2322`);
  });

  it('pretty', { timeout: MINUTE }, () => {
    const dir = project({
      'main.ts': `${HEAD}export interface Shape { a: number }
export const container = defineBuilderConfig({
  injections: [{ token: Db }],
});
export const shape: Shape = { a: 'one' };
`,
    });
    const expected = run(dir, TSC, '-p', '.', '--noEmit', '--pretty', 'true');
    expect(expected, 'the related information of the compiler alone').toContain('interface Shape');
    expect(run(dir, TSPC, '-p', '.', '--noEmit', '--pretty', 'true')).toBe(expected);
  });

  it('declarations', { timeout: MINUTE }, () => {
    const dir = project({
      'main.ts': `${HEAD}export const container = defineBuilderConfig({
  injections: [{ token: Db }],
});
export const Anon = class { private x = 1; };
`,
    }, { declaration: true });
    const errors = expectAsAlone(dir, 1);
    expect(errors[0]?.code).toBe('TS4094');
  });

  it('second build', { timeout: 3 * MINUTE }, () => {
    for (const mode of ['incremental', 'build']) {
      const dir = project(MIXED, { ...STRICT_UNUSED, ...(mode === 'build' ? { composite: true } : { incremental: true, declaration: true }) });
      const once = (): Problem[] => mode === 'build'
        ? problemsOf(run(dir, TSPC, '-b', 'tsconfig.json', '--pretty', 'false'))
        : patched(dir);
      const first = once();
      expectMixed(dir, first, `${mode}: first build`);
      const second = once();
      expect(places(second), `${mode}: second build, nothing changed`).toEqual(places(first));
      expectMixed(dir, second, `${mode}: second build`);
      expectMixed(dir, once(), `${mode}: third build`);
      // Lines added inside the config only: the text the compiler reads is the same, the source positions are not.
      write(dir, 'extends.ts', EXTENDS.replace("name: 'Extended',", "name: 'Extended',\n\n"));
      expectMixed(dir, once(), `${mode}: lines added inside a config`);
    }
  });

  it('watch', { timeout: 3 * MINUTE }, async () => {
    const dir = project(MIXED, { ...STRICT_UNUSED, declaration: true });
    const next = watch(dir);
    expectMixed(dir, problemsOf(await next()), 'first report');
    write(dir, 'around.ts', AROUND.replace('export const above', '// a line more\nexport const above'));
    expectMixed(dir, problemsOf(await next()), 'rebuild of an edited file');
    write(dir, 'extends.ts', EXTENDS.replace("name: 'Extended',", "name: 'Extended',\n\n"));
    expectMixed(dir, problemsOf(await next()), 'rebuild after lines added inside a config');
  });

  it('the last call removed, on a second build', { timeout: 2 * MINUTE }, () => {
    for (const { label, options, args } of HELD_MODES) {
      const dir = project({ 'a.ts': HELD_A, 'b.ts': HELD_B }, options);
      const once = (): string => run(dir, TSPC, ...args, '--pretty', 'false');
      expectHeld(once(), `${label}: first build`);
      write(dir, 'a.ts', PLAIN_A);
      expectHeld(once(), `${label}: the call removed`);
      expectHeld(once(), `${label}: the build after`);
    }
  });

  it('the last call removed, under --watch', { timeout: 2 * MINUTE }, async () => {
    const dir = project({ 'a.ts': HELD_A, 'b.ts': HELD_B }, { declaration: true });
    const next = watch(dir);
    expectHeld(await next(), 'first report');
    write(dir, 'a.ts', PLAIN_A);
    expectHeld(await next(), 'the call removed');
  });

  it('a buildinfo of the transformer read by plain tsc', { timeout: 2 * MINUTE }, () => {
    for (const { label, options, args } of HELD_MODES) {
      const dir = project({ 'a.ts': HELD_A, 'b.ts': HELD_B }, options);
      expectHeld(run(dir, TSPC, ...args, '--pretty', 'false'), `${label}: tspc`);
      expectHeld(run(dir, TSC, ...args, '--pretty', 'false'), `${label}: plain tsc`);
      expectHeld(run(dir, TSPC, ...args, '--pretty', 'false'), `${label}: tspc again`);
    }
  });

  it('a rewritten file after two builds that write the buildinfo', { timeout: 2 * MINUTE }, () => {
    for (const { label, options, args } of HELD_MODES) {
      const dir = project({ 'main.ts': HELD_CONTAINER, 'other.ts': 'export const other = 1;\n' }, options);
      for (const other of [1, 2, 3]) {
        write(dir, 'other.ts', `export const other = ${other};\n`);
        const report = run(dir, TSPC, ...args, '--pretty', 'false');
        expect(places(problemsOf(report)), `${label}: build ${other}\n${report}`).toEqual(['src/main.ts(4,14) TS2322']);
      }
    }
  });

  it('a place in a rewritten file named by another file', { timeout: 2 * MINUTE }, () => {
    for (const { label, options, args } of HELD_MODES) {
      const dir = project({ 'a.ts': UNDER_A, 'b.ts': HELD_B }, options);
      for (const build of ['first build', 'second build']) {
        expect(framed(dir, args), `${label}: ${build}`).toContain('src/a.ts:4:26');
      }
    }
  });

  it('a related place through a build with a NeoSyringe error', { timeout: 2 * MINUTE }, () => {
    for (const { label, options, args } of HELD_MODES) {
      const dir = project({ 'a.ts': HELD_A, 'b.ts': HELD_B, 'c.ts': SOUND_C }, options);
      const shown = (step: string): void => expect(framed(dir, args), `${label}: ${step}`).toContain('src/a.ts:2:26');
      shown('first build');
      write(dir, 'c.ts', BROKEN_C);
      shown('a NeoSyringe error in a third file');
      write(dir, 'c.ts', SOUND_C);
      shown('the NeoSyringe error fixed');
    }
  });

  it('a related place after the last call is removed', { timeout: 2 * MINUTE }, () => {
    for (const { label, options, args } of HELD_MODES) {
      const dir = project({ 'a.ts': CALL_ABOVE_A, 'b.ts': HELD_B }, options);
      const shown = (step: string): void => expect(framed(dir, args), `${label}: ${step}`).toContain('src/a.ts:3:26');
      shown('first build');
      write(dir, 'a.ts', CALL_GONE_A);
      shown('the call removed');
      shown('the build after');
      write(dir, 'a.ts', CALL_ABOVE_A);
      shown('the call back');
    }
  });

  /** Each step writes its files and builds: the related place of the error of `b.ts` is the one of the source. */
  function expectRelatedThrough(first: Record<string, string>, steps: [string, Record<string, string>][]): void {
    for (const { label, options, args } of HELD_MODES) {
      const dir = project(first, options);
      for (const [step, files] of [['first build', {}], ...steps] as [string, Record<string, string>][]) {
        for (const [name, text] of Object.entries(files)) write(dir, name, text);
        expect(framed(dir, args), `${label}: ${step}`).toContain('src/a.ts:3:26');
      }
    }
  }

  it('a related place cached beside a NeoSyringe error', { timeout: 2 * MINUTE }, () => {
    expectRelatedThrough({ 'a.ts': CALL_ABOVE_A, 'b.ts': HELD_B, 'c.ts': SOUND_C }, [
      ['b.ts edited beside a NeoSyringe error', { 'b.ts': EDITED_B, 'c.ts': BROKEN_C }],
      ['the NeoSyringe error fixed', { 'c.ts': SOUND_C }],
    ]);
  });

  it('a related place cached without the call', { timeout: 2 * MINUTE }, () => {
    expectRelatedThrough({ 'a.ts': CALL_ABOVE_A, 'b.ts': HELD_B }, [
      ['the call removed, b.ts edited', { 'a.ts': CALL_GONE_A, 'b.ts': EDITED_B }],
      ['the call back', { 'a.ts': CALL_ABOVE_A }],
    ]);
  });

  it('a related place cached before the first call', { timeout: 2 * MINUTE }, () => {
    // `c.ts` brings the declarations of the package into the program, so the first call brings no new file: `b.ts` stays unchecked.
    const types = "import type {} from '@djodjonx/neosyringe';\n" + SOUND_C;
    expectRelatedThrough({ 'a.ts': NEVER_CALLED_A, 'b.ts': HELD_B, 'c.ts': types }, [['the first call added', { 'a.ts': CALL_ABOVE_A }]]);
  });

  it('a related place cached beside another container', { timeout: 2 * MINUTE }, () => {
    // The first build rewrites `c.ts` and not `a.ts`: the other way a place in `a.ts` is cached on its source text.
    expectRelatedThrough({ 'a.ts': NEVER_CALLED_A, 'b.ts': HELD_B, 'c.ts': HELD_CONTAINER }, [['the first call added', { 'a.ts': CALL_ABOVE_A }]]);
  });

  it('a project with no container, its buildinfo read by plain tsc', { timeout: 2 * MINUTE }, () => {
    for (const { label, options, args } of HELD_MODES) {
      const dir = project({ 'a.ts': NEVER_CALLED_A, 'b.ts': HELD_B }, options);
      const once = (compiler: string): string => run(dir, compiler, ...args, '--pretty', 'false');
      for (const [step, compiler] of [['tspc', TSPC], ['plain tsc', TSC], ['tspc again', TSPC]] as const) {
        const report = once(compiler);
        const errors = places(problemsOf(report)).filter((place) => place.startsWith('src/b.ts'));
        expect(errors, `${label}: ${step}\n${report}`).toEqual(HELD_ERRORS);
      }
    }
  });

  it('a related place under --watch, the call added and removed', { timeout: 2 * MINUTE }, async () => {
    const dir = project({ 'a.ts': NEVER_CALLED_A, 'b.ts': HELD_B, 'c.ts': SOUND_C }, { incremental: true, declaration: true });
    const next = watch(dir, 'true');
    const shown = async (step: string): Promise<void> => expect((await next()).replace(/\x1b\[[0-9;]*m/g, ''), step).toContain('src/a.ts:3:26');
    await shown('first report');
    const steps: [string, string, string][] = [
      ['the first call added', 'a.ts', CALL_ABOVE_A],
      ['a NeoSyringe error', 'c.ts', BROKEN_C],
      ['the call removed beside it', 'a.ts', CALL_GONE_A],
      ['the NeoSyringe error fixed', 'c.ts', SOUND_C],
      ['the call back', 'a.ts', CALL_ABOVE_A],
    ];
    for (const [step, name, text] of steps) {
      write(dir, name, text);
      await shown(step);
    }
  });

  it('generated code', { timeout: 2 * MINUTE }, () => {
    const unnamed = project({ 'main.ts': UNUSED }, STRICT_UNUSED);
    expect(alone(unnamed)).toEqual([]);
    const generated = patched(unnamed).filter((problem) => !ofAnImport(problem));
    expectGenerated(generated, positionOf(unnamed, 'main.ts', 'defineBuilderConfig({'), 'default');

    // Two containers: the helpers both call are written once, and are those of the first one.
    const two = `${IMPORTS}export class Db {}
export class Other {}
export const used: unknown = [definePartialConfig, useInterface];
export const first = defineBuilderConfig({ injections: [{ token: Db }] });
export const other = defineBuilderConfig({ name: 'Second', injections: [{ token: Other }] });
`;
    const dir = project({ 'main.ts': two }, STRICT_UNUSED);
    const errors = patched(dir).filter((problem) => !ofAnImport(problem));
    const firstAt = positionOf(dir, 'main.ts', 'defineBuilderConfig({ injections');
    const secondAt = positionOf(dir, 'main.ts', "defineBuilderConfig({ name: 'Second'");
    const ofFirst = errors.filter((error) => error.at === firstAt);
    const ofSecond = errors.filter((error) => error.at === secondAt);
    expect([...ofFirst, ...ofSecond]).toHaveLength(errors.length);
    expectGenerated(ofFirst, firstAt, 'first');
    expectGenerated(ofSecond, secondAt, 'Second');
  });
});
