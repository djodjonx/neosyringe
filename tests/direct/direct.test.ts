import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findRuntime } from './binary';
import {
  PERMISSIONS,
  REGISTER,
  directSandbox,
  launch,
  launchRunning,
  project,
  releaseDirect,
  run,
  type DirectSandbox,
  type Ran,
} from './project';

/**
 * A container run with no build by a real Deno or Node, through the built `register` entry. The runtime and its version choose
 * the tests: Deno 2.8.3 and Node 22.18.0 and newer run the entry, an older one is refused.
 */

const TIMEOUT = 300_000;
const runtime = findRuntime();
const MINIMUM = runtime.name === 'deno' ? '2.8.3' : '22.18.0';
const atLeast = (version: string): boolean => runtime.version.localeCompare(version, 'en', { numeric: true }) >= 0;
const supported = atLeast(MINIMUM);
/** Under `--watch`, Deno 2.8.3 to 2.9.1 never import the `--import` module: nothing of the entry runs. */
const watches = atLeast('2.9.2');

const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";

/** A container with one class: the program prints `said`. */
const app = (said: string): string => `${NEO}class Greeter { greet() { return '${said}'; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
console.log(container.resolve(Greeter).greet());
`;

let made: DirectSandbox | undefined;

beforeAll(() => {
  made = directSandbox(runtime);
}, TIMEOUT);

afterAll(() => releaseDirect(made));

function sandbox(): DirectSandbox {
  if (made === undefined) throw new Error('no sandbox');
  return made;
}

/** What a run printed on success: its status and its output. Node warns on stderr about its own type stripping. */
const said = (ran: Ran): { status: number | null; stdout: string; stderr?: string } =>
  (ran.status === 0 ? { status: ran.status, stdout: ran.stdout } : ran);

/** The 1-based line of `part` in `source`. */
const lineOf = (source: string, part: string): string => String(source.slice(0, source.indexOf(part)).split('\n').length);

/** The line of the first stack frame in this file. Deno writes it as a `file:` URL, Node as a path. */
function frameLine(stderr: string, file: string): string | undefined {
  const frame = stderr.split('\n').find((line) => /^\s+at /.test(line) && line.includes(`${file}:`));
  return frame?.slice(frame.indexOf(`${file}:`) + file.length + 1).split(':')[0];
}

if (supported) {
  describe(`${runtime.name} ${runtime.version} with the register entry`, () => {
    it('entry file resolves', () => {
      const directory = project(sandbox(), 'entry', { 'src/main.ts': app('entry') });

      const ran = run(sandbox(), directory, 'src/main.ts');
      expect(said(ran)).toEqual({ status: 0, stdout: 'entry\n' });
      // The entry asks Node to strip a text: its warning that this is experimental stays out of the run.
      expect(ran.stderr).toBe('');
      const without = run(sandbox(), directory, 'src/main.ts', false);
      expect(without.status).not.toBe(0);
      expect(without.stderr).toContain('defineBuilderConfig() called at runtime');
    }, TIMEOUT);

    it('missing dependency fails', () => {
      const directory = project(sandbox(), 'missing', {
        'main.ts': `${NEO}class Ghost {}
class Service { ghost: Ghost; constructor(ghost: Ghost) { this.ghost = ghost; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Service }] });
console.log('started');
`,
      });

      const ran = run(sandbox(), directory, 'main.ts');

      expect(ran.stderr).toMatch(/main\.ts:4:\d+ error NEO_MISSING_PROVIDER/);
      expect(ran.stderr).not.toContain('analysisErrors');
      expect(ran.status).not.toBe(0);
      expect(ran.stdout).toBe('');
    }, TIMEOUT);

    it('partials, factories and parents resolve', () => {
      const directory = project(sandbox(), 'folders', {
        'shared/logger.ts': 'export interface ILogger { log(): string }\n',
        'shared/parent.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { ILogger } from './logger.ts';
class ConsoleLogger implements ILogger { log() { return 'from the parent'; } }
export const parent = defineBuilderConfig({ injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });
export const parentId = useInterface<ILogger>();
`,
        'lib/greets.ts': 'export interface IGreets { greet(): string }\n',
        'lib/service.ts': "export class Service { greet() { return 'from the partial'; } }\n",
        'lib/partial.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import type { IGreets } from './greets.ts';
import { Service } from './service.ts';
export const partial = definePartialConfig({ injections: [{ token: useInterface<IGreets>(), provider: Service }] });
`,
        'src/main.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { IGreets } from '../lib/greets.ts';
import { partial } from '../lib/partial.ts';
import type { ILogger } from '../shared/logger.ts';
import { parent, parentId } from '../shared/parent.ts';
interface IValue { n: number }
export const container = defineBuilderConfig({
  useContainer: parent,
  extends: [partial],
  injections: [{ token: useInterface<IValue>(), useFactory: true, dependencies: [], provider: async () => ({ n: 7 }) }],
});
await container.initialize();
console.log(parentId === useInterface<ILogger>(), container.resolve(useInterface<ILogger>()).log());
console.log(container.resolve(useInterface<IGreets>()).greet(), container.resolve(useInterface<IValue>()).n);
`,
      });

      expect(said(run(sandbox(), directory, 'src/main.ts'))).toEqual({ status: 0, stdout: 'true from the parent\nfrom the partial 7\n' });
    }, TIMEOUT);

    it('errors keep their user line', () => {
      const partial = `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
export interface IBroken { n: number }
export const partial = definePartialConfig({ injections: [
  { token: useInterface<IBroken>(), useFactory: true, dependencies: [], provider: (): IBroken => {
    throw new Error('in the factory');
  } },
] });
`;
      const after = `${NEO}import { partial } from '../lib/partial.ts';
export const container = defineBuilderConfig({
  name: 'App',
  extends: [partial],
  injections: [],
});
console.log('built');
throw new Error('after');
`;
      const factory = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { partial, type IBroken } from '../lib/partial.ts';
export const container = defineBuilderConfig({ name: 'App', extends: [partial], injections: [] });
container.resolve(useInterface<IBroken>());
`;
      const directory = project(sandbox(), 'lines', { 'lib/partial.ts': partial, 'src/after.ts': after, 'src/factory.ts': factory });
      const at = (file: string): string => path.join(directory, file);

      const thrown = run(sandbox(), directory, 'src/after.ts');
      expect(thrown.stdout, thrown.stderr).toBe('built\n');
      expect(frameLine(thrown.stderr, at('src/after.ts')), thrown.stderr).toBe(lineOf(after, "throw new Error('after')"));

      const built = run(sandbox(), directory, 'src/factory.ts');
      expect(built.stderr).toContain('in the factory');
      expect(frameLine(built.stderr, at('lib/partial.ts')), built.stderr).toBe(lineOf(partial, "throw new Error('in the factory')"));
      expect(frameLine(built.stderr, at('src/factory.ts')), built.stderr).toBe(lineOf(factory, 'container.resolve'));

      /** A container file with a fifth line the runtime refuses. */
      const refused = (line: string): string => `${NEO}class A {}
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: A }] });
console.log('built');
${line}
`;
      // Deno runs an enum and a parameter property, and has its own message for a decorator.
      const lines: Readonly<Record<string, string>> = runtime.name === 'deno' ? { syntax: 'const y = ;' } : {
        syntax: 'const y = ;',
        enumeration: 'enum Mood { Happy }',
        property: 'class B { constructor(private a: A) {} }',
        decorator: '@((target: unknown) => {}) class C {}',
      };
      const files = Object.fromEntries(Object.entries(lines).map(([name, line]) => [`${name}.ts`, refused(line)]));
      const rejected = project(sandbox(), 'refused', files);

      for (const file of Object.keys(files)) {
        const withHook = run(sandbox(), rejected, file);
        const without = run(sandbox(), rejected, file, false);
        const place = (ran: Ran) => ({
          status: ran.status,
          line: new RegExp(`${file.replace('.', '\\.')}:(\\d+)`).exec(ran.stderr)?.[1],
          error: /^(?:error: )?\w*Error(?: \[\w+\])?: .*$/m.exec(ran.stderr)?.[0],
        });
        expect(place(without).line, without.stderr).toBe('5');
        expect(place(withHook), withHook.stderr).toEqual(place(without));
      }
    }, TIMEOUT);

    it('no-container files are unchanged', () => {
      const directory = project(sandbox(), 'plain', {
        'other.ts': "export const other: string = 'other';\n",
        'main.ts': "import { other } from './other.ts';\nconsole.log(other);\n",
        'caught.ts': "try {\n  await import('./nope.ts');\n} catch (error) {\n  console.log((error as Error).message);\n}\n",
        'thrown.ts': "const before: string = 'before';\nconsole.log(before);\nthrow new TypeError('thrown');\n",
        'missing.ts': "import { x } from './nope.ts';\nconsole.log(x);\n",
      });
      /** The pid of Node is in its warnings. */
      const run_ = (file: string, hook: boolean): Ran => {
        const ran = run(sandbox(), directory, file, hook);
        return { ...ran, stderr: ran.stderr.replace(/\(node:\d+\)/g, '(node)') };
      };

      expect(run_('main.ts', true)).toEqual(run_('main.ts', false));
      // With any load hook, one that only passes files on too, Deno adds the place of the `import()` to the message.
      const caught = (hook: boolean): Ran => {
        const ran = run_('caught.ts', hook);
        return runtime.name === 'deno' ? { ...ran, stdout: ran.stdout.replace(/^ {4}at file:\S+:\d+:\d+\n/m, '') } : ran;
      };
      expect(caught(true)).toEqual(caught(false));
      expect(run_('main.ts', true).stdout).toBe('other\n');
      expect(run_('caught.ts', true).stdout).toContain('nope.ts');

      for (const [file, part] of [['thrown.ts', 'thrown.ts:3:7'], ['missing.ts', 'nope.ts']] as const) {
        const withHook = run_(file, true);
        const without = run_(file, false);
        if (runtime.name === 'deno') {
          expect(withHook, file).toEqual(without);
        } else {
          // With a load hook Node takes another loader path: its own frames and its source header may differ.
          const failure = (ran: Ran) => ({
            status: ran.status,
            stdout: ran.stdout,
            error: /^\w*Error(?: \[\w+\])?: .*$/m.exec(ran.stderr)?.[0],
            frames: ran.stderr.split('\n').filter((line) => /^\s+at .*(?:thrown|missing)\.ts:\d+:\d+/.test(line)).map((line) => /\w+\.ts:\d+:\d+/.exec(line)?.[0]),
          });
          expect(failure(withHook), file).toEqual(failure(without));
          expect(failure(withHook).error, file).toBeDefined();
        }
        expect(withHook.stderr).toContain(part);
      }
    }, TIMEOUT);

    if (runtime.name === 'deno') {
      it('Deno tests, enums and unreadable files', () => {
        const directory = project(sandbox(), 'deno', {
          'container.ts': `${NEO}enum Mood { Happy = 'happy' }
export class Logger { log(text: string) { return text; } }
export class Greeter {
  constructor(private readonly logger: Logger) {}
  greet() { return this.logger.log(Mood.Happy); }
}
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Logger }, { token: Greeter }] });
`,
          'app_test.ts': `import { container, Greeter } from './container.ts';
Deno.test('resolves', () => {
  const greeting: string = container.resolve(Greeter).greet();
  if (greeting !== 'happy') throw new Error(greeting);
});
`,
          'view.tsx': `${NEO}const h = (tag: string): string => tag;
class Greeter {}
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
console.log(<p />);
`,
          'decorated.ts': `${NEO}const Sealed = (_target: unknown, _context?: unknown): void => {};
@Sealed
class Greeter {}
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
`,
        }, { jsx: 'react', jsxFactory: 'h' });

        const tested = launch(sandbox(), directory, ['test', '--import', `npm:${REGISTER}`, ...PERMISSIONS, 'app_test.ts']);
        expect(tested.status, tested.stderr).toBe(0);
        expect(tested.stdout).toMatch(/\b1 passed\b/);
        expect(tested.stderr).toMatch(/^Check .*app_test\.ts/m);

        for (const [file, holds] of [['view.tsx', 'JSX'], ['decorated.ts', 'decorators']] as const) {
          const ran = run(sandbox(), directory, file);
          expect(ran.status, ran.stderr).not.toBe(0);
          expect(ran.stderr).toContain(`NeoSyringe: ${path.join(directory, file)} holds a container and ${holds}`);
          expect(ran.stderr).toContain(`Move the container to a file without ${holds}.`);
        }
      }, TIMEOUT);

      it.runIf(watches)('deno watch injects', async () => {
        const main = `${NEO}import { Clock, Greeter } from './service.ts';
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Clock }, { token: Greeter }] });
console.log(container.resolve(Greeter).greet());
`;
        const clock = "export class Clock { now() { return 'noon'; } }\n";
        const directory = project(sandbox(), 'watch', {
          'main.ts': main,
          'service.ts': `${clock}export class Greeter { greet() { return 'alone'; } }\n`,
        });
        const child = launchRunning(sandbox(), directory, ['run', '--watch', '--no-clear-screen', '--import', `npm:${REGISTER}`, ...PERMISSIONS, 'main.ts']);
        let output = '';
        child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
        child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString(); });
        const printed = (part: string): Promise<void> => new Promise((resolve, reject) => {
          const look = (): void => {
            if (!output.includes(part)) return;
            stop();
            resolve();
          };
          const fail = (): void => {
            stop();
            reject(new Error(`the watcher never printed ${part}:\n${output}`));
          };
          const timer = setTimeout(fail, 90_000);
          const stop = (): void => {
            clearTimeout(timer);
            child.stdout.off('data', look);
            child.stderr.off('data', look);
            child.off('exit', fail);
          };
          child.stdout.on('data', look);
          child.stderr.on('data', look);
          child.on('exit', fail);
          look();
        });
        try {
          await printed('alone\n');
          // The watcher has its watch once the first run has ended.
          await printed('finished');

          writeFileSync(path.join(directory, 'service.ts'), `${clock}export class Greeter {
  clock: Clock;
  constructor(clock: Clock) { this.clock = clock; }
  greet() { return 'with ' + this.clock.now(); }
}
`);

          await printed('with noon\n');
        } finally {
          child.kill('SIGKILL');
        }
      }, TIMEOUT);
    } else {
      it('Node folders, require, node test and 7.1', () => {
        // The working directory holds no tsconfig.json: only the folder of the entry has one.
        const nested = project(sandbox(), 'from-parent/app', { 'src/main.ts': app('from the parent') });
        expect(said(run(sandbox(), path.dirname(nested), 'app/src/main.ts'))).toEqual({ status: 0, stdout: 'from the parent\n' });

        const directory = project(sandbox(), 'node', {
          'container.ts': `${NEO}export class Greeter { greet() { return 'required'; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
`,
          'uses.cjs': "const { container, Greeter } = require('./container.ts');\nconsole.log(container.resolve(Greeter).greet());\n",
          // Node 22.18.0 cannot `require` an ES module from a `.cjs` its ES loader reads, once any load hook is there.
          'main.mjs': "import { createRequire } from 'node:module';\ncreateRequire(import.meta.url)('./uses.cjs');\n",
          'app.test.ts': `import assert from 'node:assert';
import { test } from 'node:test';
import { container, Greeter } from './container.ts';
test('resolves', () => { assert.equal(container.resolve(Greeter).greet(), 'required'); });
`,
        });
        expect(said(run(sandbox(), directory, 'main.mjs'))).toEqual({ status: 0, stdout: 'required\n' });

        // Node 26 has no `--experimental-transform-types`. With it, an enum in a container file runs.
        if (!atLeast('26.0.0')) {
          const moody = project(sandbox(), 'transform', {
            'main.ts': `${app('transformed')}enum Mood { Happy = 'happy' }\nconsole.log(Mood.Happy);\n`,
          });
          expect(said(launch(sandbox(), moody, ['--experimental-transform-types', '--import', REGISTER, 'main.ts']))).toEqual({ status: 0, stdout: 'transformed\nhappy\n' });
        }

        const tested = launch(sandbox(), directory, ['--import', REGISTER, '--test', 'app.test.ts']);
        expect(tested.status, `${tested.stdout}${tested.stderr}`).toBe(0);
        expect(tested.stdout).toMatch(/\bpass 1\b/);

        // TypeScript 7.1 is read by a child process: the program still ends by itself.
        const native = directSandbox(runtime, 'native');
        try {
          const newest = project(native, 'native', { 'main.ts': app('on 7.1') });
          expect(said(run(native, newest, 'main.ts'))).toEqual({ status: 0, stdout: 'on 7.1\n' });
        } finally {
          releaseDirect(native);
        }
      }, TIMEOUT);
    }
  });
} else {
  describe(`${runtime.name} ${runtime.version} with the register entry`, () => {
    it('old runtime is refused', () => {
      const directory = project(sandbox(), 'old', { 'main.ts': app('old') });

      const ran = run(sandbox(), directory, 'main.ts');

      const found = `${runtime.name === 'deno' ? 'Deno' : 'Node'} ${runtime.version}`;
      for (const part of [found, `needs ${runtime.name === 'deno' ? 'Deno' : 'Node'} ${MINIMUM}`]) expect(ran.stderr).toContain(part);
      expect(ran.status).not.toBe(0);
      expect(ran.stdout).toBe('');
    }, TIMEOUT);
  });
}
