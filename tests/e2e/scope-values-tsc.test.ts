import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { skipOnNative } from './helpers/native-skip';
import { removeTree } from './helpers/remove-tree';

// #579: a wrong scope value stops a `tsc` build. The transformer gives the compiler a class whose `createScope` takes string ids,
// so the compiler's errors inside the scope calls are those of the source program. Needs `pnpm build`.
// TypeScript 7.1 has the same cases in packages/cli/tests/cli-on-ts71.test.ts.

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

/** The container has two inputs. Its file is one the build rewrites: a call written in it moves to another line there. */
const CONTAINER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

export interface Req { id: string }
export interface Env { name: string }
export class Handler {
  constructor(readonly req: Req) {}
  run(): string { return this.req.id; }
}
export class Plugin {}
export const requests = defineBuilderConfig({
  name: 'Requests',
  scopeInputs: [useInterface<Req>(), useInterface<Env>()],
  injections: [{ token: Handler }, { token: Plugin, multi: true }],
});
export const req = useInterface<Req>();
export const env = useInterface<Env>();
export const aReq = { token: req, useValue: { id: 'a' } };
export const anEnv = { token: env, useValue: { name: 'test' } };
`;
const IMPORTS = "import { aReq, anEnv, env, Handler, req, requests } from './container.js';\n";
const RIGHT = 'requests.createScope({ values: [aReq, anEnv] })';
const WRONG = 'requests.createScope({ values: [{ token: req, useValue: { userId: 1 } }, anEnv] })';
const MAIN = `${IMPORTS}console.log(${RIGHT}.resolve(Handler).run(), typeof env);\n`;

/** A source file: the imports of the container, then one exported function per statement. `unknown`: a declaration cannot name a scope. */
const calls = (...statements: string[]): string =>
  `${IMPORTS}export const used: unknown = [req, env, aReq, anEnv, Handler];\n${statements.map((statement, index) => `export const call${index} = (): unknown => ${statement};\n`).join('')}`;

interface Problem {
  /** `file(line,column)`. */
  at: string;
  code: string;
  /** The message with the lines of its chain. */
  text: string;
}

interface Run {
  status: number | null;
  errors: Problem[];
  wrote: string[];
  stdout: string;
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

const byPlace = (problems: Problem[]): Problem[] => problems.toSorted((a, b) => `${a.at} ${a.code}`.localeCompare(`${b.at} ${b.code}`));

function write(dir: string, name: string, text: string): void {
  writeFileSync(path.join(dir, name), text);
}

function project(files: Record<string, string>, compilerOptions: Record<string, unknown> = {}): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'scope-values-')));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'src'));
  mkdirSync(path.join(dir, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(REPO, 'packages/neosyringe'), path.join(dir, 'node_modules/@djodjonx/neosyringe'), 'junction');
  write(dir, 'package.json', JSON.stringify({ name: 'app', type: 'module' }));
  write(dir, 'tsconfig.json', JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2022', 'DOM'], types: [], strict: true, skipLibCheck: true,
      rootDir: 'src', outDir: 'dist',
      plugins: [{ transform: path.join(REPO, 'packages/unplugin/dist/transformer.cjs'), transformProgram: true }],
      ...compilerOptions,
    },
    include: ['src'],
  }));
  for (const [name, text] of Object.entries(files)) write(dir, `src/${name}`, text);
  return dir;
}

function node(dir: string, ...args: string[]): { status: number | null; stdout: string } {
  const ran = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' });
  return { status: ran.status, stdout: ran.stdout + ran.stderr };
}

/** One run of the patched tsc. */
function tsc(dir: string, ...args: string[]): Run {
  const ran = node(dir, TSPC, '-p', '.', '--pretty', 'false', '--listEmittedFiles', ...args);
  const wrote = [...ran.stdout.matchAll(/^TSFILE: (.+)$/gm)].map((match) => path.basename(match[1]?.trim() ?? '')).filter((name) => name.endsWith('.js'));
  return { status: ran.status, errors: byPlace(problemsOf(ran.stdout)), wrote: wrote.toSorted(), stdout: ran.stdout };
}

/** What the compiler alone says of the source program: the codes, the texts and the positions a refused build owes. */
function compilerAlone(dir: string): Problem[] {
  return byPlace(problemsOf(node(dir, TSC, '-p', '.', '--noEmit', '--pretty', 'false').stdout));
}

const output = (dir: string): string => (existsSync(path.join(dir, 'dist/main.js')) ? node(dir, 'dist/main.js').stdout : 'not written');

/** `file(line` of the first line of a source file that holds `needle`. */
function lineOf(dir: string, name: string, needle: string): string {
  const at = readFileSync(path.join(dir, 'src', name), 'utf8').split('\n').findIndex((line) => line.includes(needle));
  if (at < 0) throw new Error(`no line of ${name} holds ${needle}`);
  return `src/${name}(${at + 1}`;
}

const places = (problems: Problem[]): string[] => problems.map((problem) => `${problem.at.split(',')[0]} ${problem.code}`);

/** A refused build: the errors of the compiler alone at the expected lines, each once, and no file written. */
function expectRefused(dir: string, expected: string[]): Problem[] {
  const alone = compilerAlone(dir);
  expect(places(alone).toSorted(), 'the errors of the compiler alone').toEqual(expected.toSorted());
  const ran = tsc(dir);
  expect(ran.errors, ran.stdout).toEqual(alone);
  expect({ status: ran.status, wrote: ran.wrote }).toEqual({ status: 1, wrote: [] });
  return ran.errors;
}

// On 7.1 the built core reads the native package, and the transformer of ts-patch stops on the classic program it is given.
describe.skipIf(skipOnNative('the tsc transformer (ts-patch) is refused on 7.1: cli-on-ts71.test.ts holds these cases there'))('the values of a scope on tsc', () => {
  it('a scope value of the wrong shape fails tsc at the source line', { timeout: MINUTE }, () => {
    const dir = project({
      'container.ts': `${CONTAINER}export const inContainer = () => ${WRONG};\n`,
      'main.ts': MAIN,
      'wrong.ts': calls(WRONG),
    });
    const errors = expectRefused(dir, [`${lineOf(dir, 'container.ts', 'inContainer')} TS2322`, `${lineOf(dir, 'wrong.ts', 'userId')} TS2322`]);
    for (const error of errors) expect(error.text).toContain('userId');
  });

  it('a missing scope value fails tsc at the source line', { timeout: 2 * MINUTE }, () => {
    const dir = project({
      'container.ts': `${CONTAINER}export const inContainer = () => requests.createScope();\n`,
      'main.ts': MAIN,
      'wrong.ts': calls(
        'requests.createScope({ values: [] })',
        'requests.createScope({ values: [aReq] })',
        'requests.createScope()',
        `${RIGHT}.createScope({ values: [] })`,
        `${RIGHT}.createScope()`,
        "requests['createScope']({ values: [] })",
      ),
    });
    const alone = compilerAlone(dir);
    expect(alone.map((problem) => problem.at.split(',')[0]).toSorted()).toEqual([
      lineOf(dir, 'container.ts', 'inContainer'),
      ...[0, 1, 2, 3, 4, 5].map((index) => lineOf(dir, 'wrong.ts', `call${index}`)),
    ].toSorted());
    expectRefused(dir, places(alone));

    // A template or a bound scope held by a type parameter or by an interface that extends it. One project each: any refused
    // call of a program makes `tsc` print every error of the source.
    for (const held of [
      '<X extends Template>(scope: X): unknown => scope.createScope({ values: [] })',
      '(scope: HeldTemplate): unknown => scope.createScope({ values: [] })',
      '<X extends Bound>(scope: X): unknown => scope.createScope({ values: [] })',
      '(scope: HeldBound): unknown => scope.createScope({ values: [] })',
    ]) {
      const only = project({
        'container.ts': CONTAINER,
        'main.ts': MAIN,
        'held.ts': `${IMPORTS}export const used: unknown = [req, env, aReq, anEnv, Handler];
type Template = typeof requests;
const right = () => requests.createScope({ values: [aReq, anEnv] });
type Bound = ReturnType<typeof right>;
interface HeldTemplate extends Template {}
interface HeldBound extends Bound {}
export const byHeld = ${held};
`,
      });
      expectRefused(only, [`${lineOf(only, 'held.ts', 'const byHeld')} TS2322`]);
    }
  });

  it('a resolve on a template fails tsc at the source line', { timeout: MINUTE }, () => {
    const dir = project({
      'container.ts': `${CONTAINER}export const inContainer = () => requests.resolve(Handler);\n`,
      'main.ts': MAIN,
      'wrong.ts': `import { Plugin } from './container.js';\n${calls('requests.resolve(Handler)', 'requests.resolveAll(Plugin)', 'requests.resolveMany([Handler])', 'requests.initialize()')}`,
    });
    expectRefused(dir, [
      `${lineOf(dir, 'container.ts', 'inContainer')} TS2339`,
      ...[0, 1, 2, 3].map((index) => `${lineOf(dir, 'wrong.ts', `call${index}`)} TS2339`),
    ]);
  });

  /** A right scope, and wrong scope calls under `@ts-expect-error`: in the container file, and in two files the build does not edit. */
  const expectedErrors = {
    'container.ts': `${CONTAINER}export const inContainer = (): unknown =>
  // @ts-expect-error the value is wrong on purpose
  ${WRONG};
`,
    'main.ts': `${IMPORTS}// @ts-expect-error the value is wrong on purpose
${WRONG};
console.log(${RIGHT}.resolve(Handler).run(), typeof env, '// @ts-expect-error');
export const template = (): unknown => {
  /* @ts-expect-error a template does not resolve */
  return requests.resolve(Handler);
};
`,
    'consumer.ts': `${IMPORTS}export const used: unknown = [req, env, aReq, Handler];
export const inside = (): unknown => requests.createScope({
  // @ts-expect-error the value is wrong on purpose
  values: [{ token: req, useValue: { userId: 1 } }, anEnv],
});
`,
    // A file with no value import: it takes the template as a parameter.
    'typed.ts': `import type { requests } from './container.js';
export const unbound = (template: typeof requests): unknown =>
  // @ts-expect-error every value is missing
  template.createScope({ values: [] });
`,
  };

  it('a right scope builds and runs beside an expected error', { timeout: 4 * MINUTE }, async () => {
    for (const options of [{}, { noEmitOnError: true }, { incremental: true }, { incremental: true, noEmitOnError: true }, { composite: true }]) {
      const dir = project(expectedErrors, options);
      const ran = tsc(dir);
      expect(ran.errors, JSON.stringify(options)).toEqual([]);
      expect(ran.status, ran.stdout).toBe(0);
      expect(output(dir), JSON.stringify(options)).toBe('a string // @ts-expect-error\n');
    }

    const watched = project(expectedErrors);
    const watch = watching(watched);
    await watch.build(1);
    write(watched, 'src/consumer.ts', `${expectedErrors['consumer.ts']}export const more = 1;\n`);
    expect(await watch.build(2), watch.log()).toEqual(['0', '0']);

    // A directive that suppresses nothing is still an error, on a right call as on another line.
    const stale = project({
      ...expectedErrors,
      'stale.ts': `${IMPORTS}export const used: unknown = [req, env, anEnv, Handler, aReq];
// @ts-expect-error this call is right
export const right = (): unknown => ${RIGHT};
// @ts-expect-error nothing is wrong here
export const other = 1;
`,
    });
    const refused = tsc(stale);
    expect(places(refused.errors), refused.stdout).toEqual(['src/stale.ts(3 TS2578', 'src/stale.ts(5 TS2578']);
  });

  it('each scope error is listed once and errors outside the calls are as before', { timeout: 2 * MINUTE }, () => {
    const outside = `${IMPORTS}export const used: unknown = [req, env, aReq, anEnv, Handler];
export const count: number = 'one';
export const model: { resolve: unknown } = requests;
`;
    const healthy = project({ 'container.ts': CONTAINER, 'main.ts': MAIN, 'outside.ts': outside });
    expect(places(compilerAlone(healthy))).toEqual(['src/outside.ts(3 TS2322', 'src/outside.ts(4 TS2741']);
    expect(places(tsc(healthy).errors)).toEqual(['src/outside.ts(3 TS2322']);

    const dir = project({ 'container.ts': CONTAINER, 'main.ts': MAIN, 'outside.ts': outside, 'wrong.ts': calls(WRONG) });
    // Refused: the source program is compiled, as after a container error. Its errors are all listed, the scope one once.
    expect(places(tsc(dir).errors)).toEqual(['src/outside.ts(3 TS2322', 'src/outside.ts(4 TS2741', 'src/wrong.ts(3 TS2322']);
    const noEmit = tsc(dir, '--noEmit');
    expect(places(noEmit.errors)).toEqual(['src/wrong.ts(3 TS2322']);
    expect(noEmit.status, noEmit.stdout).not.toBe(0);
  });

  function watching(dir: string): { build: (count: number) => Promise<string[]>; log: () => string } {
    const watch = spawn(process.execPath, [TSPC, '-p', '.', '--watch', '--preserveWatchOutput', '--pretty', 'false'], { cwd: dir });
    children.push(watch);
    let log = '';
    watch.stdout.on('data', (chunk: Buffer) => { log += chunk.toString(); });
    const builds = (): string[] => [...log.matchAll(/Found (\d+) error/g)].map((match) => match[1] ?? '');
    return {
      build: (count) => expect.poll(builds, { timeout: MINUTE / 2 }).toHaveLength(count).then(builds),
      log: () => log,
    };
  }

  it('incremental noEmit and watch refuse a wrong scope value and recover', { timeout: 4 * MINUTE }, async () => {
    const before = calls(RIGHT);
    const after = `${calls(RIGHT)}export const fixed = 'after';\n`;
    const refused = ['src/wrong.ts(3 TS2322'];

    for (const options of [{ incremental: true }, { composite: true }]) {
      const dir = project({ 'container.ts': CONTAINER, 'main.ts': MAIN, 'wrong.ts': before }, options);
      expect(tsc(dir)).toMatchObject({ status: 0, errors: [] });
      write(dir, 'src/wrong.ts', calls(WRONG));
      const red = tsc(dir);
      expect({ status: red.status, errors: places(red.errors), wrote: red.wrote }, red.stdout).toEqual({ status: 1, errors: refused, wrote: [] });
      expect(places(tsc(dir).errors), 'the same build again').toEqual(refused);
      write(dir, 'src/wrong.ts', after);
      const fixed = tsc(dir);
      expect({ status: fixed.status, errors: fixed.errors }, fixed.stdout).toEqual({ status: 0, errors: [] });
      expect(readFileSync(path.join(dir, 'dist/wrong.js'), 'utf8')).toContain('after');
    }

    const checked = project({ 'container.ts': CONTAINER, 'main.ts': MAIN, 'wrong.ts': calls(WRONG) }, { incremental: true, noEmit: true });
    const red = tsc(checked);
    expect(places(red.errors), red.stdout).toEqual(refused);
    expect(red.status).not.toBe(0);
    write(checked, 'src/wrong.ts', after);
    expect(tsc(checked)).toMatchObject({ status: 0, errors: [] });

    const dir = project({ 'container.ts': CONTAINER, 'main.ts': MAIN, 'wrong.ts': before });
    const watch = watching(dir);
    await watch.build(1);
    write(dir, 'src/wrong.ts', calls(WRONG));
    await watch.build(2);
    expect(readFileSync(path.join(dir, 'dist/wrong.js'), 'utf8')).not.toContain('userId');
    write(dir, 'src/wrong.ts', after);
    expect(await watch.build(3), watch.log()).toEqual(['0', '1', '0']);
    expect(readFileSync(path.join(dir, 'dist/wrong.js'), 'utf8')).toContain('after');
  });
});

describe('the pages about the values of a scope', () => {
  const page = (name: string): string => readFileSync(path.join(REPO, 'docs', name), 'utf8');
  const section = (text: string, title: string): string => text.split(`\n${title}\n`)[1]?.split(/\n#{2,3} /)[0] ?? '';

  it('the container and tsc pages say scope values are checked', () => {
    const rewritten = section(page('api/container.md'), '### On the program the plugin rewrites');
    expect(rewritten).toContain("errors of your source inside each call of `createScope`");
    expect(rewritten).not.toContain('checked on the source program and not on the rewritten one');
    expect(section(page('guide/setup/tsc.md'), '## Common mistakes')).toContain('A wrong scope value stops `tsc` and `neosyringe-check build`');
  });
});
