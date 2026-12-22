import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, bunSandbox, project, releaseBun, run, type BuildConfig, type BunSandbox, type Ran } from './project';

const TIMEOUT = 300_000;

/** A container statement on several lines, with a factory that holds a multi-line template and a `'\n'` string. */
const CONTAINER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface Text { read(): string }
class Logger { log() { return 'ok'; } }
const mode = process.argv[2];
if (mode === 'before') throw new Error('before');
export const container = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: Logger },
    {
      token: useInterface<Text>(),
      useFactory: true,
      dependencies: [],
      provider: () => {
        const text = \`a
b\`;
        return { read: () => text + 'c\\nd' };
      },
    },
  ],
});
console.log(JSON.stringify([container.resolve(Logger).log(), container.resolve(useInterface<Text>()).read()]));
if (mode === 'after') throw new Error('after');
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

/** The line of `text` in `source`, 1-based. */
function lineOf(source: string, text: string): number {
  return source.slice(0, source.indexOf(text)).split('\n').length;
}

/** The line of `main.ts` the stack of a thrown error points at, or the whole output when it names none. */
function thrownAt(ran: Ran): number | string {
  const found = /^\s+at (?:.*[\\/(])?main\.ts:(\d+):\d+/m.exec(ran.stderr);
  return found === null ? ran.stderr : Number(found[1]);
}

/** Builds `source` as `main.ts` and answers the program to run: the bundle, or the executable. */
function built(name: string, source: string, config: Omit<BuildConfig, 'entrypoints'>): string {
  const directory = project(sandbox(), name, { 'main.ts': source });
  const [outcome] = build(sandbox(), directory, [{ entrypoints: ['main.ts'], ...config }]);
  expect(outcome).toEqual({ success: true, message: '' });
  return path.join(directory, config.compile?.outfile ?? `${config.outdir ?? '.'}/main.js`);
}

/** The line each throw of the container file is reported at, against the line it is written at. */
function containerLines(program: string): { before: number | string; after: number | string } {
  expect(run(sandbox(), program).stdout).toBe('["ok","a\\nbc\\nd"]\n');
  return { before: thrownAt(run(sandbox(), program, ['before'])), after: thrownAt(run(sandbox(), program, ['after'])) };
}

const EXPECTED = { before: lineOf(CONTAINER, "throw new Error('before')"), after: lineOf(CONTAINER, "throw new Error('after')") };

/** A container whose factory has the body \`body\`: the program prints what it says, then throws. */
const factoryThatReads = (body: string): string => `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface Text { read(): string }
export const container = defineBuilderConfig({
  injections: [
    {
      token: useInterface<Text>(),
      useFactory: true,
      dependencies: [],
      provider: () => ({ read: () => {${body}} }),
    },
  ],
});
console.log(container.resolve(useInterface<Text>()).read());
throw new Error('after');
`;

/** What the program of \`source\` prints, and the line its throw is reported at. */
function saidThenThrown(name: string, source: string): { said: string; thrown: number | string } {
  const ran = run(sandbox(), built(name, source, { outdir: 'out', sourcemap: 'linked' }));
  return { said: ran.stdout, thrown: thrownAt(ran) };
}

describe('Bun.build keeps the lines of the user file', () => {
  it('linked map: lines around the container', () => {
    expect(containerLines(built('linked', CONTAINER, { outdir: 'out', sourcemap: 'linked' }))).toEqual(EXPECTED);
  }, TIMEOUT);

  it('inline map: lines around the container', () => {
    expect(containerLines(built('inline', CONTAINER, { outdir: 'out', sourcemap: 'inline' }))).toEqual(EXPECTED);
  }, TIMEOUT);

  it('executable: lines around the container', () => {
    expect(containerLines(built('executable', CONTAINER, { compile: { outfile: 'app' }, sourcemap: 'linked' }))).toEqual(EXPECTED);
  }, TIMEOUT);

  it('a config longer than its generated text keeps later lines', () => {
    const notes = Array.from({ length: 1000 }, (_, index) => `    // note ${index}`).join('\n');
    const source = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Logger { log() { return 'ok'; } }
export const container = defineBuilderConfig({
  name: 'App',
  injections: [
${notes}
    { token: Logger },
  ],
});
throw new Error(container.resolve(Logger).log());
`;

    expect(thrownAt(run(sandbox(), built('long', source, { outdir: 'out', sourcemap: 'linked' })))).toBe(lineOf(source, 'throw new Error'));
  }, TIMEOUT);

  it('a legal comment in a factory keeps later lines', () => {
    const source = factoryThatReads(`
        //! a line comment a bundler keeps
        /*! and a block one */
        return 'said';
      `);

    expect(saidThenThrown('legal', source)).toEqual({ said: 'said\n', thrown: lineOf(source, "throw new Error('after')") });
  }, TIMEOUT);

  it('a string that reads like a legal comment keeps its value and the later lines', () => {
    const source = factoryThatReads(`
        return ['src/*!x', 'a//!b', \`//!\`].join(' ');
      `);

    expect(saidThenThrown('not-legal', source)).toEqual({ said: 'src/*!x a//!b //!\n', thrown: lineOf(source, "throw new Error('after')") });
  }, TIMEOUT);

  it('a multi-line useInterface outside a container keeps later lines', () => {
    const source = `import { useInterface } from '@djodjonx/neosyringe';
interface ILogger { log(): void }
const id = useInterface<
  ILogger
>();
console.log(id.length > 0);
throw new Error('after');
`;
    const program = built('use-site', source, { outdir: 'out', sourcemap: 'linked' });
    const ran = run(sandbox(), program);

    expect(ran.stdout).toBe('true\n');
    expect(thrownAt(ran)).toBe(lineOf(source, "throw new Error('after')"));
  }, TIMEOUT);
});
