import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, bunSandbox, project, releaseBun, run, type BunSandbox } from './project';

const TIMEOUT = 300_000;

/** A container with one class: the program prints `said`. */
const app = (said: string): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Greeter { greet() { return '${said}'; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
console.log(container.resolve(Greeter).greet());
`;

const MISSING = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Ghost {}
class Service { constructor(public ghost: Ghost) {} }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Service }] });
`;

let made: BunSandbox | undefined;

beforeAll(() => {
  made = bunSandbox();
}, TIMEOUT);

afterAll(() => releaseBun(made));

function sandbox(): BunSandbox {
  if (made === undefined) throw new Error('no sandbox');
  return made;
}

describe('Bun.build finds the project', () => {
  it('a build from the parent finds the tsconfig', () => {
    const directory = project(sandbox(), 'parent', { 'src/main.ts': app('parent') });
    const parent = path.dirname(directory);

    const [built] = build(sandbox(), parent, [{ entrypoints: ['parent/src/main.ts'], outdir: 'parent/out' }]);

    expect(built).toEqual({ success: true, message: '' });
    expect(run(sandbox(), path.join(directory, 'out/main.js')).stdout).toBe('parent\n');
  }, TIMEOUT);

  it('a build from the parent with root set', () => {
    const directory = project(sandbox(), 'rooted', { 'main.ts': app('rooted') });
    const parent = path.dirname(directory);

    const [built] = build(sandbox(), parent, [{ entrypoints: ['rooted/main.ts'], root: 'rooted', outdir: 'rooted/out' }]);

    expect(built).toEqual({ success: true, message: '' });
    expect(run(sandbox(), path.join(directory, 'out/main.js')).stdout).toBe('rooted\n');
  }, TIMEOUT);

  it('two projects from one cwd', () => {
    const first = project(sandbox(), 'first', { 'main.ts': app('first') });
    const second = project(sandbox(), 'second', { 'main.ts': app('second') });

    const built = build(sandbox(), path.dirname(first), [
      { entrypoints: ['first/main.ts'], outdir: 'first/out' },
      { entrypoints: ['second/main.ts'], outdir: 'second/out' },
    ]);

    expect(built).toEqual([{ success: true, message: '' }, { success: true, message: '' }]);
    expect(run(sandbox(), path.join(first, 'out/main.js')).stdout).toBe('first\n');
    expect(run(sandbox(), path.join(second, 'out/main.js')).stdout).toBe('second\n');
  }, TIMEOUT);

  it('a failed build between two good ones on one plugin', () => {
    const good = project(sandbox(), 'good', { 'main.ts': app('good') });
    project(sandbox(), 'bad', { 'main.ts': MISSING });

    const [before, failed, after] = build(sandbox(), path.dirname(good), [
      { entrypoints: ['good/main.ts'], outdir: 'good/before' },
      { entrypoints: ['bad/main.ts'], outdir: 'bad/out' },
      { entrypoints: ['good/main.ts'], outdir: 'good/after' },
    ]);

    expect(before).toEqual({ success: true, message: '' });
    expect(failed?.success).toBe(false);
    expect(failed?.message).toContain('NEO_MISSING_PROVIDER');
    expect(after).toEqual({ success: true, message: '' });
    expect(run(sandbox(), path.join(good, 'after/main.js')).stdout).toBe('good\n');
  }, TIMEOUT);
});

/** Expressions a print on one line could change, and a class of the file named like a global. */
const EXPRESSIONS = `[
  String(process.env.NODE_ENV),
  String(process.env.BUN_ENV),
  String.raw\`a\\nb\`,
  'c\\nd',
  \`e
f\\\`\${'g'}\`,
  __filename.slice(-7),
  require('node:path').posix.sep,
  new Function().said,
  process.env['NODE_ENV'],
  process.env['BUN_ENV'],
  process['env'].NODE_ENV,
  process.env[\`NODE_ENV\`],
  process.env['NODE' + '_ENV'],
  process.env?.NODE_ENV,
  process?.env.BUN_ENV,
  process.env?.['NODE_ENV'],
]`;

const SHADOW = "class Function { said = 'mine'; }\n";

const VALUES = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
${SHADOW}interface Values { read(): string[] }
export const container = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: useInterface<Values>(), useFactory: true, dependencies: [], provider: () => ({ read: () => ${EXPRESSIONS} }) },
  ],
});
console.log(JSON.stringify(container.resolve(useInterface<Values>()).read()));
`;

/** The same expressions with no container: the plugin leaves this file alone, so these are the values of \`Bun.build\`. */
const REFERENCE = `${SHADOW}console.log(JSON.stringify(${EXPRESSIONS}));
`;

/** Reads in brackets: a \`define\` of the build names the dot form only. */
const BRACKETS = "[process.env['API'], CONFIG['url'], process.env.API, CONFIG.url]";
const CONFIG = "declare const CONFIG: Record<string, string>;\nObject.assign(globalThis, { CONFIG: { url: 'run' } });\n";
const DEFINED = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
${CONFIG}interface Values { read(): (string | undefined)[] }
export const container = defineBuilderConfig({
  injections: [{ token: useInterface<Values>(), useFactory: true, dependencies: [], provider: () => ({ read: () => ${BRACKETS} }) }],
});
console.log(JSON.stringify(container.resolve(useInterface<Values>()).read()));
`;

/** A tagged template that reads a line break: no print on one line can hold it. */
const TAGGED = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface Values { read(): string }
export const container = defineBuilderConfig({
  injections: [{ token: useInterface<Values>(), useFactory: true, dependencies: [], provider: () => ({ read: () => String.raw\`a
b\` }) }],
});
console.log(JSON.stringify(container.resolve(useInterface<Values>()).read()));
`;

const JSX = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
const h = (tag: string, _props: unknown, ...children: string[]): string => tag + ':' + children.join('');
interface View { render(): string }
export const container = defineBuilderConfig({
  injections: [{ token: useInterface<View>(), useFactory: true, dependencies: [], provider: () => ({ render: () => <p>hi</p> }) }],
});
console.log(container.resolve(useInterface<View>()).render());
`;

/** What follows a call continues it: another declaration after a container, `as` after a `useInterface` on three lines. */
const CONTINUED = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface Named { name: string }
class Greeter { greet() { return 'continued'; } }
export const container = defineBuilderConfig({
  injections: [{ token: Greeter }],
}), said = 'yes';
const id = useInterface<
  Named
>() as string;
console.log(container.resolve(Greeter).greet(), said, id.length > 0);
`;

/** Builds `main.ts` or `main.tsx` of a new project from its own folder, and runs the bundle. */
function ranBuild(name: string, files: Readonly<Record<string, string>>, entry = 'main.ts', compilerOptions: object = {}, define?: Readonly<Record<string, string>>): string {
  const directory = project(sandbox(), name, files, compilerOptions);
  expect(build(sandbox(), directory, [{ entrypoints: [entry], outdir: 'out', define }])).toEqual([{ success: true, message: '' }]);
  const ran = run(sandbox(), path.join(directory, 'out/main.js'), [], { NODE_ENV: 'probe', BUN_ENV: 'zz', API: 'run' });
  return ran.status === 0 ? ran.stdout : ran.stderr;
}

describe('Bun.build gives a working container', () => {
  it('a built project resolves its services', () => {
    expect(ranBuild('works', { 'main.ts': app('works') })).toBe('works\n');
  }, TIMEOUT);

  it('an executable resolves its services', () => {
    const directory = project(sandbox(), 'compiled', { 'main.ts': app('compiled') });

    expect(build(sandbox(), directory, [{ entrypoints: ['main.ts'], compile: { outfile: 'app' } }])).toEqual([{ success: true, message: '' }]);
    expect(run(sandbox(), path.join(directory, 'app')).stdout).toBe('compiled\n');
  }, TIMEOUT);

  it('a relative project starts at the working directory', () => {
    const directory = project(sandbox(), 'named', { 'main.ts': app('named') });

    const built = build(sandbox(), path.dirname(directory), [{ entrypoints: ['named/main.ts'], outdir: 'named/out' }], { project: 'named/tsconfig.json' });

    expect(built).toEqual([{ success: true, message: '' }]);
    expect(run(sandbox(), path.join(directory, 'out/main.js')).stdout).toBe('named\n');
  }, TIMEOUT);

  it('a missing dependency fails the build with NEO_MISSING_PROVIDER, file, line and column', () => {
    const directory = project(sandbox(), 'missing', { 'main.ts': MISSING });

    const [built] = build(sandbox(), directory, [{ entrypoints: ['main.ts'], outdir: 'out' }]);

    expect(built?.success).toBe(false);
    expect(built?.message).toMatch(/main\.ts:4:\d+ error NEO_MISSING_PROVIDER/);
  }, TIMEOUT);

  it('a resolve of an unregistered class fails the build', () => {
    const directory = project(sandbox(), 'unregistered', { 'main.ts': `${app('never')}class Stranger {}\ncontainer.resolve(Stranger);\n` });

    const [built] = build(sandbox(), directory, [{ entrypoints: ['main.ts'], outdir: 'out' }]);

    expect(built?.success).toBe(false);
    expect(built?.message).toContain('Stranger');
    expect(built?.message).toContain('invalid resolve call');
  }, TIMEOUT);
});

describe('Bun.build keeps the values of the user file', () => {
  it('the values of a factory are kept', () => {
    const reference = ranBuild('reference', { 'main.ts': REFERENCE });
    expect(reference).toContain('"a\\\\nb","c\\nd","e\\nf`g","main.ts","/","mine","');

    expect(ranBuild('values', { 'main.ts': VALUES })).toBe(reference);
  }, TIMEOUT);

  it('a define of the build reaches the reads of a factory as it does outside one', () => {
    const define = { 'process.env.API': '"built"', 'CONFIG.url': '"built"' };
    const reference = ranBuild('defined-reference', { 'main.ts': `${CONFIG}console.log(JSON.stringify(${BRACKETS}));\n` }, 'main.ts', {}, define);
    expect(reference).toContain('"built","built"]');

    expect(ranBuild('defined', { 'main.ts': DEFINED }, 'main.ts', {}, define)).toBe(reference);
  }, TIMEOUT);

  it('a tagged template over two lines keeps its value', () => {
    expect(ranBuild('tagged', { 'main.ts': TAGGED })).toBe('"a\\nb"\n');
  }, TIMEOUT);

  it('a factory with JSX keeps the jsxFactory of the tsconfig', () => {
    expect(ranBuild('jsx', { 'main.tsx': JSX }, 'main.tsx', { jsx: 'react', jsxFactory: 'h' })).toBe('p:hi\n');
  }, TIMEOUT);

  it('what follows a rewritten call still continues it', () => {
    expect(ranBuild('continued', { 'main.ts': CONTINUED })).toBe('continued yes true\n');
  }, TIMEOUT);

  it('an unused container is removed from the bundle', () => {
    const directory = project(sandbox(), 'unused', {
      'main.ts': "import { said } from './wiring';\nconsole.log(said);\n",
      'wiring.ts': `${app('hidden').replace('console.log(container.resolve(Greeter).greet());\n', '')}export const said = 'used';\n`,
    });

    expect(build(sandbox(), directory, [{ entrypoints: ['main.ts'], outdir: 'out' }])).toEqual([{ success: true, message: '' }]);
    expect(run(sandbox(), path.join(directory, 'out/main.js')).stdout).toBe('used\n');
    expect(readFileSync(path.join(directory, 'out/main.js'), 'utf8')).not.toContain('.__neoInstalled ??=');
  }, TIMEOUT);
});
