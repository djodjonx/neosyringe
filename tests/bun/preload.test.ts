import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBun } from './binary';
import { bunIn, bunSandbox, project, releaseBun, type BunSandbox, type Ran } from './project';

/**
 * `bun run` and `bun test` with the built preload, declared in a real `bunfig.toml`. The version of the binary chooses the tests:
 * Bun 1.5.0 and newer run the preload, an older one is refused.
 */

const TIMEOUT = 300_000;

const PRELOAD = '"@djodjonx/neosyringe-plugin/bun-preload"';
const BUNFIG = `preload = [${PRELOAD}]\n\n[test]\npreload = [${PRELOAD}]\n`;

const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";

/** A container with one class: the program prints `said`. */
const app = (said: string): string => `${NEO}class Greeter { greet() { return '${said}'; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
console.log(container.resolve(Greeter).greet());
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

/** A project that declares the preload. */
function preloaded(name: string, files: Readonly<Record<string, string>>, compilerOptions: object = {}): string {
  return project(sandbox(), name, { 'bunfig.toml': BUNFIG, ...files }, compilerOptions);
}

/** The same run of `file`, with the `bunfig.toml` of the directory and without it. */
function withAndWithout(directory: string, file: string): { with: Ran; without: Ran } {
  const bunfig = path.join(directory, 'bunfig.toml');
  writeFileSync(bunfig, BUNFIG);
  const preloadedRun = bunIn(sandbox(), directory, ['run', file]);
  rmSync(bunfig);
  return { with: preloadedRun, without: bunIn(sandbox(), directory, ['run', file]) };
}

const CALLED_AT_RUNTIME = 'defineBuilderConfig() called at runtime';

const { version } = findBun();
const [major = 0, minor = 0] = version.split('.').map(Number);

if (major > 1 || (major === 1 && minor >= 5)) {
  describe('the Bun preload', () => {
    it('1.5.0 run with and without preload', () => {
      const directory = project(sandbox(), 'run', { 'main.ts': app('run') });

      const ran = withAndWithout(directory, 'main.ts');

      expect(ran.with).toEqual({ status: 0, stdout: 'run\n', stderr: '' });
      expect(ran.without.status).not.toBe(0);
      expect(ran.without.stderr).toContain(CALLED_AT_RUNTIME);
    }, TIMEOUT);

    it('1.5.0 run from the parent', () => {
      // The working directory holds the bunfig.toml and no tsconfig.json: only the folder of the entry has one.
      const directory = project(sandbox(), 'from-parent/app', { 'src/main.ts': app('from the parent') });
      const parent = path.dirname(directory);
      writeFileSync(path.join(parent, 'bunfig.toml'), BUNFIG);

      expect(bunIn(sandbox(), parent, ['run', 'app/src/main.ts'])).toEqual({ status: 0, stdout: 'from the parent\n', stderr: '' });
    }, TIMEOUT);

    it('1.5.0 tsx container with JSX', () => {
      const directory = preloaded('tsx', {
        'main.tsx': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
const h = (tag: string, _props: unknown, ...children: string[]): string => tag + ':' + children.join('');
interface View { render(): string }
export const container = defineBuilderConfig({
  injections: [{ token: useInterface<View>(), useFactory: true, dependencies: [], provider: () => ({ render: () => <p>hi</p> }) }],
});
console.log(container.resolve(useInterface<View>()).render());
`,
      }, { jsx: 'react', jsxFactory: 'h' });

      expect(bunIn(sandbox(), directory, ['run', 'main.tsx'])).toEqual({ status: 0, stdout: 'p:hi\n', stderr: '' });
    }, TIMEOUT);

    it('1.5.0 bun test resolves a service', () => {
      const directory = preloaded('tested', {
        'app.test.ts': `import { expect, test } from 'bun:test';
import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Greeter { greet() { return 'tested'; } }
const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
test('resolves', () => { expect(container.resolve(Greeter).greet()).toBe('tested'); });
`,
      });

      const ran = bunIn(sandbox(), directory, ['test']);

      expect(ran.stderr).toMatch(/\b1 pass\b/);
      expect(ran.status).toBe(0);
    }, TIMEOUT);

    it('1.5.0 require of a container file', () => {
      const directory = preloaded('required', {
        'container.ts': `${NEO}export class Greeter { greet() { return 'required'; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
`,
        'app.test.ts': `import { expect, test } from 'bun:test';
test('requires', () => {
  const { container, Greeter } = require('./container.ts');
  expect(container.resolve(Greeter).greet()).toBe('required');
});
`,
      });

      const ran = bunIn(sandbox(), directory, ['test']);

      expect(ran.stderr).toMatch(/\b1 pass\b/);
      expect(ran.status).toBe(0);
    }, TIMEOUT);

    it('1.5.0 missing dependency position', () => {
      const directory = preloaded('missing', {
        'main.ts': `${NEO}class Ghost {}
class Service { constructor(public ghost: Ghost) {} }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Service }] });
console.log('started');
`,
      });

      const ran = bunIn(sandbox(), directory, ['run', 'main.ts']);

      expect(ran.stderr).toMatch(/main\.ts:4:\d+ error NEO_MISSING_PROVIDER/);
      expect(ran.status).not.toBe(0);
      expect(ran.stdout).toBe('');
    }, TIMEOUT);

    it('1.5.0 error line kept', () => {
      const source = `${NEO}class Logger { log() { return 'kept'; } }
export const container = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: Logger },
  ],
});
console.log(container.resolve(Logger).log());
throw new Error('after');
`;
      const directory = preloaded('line', { 'main.ts': source });

      const ran = bunIn(sandbox(), directory, ['run', 'main.ts']);

      expect(ran.stdout).toBe('kept\n');
      expect(/^\s+at (?:.*[\\/(])?main\.ts:(\d+):\d+/m.exec(ran.stderr)?.[1], ran.stderr).toBe(
        String(source.split('\n').indexOf("throw new Error('after');") + 1),
      );
    }, TIMEOUT);

    it('1.5.0 parent from another tsconfig', () => {
      project(sandbox(), 'shared', {
        'logger.ts': 'export interface ILogger { log(): string }\n',
        'parent.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { ILogger } from './logger';
class ConsoleLogger implements ILogger { log() { return 'from the parent'; } }
export const parent = defineBuilderConfig({ injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });
export const parentId = useInterface<ILogger>();
`,
      });
      const directory = preloaded('child', {
        'main.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { ILogger } from '../shared/logger';
import { parent, parentId } from '../shared/parent';
class Service { constructor(public logger: ILogger) {} }
export const container = defineBuilderConfig({ useContainer: parent, injections: [{ token: Service }] });
console.log(parentId === useInterface<ILogger>(), container.resolve(Service).logger.log());
`,
      });

      expect(bunIn(sandbox(), directory, ['run', 'main.ts'])).toEqual({ status: 0, stdout: 'true from the parent\n', stderr: '' });
    }, TIMEOUT);

    it('1.5.0 files without container unchanged', () => {
      const directory = project(sandbox(), 'plain', {
        'common.ts': "module.exports = { said: 'common' };\n",
        'commonjs.ts': "console.log(JSON.stringify(require('./common.ts')));\n",
        'as-text.ts': 'export const text: number = 1;\n',
        'as-file.ts': 'export const file: number = 2;\n',
        'imports.ts': `import text from './as-text.ts' with { type: 'text' };
import file from './as-file.ts' with { type: 'file' };
console.log(JSON.stringify([text, file.slice(-10)]));
`,
        'decorators.ts': `const seen: string[] = [];
Reflect.set(Reflect, 'metadata', (key: string, value: unknown) => () => { seen.push(key + '=' + (Array.isArray(value) ? value.map((one) => one.name).join() : '')); });
const Injectable = (_target: unknown): void => {};
class Dependency {}
@Injectable
class Service { constructor(public dependency: Dependency) {} }
console.log(Service.name, seen.join(' '));
`,
        'jsx.tsx': `const h = (tag: string, _props: unknown, ...children: string[]): string => tag + ':' + children.join('');
console.log(<p>hi</p>);
`,
        'lib/said.ts': "export const said = 'paths';\n",
        'paths.ts': "import { said } from '@lib/said';\nconsole.log(said);\n",
        'meta.ts': 'console.log(import.meta.file, import.meta.main, import.meta.url.endsWith(import.meta.file), import.meta.dir.length > 0);\n',
        'module.mts': "const said: string = 'mts';\nconsole.log(said, import.meta.file);\n",
        'script.cts': "const said: string = 'cts';\nmodule.exports = { said };\nconsole.log(said, __filename.slice(-10));\n",
        'syntax.ts': 'const = 1;\n',
        'thrown.ts': "function fail(): never {\n  throw new Error('thrown here');\n}\nfail();\n",
      }, { emitDecoratorMetadata: true, jsx: 'react', jsxFactory: 'h', paths: { '@lib/*': ['./lib/*'] } });
      const passing = ['commonjs.ts', 'imports.ts', 'decorators.ts', 'jsx.tsx', 'paths.ts', 'meta.ts', 'module.mts', 'script.cts'];
      const failing = ['syntax.ts', 'thrown.ts'];

      const ran = [...passing, ...failing].map((file) => ({ file, ...withAndWithout(directory, file) }));

      expect(ran.map((one) => ({ file: one.file, ...one.with }))).toEqual(ran.map((one) => ({ file: one.file, ...one.without })));
      expect(ran.map((one) => [one.file, one.without.status === 0]), 'the reference itself runs').toEqual(
        [...passing.map((file) => [file, true]), ...failing.map((file) => [file, false])],
      );
    }, TIMEOUT);

    it('1.5.0 mts container refused', () => {
      const directory = preloaded('mts', { 'main.mts': app('never') });

      const ran = bunIn(sandbox(), directory, ['run', 'main.mts']);

      expect(ran.stderr).toMatch(/\[NeoSyringe\] \.mts is not supported: \S*main\.mts\. Supported extensions: \.ts, \.tsx\./);
      expect(ran.status).not.toBe(0);
      expect(ran.stdout).toBe('');
    }, TIMEOUT);
  });
} else {
  describe('the Bun preload on an older Bun', () => {
    it('1.2.22 refuses the preload, without it says called at runtime', () => {
      const directory = project(sandbox(), 'refused', { 'main.ts': app('never') });

      const ran = withAndWithout(directory, 'main.ts');

      for (const part of [`Bun ${version}`, '1.5.0', 'Bun.build works from 1.2.22']) expect(ran.with.stderr).toContain(part);
      expect(ran.with.status).not.toBe(0);
      expect(ran.without.stderr).toContain(CALLED_AT_RUNTIME);
      expect(ran.without.status).not.toBe(0);
    }, TIMEOUT);
  });
}
