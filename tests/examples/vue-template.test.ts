import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { placeArchives } from '../ci/helpers/archives';
import { planExample } from '../ci/helpers/framework-examples';

// The official Vue template (create-vite, vue-ts) with NeoSyringe (#468), installed in a scratch folder from the packed
// archives of the checkout (the packages must be built: `pnpm build`). Runs as `pnpm test:examples`.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINUTES = 10 * 60 * 1000;
const VUE = '3.5.48';
const VITE = '8.4.6';
const TS6 = '6.0.3';
/** The dev server does not run on TypeScript 7.1 before #464: its projects are only built. */
const TS7 = '7.1.2';
const GREETING = 'hello from the container';
const HTML = `<h1>${GREETING}</h1>`;

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-vue-template-')));
const installs = new Map<string, string>();
let packed: Record<string, string> | undefined;

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function run(command: string, args: string[], cwd: string) {
  const ran = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
  return { status: ran.status, output: `${ran.error?.message ?? ''}\n${ran.stdout}\n${ran.stderr}`.slice(-4000) };
}

function write(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

function manifestOf(folder: string): { name: string; version: string; private?: boolean } | undefined {
  const file = path.join(root, 'packages', folder, 'package.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { name: string; version: string; private?: boolean }) : undefined;
}

/** One archive per published package of the checkout, packed once for the whole file. */
function archives(): Record<string, string> {
  if (packed !== undefined) return packed;
  const dir = path.join(scratch, 'archives');
  mkdirSync(dir, { recursive: true });
  const folders = readdirSync(path.join(root, 'packages')).filter((folder) => manifestOf(folder)?.private === undefined && manifestOf(folder) !== undefined);
  placeArchives(dir, process.env.NEOSYRINGE_CANDIDATE, root, folders);
  packed = Object.fromEntries(folders.map((folder) => {
    const { name, version } = manifestOf(folder)!;
    return [name, path.join(dir, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`)];
  }));
  return packed;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** The files of the template that do not change from one test to the other. */
const TEMPLATE: Record<string, string> = {
  'index.html': '<!doctype html>\n<html lang="en">\n  <body>\n    <div id="app"></div>\n    <script type="module" src="/src/main.ts"></script>\n  </body>\n</html>\n',
  'tsconfig.json': json({ files: [], references: [{ path: './tsconfig.app.json' }, { path: './tsconfig.node.json' }] }),
  'tsconfig.app.json': json({
    extends: '@vue/tsconfig/tsconfig.dom.json',
    compilerOptions: { types: ['vite/client'], noUnusedLocals: true, noUnusedParameters: true, erasableSyntaxOnly: true, noFallthroughCasesInSwitch: true },
    include: ['src/**/*.ts', 'src/**/*.tsx', 'src/**/*.vue'],
  }),
  'tsconfig.node.json': json({
    compilerOptions: { target: 'ES2023', lib: ['ES2023'], module: 'ESNext', types: [], skipLibCheck: true, moduleResolution: 'bundler', noEmit: true },
    include: ['vite.config.ts'],
  }),
  // The root tsconfig only references: the plugin is given the one that lists `src/`.
  'vite.config.ts': [
    "import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';",
    "import vue from '@vitejs/plugin-vue';",
    "import { defineConfig } from 'vite';",
    '',
    "export default defineConfig({ plugins: [neoSyringePlugin.vite({ project: 'tsconfig.app.json' }), vue()] });",
    '',
  ].join('\n'),
  'src/main.ts': "import { createApp } from 'vue';\nimport App from './App.vue';\n\ncreateApp(App).mount('#app');\n",
  'src/ssr.ts': [
    "import { createSSRApp } from 'vue';",
    "import { renderToString } from 'vue/server-renderer';",
    "import App from './App.vue';",
    '',
    'export function render(): Promise<string> {',
    '  return renderToString(createSSRApp(App));',
    '}',
    '',
  ].join('\n'),
  'src/a.ts': 'export interface IGreeter { greet(): string }\n',
  'src/b.ts': 'export interface IGreeter { greet(): string }\n',
  'src/missing.ts': 'export class Missing {}\n',
  'src/di/container.ts': [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    "import type { IGreeter } from '../types';",
    '',
    'class Greeter implements IGreeter {',
    '  greet(): string {',
    `    return '${GREETING}';`,
    '  }',
    '}',
    '',
    'export const container = defineBuilderConfig({',
    '  injections: [{ token: useInterface<IGreeter>(), provider: Greeter }],',
    '});',
    '',
  ].join('\n'),
  /** The dev server: what it serves, what it renders, and, for `edits`, what it serves after each edit of a file. */
  'dev.mjs': [
    "import { writeFileSync } from 'node:fs';",
    "import { createServer } from 'vite';",
    "import { createSSRApp } from 'vue';",
    "import { renderToString } from 'vue/server-renderer';",
    '',
    'const mode = process.argv[2];',
    "const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });",
    "const served = async (url) => (await server.transformRequest(url)).code;",
    '/** The module that holds the script, in one environment: `App.vue`, or for `tsx` the script module it imports. */',
    'async function scriptOf(environment) {',
    "  const code = async (url) => (await server.environments[environment].transformRequest(url)).code;",
    "  const main = await code('/src/App.vue');",
    // The browser code imports with `from "…"`, the SSR code with a call. After an update the url starts with a timestamp.
    '  const url = /"(\\/src\\/App\\.vue\\?[^"]*type=script[^"]*)"/.exec(main)?.[1];',
    '  return { code: url === undefined ? main : await code(url), url };',
    '}',
    'async function snapshot() {',
    "  const [client, ssr] = [await scriptOf('client'), await scriptOf('ssr')];",
    "  return { app: client.code, script: client.url, ssr: ssr.code, container: await served('/src/di/container.ts') };",
    '}',
    '/** Writes the file, then asks until the watcher made the server answer something else, for 20 s at most. */',
    'async function edit(file, text, done) {',
    '  writeFileSync(file, text);',
    '  const end = Date.now() + 20_000;',
    '  let now = await snapshot();',
    '  while (!done(now) && Date.now() < end) {',
    '    await new Promise((resolve) => setTimeout(resolve, 100));',
    '    now = await snapshot();',
    '  }',
    '  return now;',
    '}',
    'try {',
    '  const result = { first: await snapshot() };',
    '  // The script of a `tsx` component is a module of its own: the server is asked for it too.',
    "  if (mode === 'script') result.script = await served('/src/App.vue?vue&type=script&setup=true&lang.tsx').catch(String);",
    "  if (mode === 'render') {",
    '    // A render that throws is a result: the test says what was served first.',
    "    result.html = await server.ssrLoadModule('/src/App.vue').then((mod) => renderToString(createSSRApp(mod.default))).catch(String);",
    '  }',
    "  if (mode === 'edits') {",
    "    const { readFileSync } = await import('node:fs');",
    "    const source = readFileSync('src/App.vue', 'utf8');",
    "    result.one = await edit('src/App.vue', source.replace('title one', 'title two'), ({ app }) => app.includes('title two'));",
    "    result.two = await edit('src/App.vue', source.replace('title one', 'title three'), ({ app }) => app.includes('title three'));",
    "    const id = (code) => /IGreeter_[0-9a-f]+/.exec(code)?.[0];",
    '    const before = id(result.two.container);',
    "    result.moved = await edit('src/types.ts', \"export type { IGreeter } from './b';\\n\", ({ app, ssr, container }) => id(container) !== before && id(app) === id(container) && id(ssr) === id(container));",
    '  }',
    "  writeFileSync('dev.json', JSON.stringify(result));",
    '} finally {',
    '  await server.close();',
    '}',
    '',
  ].join('\n'),
};

const SCRIPT_SETUP = `<script setup lang="ts">
import { useInterface } from '@djodjonx/neosyringe'
import { container } from './di/container'
import type { IGreeter } from './types'

const title = 'title one'
const message = container.resolve(useInterface<IGreeter>()).greet()
</script>

<template>
  <h1 :data-title="title">{{ message }}</h1>
</template>
`;

const PLAIN_SCRIPT = `<script lang="ts">
import { useInterface } from '@djodjonx/neosyringe'
import { defineComponent } from 'vue'
import { container } from './di/container'
import type { IGreeter } from './types'

export default defineComponent({
  setup() {
    return { message: container.resolve(useInterface<IGreeter>()).greet() }
  },
})
</script>

<template>
  <h1>{{ message }}</h1>
</template>
`;

/** The project of one TypeScript version, installed once, with `App.vue` and the barrel `types.ts` of this test. */
function project(typescript: string, component: string): string {
  let dir = installs.get(typescript);
  if (dir === undefined) {
    dir = path.join(scratch, `typescript-${typescript}`);
    const manifest = {
      name: 'vue-template',
      private: true,
      type: 'module',
      dependencies: { '@djodjonx/neosyringe': '*', vue: VUE },
      devDependencies: { '@djodjonx/neosyringe-plugin': '*', '@vitejs/plugin-vue': '6.1.2', '@vue/tsconfig': '0.9.1', typescript, vite: VITE },
    };
    write(dir, { ...TEMPLATE, 'package.json': json(planExample(manifest, archives()).packageJson) });
    const installed = run('npm', ['install', '--no-audit', '--no-fund'], dir);
    expect(installed.status, `npm install with typescript ${typescript}\n${installed.output}`).toBe(0);
    installs.set(typescript, dir);
  }
  write(dir, { 'src/App.vue': component, 'src/types.ts': "export type { IGreeter } from './a';\n" });
  return dir;
}

interface Served {
  app: string;
  /** The url of the script module of the component, when it has one of its own. */
  script?: string;
  /** What the SSR environment serves for `app`. */
  ssr?: string;
  container: string;
}

interface DevResult {
  first: Served;
  script?: string;
  html?: string;
  one?: Served;
  two?: Served;
  moved?: Served;
}

function dev(dir: string, mode: 'render' | 'edits' | 'serve' | 'script'): DevResult {
  rmSync(path.join(dir, 'dev.json'), { force: true });
  const ran = run(process.execPath, ['dev.mjs', mode], dir);
  expect(ran.status, `node dev.mjs ${mode}\n${ran.output}`).toBe(0);
  return JSON.parse(readFileSync(path.join(dir, 'dev.json'), 'utf8')) as DevResult;
}

function greeterId(code: string): string {
  const found = /IGreeter_[0-9a-f]+/.exec(code)?.[0];
  expect(found, `no IGreeter id in\n${code}`).toBeDefined();
  return found!;
}

/** The served component holds the id the container file registers, and no call of the marker. */
function expectServed({ app, container }: Served, label?: string): string {
  const id = greeterId(container);
  expect(app, label).not.toContain('useInterface(');
  expect(app, label).toContain(id);
  return id;
}

function vite(dir: string, ...args: string[]) {
  return run(process.execPath, [path.join(dir, 'node_modules/vite/bin/vite.js'), ...args], dir);
}

/** The client build of the template, then an SSR build of `src/ssr.ts`, run by Node: the HTML it renders. */
function builtHtml(dir: string): string {
  for (const args of [['build'], ['build', '--ssr', 'src/ssr.ts', '--outDir', 'dist-ssr']]) {
    const built = vite(dir, ...args);
    expect(built.status, `vite ${args.join(' ')}\n${built.output}`).toBe(0);
  }
  const ran = run(process.execPath, ['--input-type=module', '-e', "import('./dist-ssr/ssr.js').then((m) => m.render()).then((html) => process.stdout.write(html))"], dir);
  expect(ran.status, ran.output).toBe(0);
  return ran.output;
}

/** Dev server and production build on TypeScript 6, production build on TypeScript 7.1. */
function renders(component: string, html: string): void {
  const dir = project(TS6, component);
  const result = dev(dir, 'render');
  expectServed(result.first);
  expect(result.html).toContain(html);
  expect(builtHtml(dir)).toContain(html);
  expect(builtHtml(project(TS7, component))).toContain(html);
}

describe('the official Vue template on the packed packages of the commit', () => {
  it('script setup renders', { timeout: MINUTES }, () => {
    renders(SCRIPT_SETUP, `<h1 data-title="title one">${GREETING}</h1>`);
  });

  it('plain script renders', { timeout: MINUTES }, () => {
    renders(PLAIN_SCRIPT, HTML);
  });

  it('an unregistered interface fails', { timeout: MINUTES }, () => {
    const component = SCRIPT_SETUP
      .replace("import type { IGreeter } from './types'", "interface IUnknown { nothing(): void }")
      .replace('container.resolve(useInterface<IGreeter>()).greet()', 'String(container.resolve(useInterface<IUnknown>()))');
    const dir = project(TS6, component);

    // The dev server replaces the call and checks nothing.
    const { app } = dev(dir, 'serve').first;
    expect(app).not.toContain('useInterface(');
    expect(app).toMatch(/IUnknown_[0-9a-f]+/);
    const built = vite(dir, 'build');
    expect(built.status, built.output).not.toBe(0);
    expect(built.output).toContain('NEO_MISSING_PROVIDER');
  });

  it('a tsx component is not checked by the dev server', { timeout: MINUTES }, () => {
    const component = SCRIPT_SETUP
      .replace('lang="ts"', 'lang="tsx"')
      .replace("import type { IGreeter } from './types'", "import { Missing } from './missing'\ninterface IUnknown { nothing(): void }")
      .replace('container.resolve(useInterface<IGreeter>()).greet()', 'String([container.resolve(Missing), container.resolve(useInterface<IUnknown>())])');
    const dir = project(TS6, component);

    const { script } = dev(dir, 'script');
    expect(script).not.toContain('NEO_MISSING_PROVIDER');
    expect(script).toMatch(/IUnknown_[0-9a-f]+/);
    const built = vite(dir, 'build');
    expect(built.status, built.output).not.toBe(0);
    expect(built.output).toContain('NEO_MISSING_PROVIDER');
  });

  it('edits are served', { timeout: MINUTES }, () => {
    // The Vue plugin serves a `tsx` script as a module of its own: that module follows the edits too.
    for (const lang of ['ts', 'tsx']) {
      const dir = project(TS6, SCRIPT_SETUP.replace('lang="ts"', `lang="${lang}"`));
      const { first, one, two, moved } = dev(dir, 'edits');

      const before = expectServed(first, lang);
      expect(first.script?.includes(`lang.${lang}`) ?? false, lang).toBe(lang === 'tsx');
      expect(one?.app, lang).toContain('title two');
      expect(expectServed(one!, lang), lang).toBe(before);
      expect(two?.app, lang).toContain('title three');
      expect(expectServed(two!, lang), lang).toBe(before);
      // `types.ts` now re-exports the interface of `b.ts`: `App.vue` did not change, the id it is served with did.
      expect(expectServed(moved!, lang), lang).not.toBe(before);
      // Vite tells the plugin about a changed file in the browser environment alone: SSR must follow too.
      expectServed({ ...moved!, app: moved!.ssr! }, `${lang}, ssr`);
    }
  });
});
