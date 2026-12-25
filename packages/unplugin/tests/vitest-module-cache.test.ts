import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';

// Vitest keeps the transformed modules on the disk between two runs: `fsModuleCache`, on by default in Vitest 5 and
// `experimental.fsModuleCache` in Vitest 4. Its key holds the text of the module, not the files a container is made of.
// Each run here is a process of its own, on the built plugin (packages/unplugin/dist), on Vitest 4 and on Vitest 5.

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The folder each Vitest is read from. Vitest 5 has a package of its own: one package holds one command `vitest`. */
const HOSTS = [
  { major: 4, root: packageRoot },
  { major: 5, root: path.join(packageRoot, 'tests/hosts/vitest5') },
];

function vitestCliOf(root: string): string {
  const hostRequire = createRequire(path.join(root, 'package.json'));
  return path.join(path.dirname(hostRequire.resolve('vitest/package.json')), 'vitest.mjs');
}
const pluginEntry = pathToFileURL(path.join(packageRoot, 'dist/index.mjs')).href;
const syringe = path.resolve(packageRoot, '../neosyringe').replace(/\\/g, '/');

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TYPES = [
  'export interface IdSource { next(): string }',
  'export interface AppConfig { url: string }',
  '',
].join('\n');

function greeter(parameters: string): string {
  return [
    "import type { AppConfig, IdSource } from './types';",
    `export class Greeter { constructor(${parameters}) {} hello(): string { return this.ids.next() + this.config.url; } }`,
    '',
  ].join('\n');
}

const CONFIG_THEN_IDS = greeter('private readonly config: AppConfig, private readonly ids: IdSource');
const IDS_THEN_CONFIG = greeter('private readonly ids: IdSource, private readonly config: AppConfig');

const CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { Greeter } from './greeter';",
  "import type { AppConfig, IdSource } from './types';",
  "export const container = defineBuilderConfig({ name: 'App', injections: [",
  "  { token: useInterface<IdSource>(), useFactory: true, dependencies: [], provider: () => ({ next: () => 'abc' }) },",
  "  { token: useInterface<AppConfig>(), useValue: { url: '/api' } },",
  '  { token: Greeter },',
  '] });',
  '',
].join('\n');

const TEST = [
  "import { container } from './container';",
  "import { Greeter } from './greeter';",
  "import { plain } from './plain';",
  "test('hello', () => { expect(container.resolve(Greeter).hello() + plain()).toBe('abc/apiplain'); });",
  '',
].join('\n');

/** `seen` names the modules a plugin after this one is asked to transform: a module of the cache is not in it. */
const CONFIG = [
  "import { appendFileSync } from 'node:fs';",
  `import { neoSyringePlugin } from ${JSON.stringify(pluginEntry)};`,
  "const seen = { name: 'seen', transform(code, id) { appendFileSync(new URL('seen.txt', import.meta.url), id + '\\n'); } };",
  'export default {',
  '  plugins: [neoSyringePlugin.vite(), seen],',
  `  resolve: { alias: { '@djodjonx/neosyringe': ${JSON.stringify(`${syringe}/src/index.ts`)} } },`,
  '  test: { globals: true, watch: false, fsModuleCache: true, experimental: { fsModuleCache: true } },',
  '};',
  '',
].join('\n');

function project(files: Record<string, string>): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'vitest-cache-')));
  dirs.push(dir);
  // Vitest puts the cache in the `node_modules` of the root.
  mkdirSync(path.join(dir, 'node_modules'));
  const tsconfig = {
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [],
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['*.ts'],
  };
  const all = { 'package.json': '{ "type": "module" }', 'vitest.config.mjs': CONFIG, 'tsconfig.json': JSON.stringify(tsconfig), ...files };
  for (const [name, text] of Object.entries(all)) writeFileSync(path.join(dir, name), text);
  return dir;
}

/** One `vitest run`: its exit code, its output and the names of the modules it transformed. */
function runVitest(vitestCli: string, dir: string): { status: number | null; output: string; transformed: string[] } {
  writeFileSync(path.join(dir, 'seen.txt'), '');
  const { VITEST: _vitest, VITEST_MODE: _mode, NODE_ENV: _env, FORCE_COLOR: _color, ...inherited } = process.env;
  const env = { ...inherited, NO_COLOR: '1' };
  const ran = spawnSync(process.execPath, [vitestCli, 'run', '--root', dir], { cwd: dir, encoding: 'utf8', env });
  const transformed = readFileSync(path.join(dir, 'seen.txt'), 'utf8').split('\n').filter(Boolean).map((id) => path.basename(id));
  return { status: ran.status, output: ran.stdout + ran.stderr, transformed };
}

const FILES = {
  'types.ts': TYPES,
  'container.ts': CONTAINER,
  'plain.ts': "export const plain = (): string => 'plain';\n",
  'app.test.ts': TEST,
};

/** The container reaches `defineBuilderConfig` by another name: no text of its file names a marker. */
const RENAMED = {
  ...FILES,
  'di.ts': "export { defineBuilderConfig as make } from '@djodjonx/neosyringe';\n",
  'container.ts': [
    "import { make } from './di';",
    "import { Greeter } from './greeter';",
    "import { AppConfig, IdSource } from './types';",
    'export const container = make({ injections: [{ token: IdSource }, { token: AppConfig }, { token: Greeter }] });',
    '',
  ].join('\n'),
  'types.ts': "export class IdSource { next(): string { return 'abc'; } }\nexport class AppConfig { url = '/api'; }\n",
};

for (const { major, root } of HOSTS) {
  describe(`the module cache Vitest ${major} keeps on the disk`, () => {
    const vitestCli = vitestCliOf(root);

    for (const [name, files] of Object.entries({ 'by its name': FILES, 'by the name a barrel gives it': RENAMED })) {
      it(`on Vitest ${major}, a second run after a constructor changed builds the container again, the marker called ${name}`, () => {
        const dir = project({ ...files, 'greeter.ts': CONFIG_THEN_IDS });
        const first = runVitest(vitestCli, dir);
        expect(first.status, first.output).toBe(0);
        expect(first.output).toMatch(new RegExp(`\\bRUN\\s+v${major}\\.`));
        writeFileSync(path.join(dir, 'greeter.ts'), IDS_THEN_CONFIG);
        const second = runVitest(vitestCli, dir);
        expect(second.output).not.toContain('is not a function');
        expect(second.status, second.output).toBe(0);
      }, 120_000);
    }

    it('a second run with no change transforms the container alone', () => {
      const dir = project({ ...FILES, 'greeter.ts': CONFIG_THEN_IDS });
      const first = runVitest(vitestCli, dir);
      expect(first.transformed).toEqual(expect.arrayContaining(['app.test.ts', 'container.ts', 'greeter.ts', 'plain.ts']));
      const second = runVitest(vitestCli, dir);
      expect(second.status, second.output).toBe(0);
      expect(second.transformed).toEqual(['container.ts']);
    }, 120_000);

    it('a second run after a registration was removed fails and names the service', () => {
      const dir = project({ ...FILES, 'greeter.ts': CONFIG_THEN_IDS });
      expect(runVitest(vitestCli, dir).status).toBe(0);
      writeFileSync(path.join(dir, 'container.ts'), CONTAINER.replace('  { token: Greeter },\n', ''));
      const second = runVitest(vitestCli, dir);
      expect(second.status).toBe(1);
      expect(second.output).toMatch(/\bGreeter\b.*\bApp\b|\bApp\b.*\bGreeter\b/);
    }, 120_000);

    it('a second run after a partial lost a registration fails', () => {
      const partial = [
        "import { definePartialConfig } from '@djodjonx/neosyringe';",
        "import { Greeter } from './greeter';",
        "export const services = definePartialConfig({ injections: [{ token: Greeter }] });",
        '',
      ].join('\n');
      const extending = CONTAINER
        .replace("import { Greeter } from './greeter';", "import { Greeter } from './greeter';\nimport { services } from './partial';")
        .replace("{ name: 'App', injections: [", "{ name: 'App', extends: [services], injections: [")
        .replace('  { token: Greeter },\n', '');
      const dir = project({ ...FILES, 'container.ts': extending, 'partial.ts': partial, 'greeter.ts': CONFIG_THEN_IDS });
      const first = runVitest(vitestCli, dir);
      expect(first.status, first.output).toBe(0);
      writeFileSync(path.join(dir, 'partial.ts'), partial.replace('{ token: Greeter }', ''));
      const second = runVitest(vitestCli, dir);
      expect(second.status, second.output).toBe(1);
      expect(second.output).toContain('Greeter');
    }, 120_000);
  });
}

/** The generator the plugin gives to Vitest 5, whose context has both names: the second one prints a deprecation. */
function generatorOf(dir: string): (module: { id: string; sourceCode: string }) => unknown {
  const plugin = neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json') });
  const given: ((module: { id: string; sourceCode: string }) => unknown)[] = [];
  const context = {
    defineCacheKeyGenerator: (generator: (typeof given)[number]) => given.push(generator),
    experimental_defineCacheKeyGenerator: () => { throw new Error('the deprecated name'); },
  };
  if (Array.isArray(plugin) || !('configureVitest' in plugin) || typeof plugin.configureVitest !== 'function') throw new Error('no hook');
  plugin.configureVitest(context);
  const [generator] = given;
  if (generator === undefined) throw new Error('no generator');
  return generator;
}

describe('the cache key of Vitest 5', () => {
  const COMPONENT = "<template><p /></template>\n<script setup lang=\"ts\">\nimport { useInterface } from '@djodjonx/neosyringe';\n</script>\n";
  const cases: [string, string, false | undefined][] = [
    ['a container', CONTAINER, false],
    ['a call of a renamed marker', "import { make } from './di';\nmake({});\n", false],
    ['a renamed marker behind a second barrel', "import /* the factory */ { again } from // here\n  './barrel';\nagain({});\n", false],
    ['a renamed marker in a namespace', "import * as di from './barrel';\ndi.again({});\n", false],
    ['a default export of an import', "import build from './fallback';\nbuild({});\n", false],
    ['a module that imports a plain one', "import { plain } from './plain';\nplain();\n", undefined],
    ['a module with no import', 'export const one = 1;\n', undefined],
  ];
  for (const [name, sourceCode, expected] of cases) {
    it(`${name}: ${expected === false ? 'not kept' : 'kept'}`, () => {
      const dir = project({
        ...RENAMED,
        'barrel.ts': "export { make as again } from './di';\n",
        'fallback.ts': "import { again } from './barrel';\nexport default again;\n",
      });
      expect(generatorOf(dir)({ id: path.join(dir, 'asked.ts'), sourceCode })).toBe(expected);
    });
  }

  it('a component whose script names a marker is not kept, its style is', () => {
    const generator = generatorOf(project(RENAMED));
    expect(generator({ id: '/app/A.vue', sourceCode: COMPONENT })).toBe(false);
    expect(generator({ id: '/app/A.vue?vue&type=script&setup=true&lang.ts', sourceCode: COMPONENT })).toBe(false);
    expect(generator({ id: '/app/A.vue?vue&type=style&index=0&lang.css', sourceCode: COMPONENT })).toBeUndefined();
  });

  it('a tsconfig that does not read keeps nothing, and leaves the error to the transform', () => {
    const dir = project(RENAMED);
    writeFileSync(path.join(dir, 'tsconfig.json'), '{ "compilerOptions": { "target": "nope" } }');
    expect(generatorOf(dir)({ id: path.join(dir, 'asked.ts'), sourceCode: "import { plain } from './plain';\nplain();\n" })).toBe(false);
  });
});
