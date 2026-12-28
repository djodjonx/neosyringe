import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createLogger, createServer, type Logger, type Plugin, type ViteDevServer } from 'vite';

vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));

import * as ts from 'typescript';
import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import { neoSyringePlugin } from '../src/index';
import { sessionStateKey } from '../src/session';
import { devFolders } from './helpers/dev-folder';
import { watchedEdit } from './helpers/watched-edit';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const dirs: string[] = [];
const sharedDirs: string[] = [];
const folders = devFolders();

afterEach(() => {
  folders.cleanup();
  TSContext.reset();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

afterAll(() => {
  for (const dir of sharedDirs) rmSync(dir, { recursive: true, force: true });
});

type PluginHooks = {
  transform: (code: string, id: string) => unknown;
  buildEnd: () => void;
};

function hooks(validation?: 'strict' | 'compatible'): PluginHooks {
  const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json', validation });
  if (Array.isArray(plugin) || typeof plugin.transform !== 'function' || typeof plugin.buildEnd !== 'function') {
    throw new Error('hooks transform et buildEnd attendus');
  }
  // Checked above. The types of the hooks change from one Vite to the next, and the tests pass two arguments.
  const checked: unknown = plugin;
  return checked as PluginHooks;
}

function writeProject(files: Record<string, string>, track = true): string {
  const dir = mkdtempSync(path.join(tmpdir(), 't06-'));
  if (track) dirs.push(dir);
  else sharedDirs.push(dir);
  const config = {
    compilerOptions: {
      target: 'ES2020',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      // The fixtures use no DOM and no Node type. A program that loads only the ES library
      // is parsed faster; every plugin instance of a test builds its own program.
      lib: ['ES2020'],
      types: [],
      baseUrl: REPO,
      paths: { '@djodjonx/neosyringe': ['packages/neosyringe/src/index.ts'] },
    },
  };
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify(config));
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

function thrownMessage(buildEnd: () => void): string {
  try {
    buildEnd();
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const TOKENS = `
  export interface IFoo { id: number }
  export interface IBar { id: number }
  export interface IUnused { id: number }
`;

const CONTAINER_A = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  import { IFoo } from './tokens';
  class FooImpl implements IFoo { id = 1 }
  export const containerA = defineBuilderConfig({
    injections: [{ token: useInterface<IFoo>(), provider: FooImpl }],
  });
`;

const CONTAINER_B = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  import { IFoo, IBar } from './tokens';
  class BarImpl implements IBar { id = 2 }
  export const containerB = defineBuilderConfig({
    injections: [{ token: useInterface<IBar>(), provider: BarImpl }],
  });
  containerB.resolve(useInterface<IFoo>());
  containerB.resolve(useInterface<IBar>());
`;

const PARENT = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  import { IFoo } from './tokens';
  class FooImpl implements IFoo { id = 1 }
  export const parent = defineBuilderConfig({
    injections: [{ token: useInterface<IFoo>(), provider: FooImpl }],
  });
`;

const CHILD = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  import { parent } from './parent';
  import { IFoo } from './tokens';
  export const child = defineBuilderConfig({
    useContainer: parent,
    injections: [],
  });
  child.resolve(useInterface<IFoo>());
`;

const FAIL_A = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  import { IFoo } from './tokens';
  export const left = defineBuilderConfig({ injections: [] });
  left.resolve(useInterface<IFoo>());
`;

const FAIL_B = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  import { IBar } from './tokens';
  export const right = defineBuilderConfig({ injections: [] });
  right.resolve(useInterface<IBar>());
`;

const ORDERED_FILES: Record<string, string> = {
  'fail-a.ts': FAIL_A,
  'fail-b.ts': FAIL_B,
  'parent.ts': PARENT,
  'child.ts': CHILD,
};

const F5_SOURCE = `
  import { defineBuilderConfig, useInterface, type Container } from '@djodjonx/neosyringe';
  import { IFoo } from './tokens';
  export const containerB = defineBuilderConfig({ injections: [] });
  function getContainer(): Container { return containerB; }
  getContainer().resolve(useInterface<IFoo>());
`;

function programOf(dir: string, names: string[]): ts.Program {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    baseUrl: REPO,
    paths: { '@djodjonx/neosyringe': ['packages/neosyringe/src/index.ts'] },
  };
  return ts.createProgram(names.map((name) => path.join(dir, name)), options);
}

describe('T06 plugin usages', () => {
  let orderedDir = '';
  let orderedPlugin: PluginHooks | undefined;
  let f5Dir = '';
  let strictF5: PluginHooks | undefined;
  let compatibleF5: PluginHooks | undefined;

  beforeAll(() => {
    orderedDir = writeProject({ 'tokens.ts': TOKENS, ...ORDERED_FILES }, false);
    f5Dir = writeProject({ 'tokens.ts': TOKENS, 'f5.ts': F5_SOURCE }, false);
    orderedPlugin = hooks();
    strictF5 = hooks('strict');
    compatibleF5 = hooks('compatible');
  });

  function runOrder(names: string[]): string {
    const plugin = orderedPlugin;
    if (!plugin) throw new Error('ordered plugin missing');
    const previous = process.cwd();
    process.chdir(orderedDir);
    try {
      for (const name of names) plugin.transform(ORDERED_FILES[name]!, path.join(orderedDir, name));
      return thrownMessage(plugin.buildEnd);
    } finally {
      process.chdir(previous);
    }
  }

  it('T06-A01 token in A resolved in independent B', () => {
    const dir = writeProject({ 'tokens.ts': TOKENS, 'a.ts': CONTAINER_A, 'b.ts': CONTAINER_B });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const { transform, buildEnd } = hooks();
      transform(CONTAINER_A, path.join(dir, 'a.ts'));
      transform(CONTAINER_B, path.join(dir, 'b.ts'));
      expect(thrownMessage(buildEnd)).toContain("NEO_MISSING_PROVIDER: 'IFoo' is not in container");
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-A04 exported token without resolve', () => {
    const source = `
      import { useInterface } from '@djodjonx/neosyringe';
      import { IUnused } from './tokens';
      export const T = useInterface<IUnused>();
    `;
    const dir = writeProject({ 'tokens.ts': TOKENS, 'token.ts': source });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const { transform, buildEnd } = hooks();
      transform(source, path.join(dir, 'token.ts'));
      expect(thrownMessage(buildEnd)).toBe('');
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-A05 alias and unknown target', () => {
    const source = `
      import { defineBuilderConfig, useInterface, type Container } from '@djodjonx/neosyringe';
      import { IFoo, IBar } from './tokens';
      class BarImpl implements IBar { id = 2 }
      export const containerB = defineBuilderConfig({
        injections: [{ token: useInterface<IBar>(), provider: BarImpl }],
      });
      const c = containerB;
      c.resolve(useInterface<IFoo>());
      function getContainer(): Container { return containerB; }
      getContainer().resolve(useInterface<IFoo>());
      const unrelated = { resolve(token: unknown): unknown { return token; } };
      unrelated.resolve(useInterface<IFoo>());
    `;
    const dir = writeProject({ 'tokens.ts': TOKENS, 'a05.ts': source });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const strict = hooks('strict');
      strict.transform(source, path.join(dir, 'a05.ts'));
      const strictMessage = thrownMessage(strict.buildEnd);
      expect(strictMessage).toContain('NEO_MISSING_PROVIDER:');
      expect(strictMessage).toContain('NEO_UNKNOWN_CONTAINER:');

      const compatible = hooks('compatible');
      compatible.transform(source, path.join(dir, 'a05.ts'));
      const compatibleMessage = thrownMessage(compatible.buildEnd);
      expect(compatibleMessage).toContain('NEO_MISSING_PROVIDER:');
      expect(compatibleMessage).not.toContain('NEO_UNKNOWN_CONTAINER:');
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-TQ6 plugin verdict on typeof receiver', () => {
    const defs = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      export class A {}
      export class B {}
      export const container = defineBuilderConfig({ injections: [{ token: A }] });
    `;
    const ok = `
      import { container, A } from './defs';
      export const registered = (c: typeof container) => c.resolve(A);
    `;
    const bad = `
      import { container as main, B } from './defs';
      export const missing = (c: typeof main) => c.resolve(B);
    `;
    const dir = writeProject({ 'defs.ts': defs, 'ok.ts': ok, 'bad.ts': bad });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const good = hooks();
      good.transform(defs, path.join(dir, 'defs.ts'));
      good.transform(ok, path.join(dir, 'ok.ts'));
      expect(thrownMessage(good.buildEnd)).toBe('');

      const refused = hooks();
      refused.transform(defs, path.join(dir, 'defs.ts'));
      refused.transform(bad, path.join(dir, 'bad.ts'));
      const message = thrownMessage(refused.buildEnd);
      expect(message).toMatch(/NEO_MISSING_PROVIDER: 'B' is not in container 'container'/);
      expect(message).toMatch(/bad\.ts:3:\d+/);
      expect(message).not.toContain('NEO_UNKNOWN_CONTAINER');
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-P7 transform order (failing files)', () => {
    const forward = runOrder(['fail-a.ts', 'fail-b.ts']);
    const reverse = runOrder(['fail-b.ts', 'fail-a.ts']);
    expect(forward).toContain("NEO_MISSING_PROVIDER: 'IFoo' is not in container");
    expect(forward).toContain("NEO_MISSING_PROVIDER: 'IBar' is not in container");
    expect(forward).toBe(reverse);
  });

  it('T06-P7 transform order (valid parent and child)', () => {
    const forward = runOrder(['parent.ts', 'child.ts']);
    const reverse = runOrder(['child.ts', 'parent.ts']);
    expect(forward).toBe('');
    expect(reverse).toBe('');
  });

  it('T06-P8 analyzer and build diagnostics match', () => {
    const dir = writeProject({ 'tokens.ts': TOKENS, 'a.ts': CONTAINER_A, 'b.ts': CONTAINER_B });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const { transform, buildEnd } = hooks();
      transform(CONTAINER_A, path.join(dir, 'a.ts'));
      transform(CONTAINER_B, path.join(dir, 'b.ts'));
      const message = thrownMessage(buildEnd);
      const analyzer = new Analyzer(programOf(dir, ['a.ts', 'b.ts', 'tokens.ts']), { root: process.cwd(), validation: 'strict' });
      const errors = analyzer.extractForFile(path.join(dir, 'b.ts')).errors.filter(
        (error) => error.code === 'NEO_MISSING_PROVIDER' && error.message.startsWith('NEO_MISSING_PROVIDER: '),
      );
      expect(errors).toHaveLength(1);
      expect(errors[0]?.code).toBe('NEO_MISSING_PROVIDER');
      expect(message).toContain(errors[0]?.message);
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-A06 resolveAll on an absent token does not fail the build, on a single one it does', () => {
    const source = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      import { IFoo, IBar, IUnused } from './tokens';
      class FooImpl implements IFoo { id = 1 }
      class BarA implements IBar { id = 2 }
      class BarB implements IBar { id = 3 }
      export const box = defineBuilderConfig({
        injections: [
          { token: useInterface<IFoo>(), provider: FooImpl },
          { token: useInterface<IBar>(), provider: BarA, multi: true },
          { token: useInterface<IBar>(), provider: BarB, multi: true },
        ],
      });
      box.resolveAll(useInterface<IFoo>());
      box.resolveAll(useInterface<IUnused>());
      box.resolveAll(useInterface<IBar>());
      box.resolve(useInterface<IBar>());
    `;
    const dir = writeProject({ 'tokens.ts': TOKENS, 'a06.ts': source });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const { transform, buildEnd } = hooks();
      transform(source, path.join(dir, 'a06.ts'));
      const message = thrownMessage(buildEnd);
      expect(message).not.toContain("NEO_MISSING_PROVIDER: 'IFoo'");
      expect(message).not.toContain("NEO_MISSING_PROVIDER: 'IUnused'");
      expect(message).not.toContain("'IUnused' is registered without multi");
      expect(message).toContain("NEO_MULTI_REQUIRES_RESOLVE_ALL: 'IFoo' is registered without multi: true; the list is empty");
      expect(message).toContain('NEO_MULTI_REQUIRES_RESOLVE_ALL');
      expect(message).toContain("'IBar' is multi; use resolveAll");
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-F5 strict throws', () => {
    const plugin = strictF5;
    if (!plugin) throw new Error('strict plugin missing');
    const previous = process.cwd();
    process.chdir(f5Dir);
    try {
      plugin.transform(F5_SOURCE, path.join(f5Dir, 'f5.ts'));
      const strictMessage = thrownMessage(plugin.buildEnd);
      expect(strictMessage).toContain('NEO_UNKNOWN_CONTAINER');
      expect(strictMessage).toMatch(/:\d+:\d+/);
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-F5 compatible warns through console.warn', () => {
    const plugin = compatibleF5;
    if (!plugin) throw new Error('compatible plugin missing');
    const previous = process.cwd();
    process.chdir(f5Dir);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      plugin.transform(F5_SOURCE, path.join(f5Dir, 'f5.ts'));
      expect(thrownMessage(plugin.buildEnd)).toBe('');
      const warned = warn.mock.calls.map((call) => call.map(String).join(' ')).join('\n');
      expect(warned).toContain('NEO_UNKNOWN_CONTAINER');
      expect(warned).toMatch(/:\d+:\d+/);
    } finally {
      warn.mockRestore();
      process.chdir(previous);
    }
  });

  it('T06-F5 compatible warns through the plugin context this.warn', () => {
    const plugin = compatibleF5;
    if (!plugin) throw new Error('compatible plugin missing');
    const previous = process.cwd();
    process.chdir(f5Dir);
    try {
      const seen: string[] = [];
      plugin.transform(F5_SOURCE, path.join(f5Dir, 'f5.ts'));
      plugin.buildEnd.call({ warn: (message: string) => { seen.push(message); } });
      expect(seen.join('\n')).toContain('NEO_UNKNOWN_CONTAINER');
      expect(seen.join('\n')).toMatch(/:\d+:\d+/);
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-W13 declaration changed between plugin runs is re-read', () => {
    const firstApp = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      import { IFoo } from './types';
      export const box = defineBuilderConfig({ injections: [] });
      box.resolve(useInterface<IFoo>());
    `;
    const secondApp = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      import { IBar } from './types';
      export const box = defineBuilderConfig({ injections: [] });
      box.resolve(useInterface<IBar>());
    `;
    const dir = writeProject({
      'types.d.ts': 'export interface IFoo { id: number }\n',
      'app.ts': firstApp,
    });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const first = hooks();
      first.transform(firstApp, path.join(dir, 'app.ts'));
      expect(thrownMessage(first.buildEnd)).toContain("NEO_MISSING_PROVIDER: 'IFoo' is not in container");

      writeFileSync(path.join(dir, 'types.d.ts'), 'export interface IFoo { id: number }\nexport interface IBar { id: number }\n');
      writeFileSync(path.join(dir, 'app.ts'), secondApp);
      const second = hooks();
      second.transform(secondApp, path.join(dir, 'app.ts'));
      expect(thrownMessage(second.buildEnd)).toContain("NEO_MISSING_PROVIDER: 'IBar' is not in container");
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-F8 explicit generic resolve without a NeoSyringe import', () => {
    const anchor = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      export const containerB = defineBuilderConfig({ injections: [] });
    `;
    const caller = `
      import type { Container } from '@djodjonx/neosyringe';
      class Foo {}
      declare function get(): Container;
      get().resolve<Foo>(Foo);
    `;
    const dir = writeProject({ 'anchor.ts': anchor, 'caller.ts': caller });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const { transform, buildEnd } = hooks();
      transform(anchor, path.join(dir, 'anchor.ts'));
      transform(caller, path.join(dir, 'caller.ts'));
      const message = thrownMessage(buildEnd);
      expect(message).toContain('NEO_UNKNOWN_CONTAINER');
      expect(message).toMatch(/caller\.ts:\d+:\d+/);
    } finally {
      process.chdir(previous);
    }
  });
});

const DEV_TYPES = [
  'export interface ILogger { log(m: string): string }',
  'export interface IMissing { x: number }',
  'export class ConsoleLogger implements ILogger { log(m: string) { return m; } }',
  '',
].join('\n');

const DEV_CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { ConsoleLogger, type ILogger } from './types';",
  "export const container = defineBuilderConfig({ name: 'A', injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });",
  '',
].join('\n');

const DEV_CONTAINER_BOTH = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { ConsoleLogger, type ILogger, type IMissing } from './types';",
  'class MissingImpl implements IMissing { x = 1 }',
  "export const container = defineBuilderConfig({ name: 'A', injections: [",
  '  { token: useInterface<ILogger>(), provider: ConsoleLogger },',
  '  { token: useInterface<IMissing>(), provider: MissingImpl },',
  '] });',
  '',
].join('\n');

const DEV_USE_MISSING = [
  "import { useInterface } from '@djodjonx/neosyringe';",
  "import { container } from './container';",
  "import type { IMissing } from './types';",
  'export const broken = () => container.resolve(useInterface<IMissing>());',
  '',
].join('\n');

const DEV_USE_LOGGER = [
  "import { useInterface } from '@djodjonx/neosyringe';",
  "import { container } from './container';",
  "import type { ILogger } from './types';",
  'export const ok = () => container.resolve(useInterface<ILogger>());',
  '',
].join('\n');

const DEV_CLOSED = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class PublicRoot { label = 1 }',
  'export class Hidden { label = 2 }',
  'export const container = defineBuilderConfig({',
  "  optimization: { mode: 'closed', roots: [PublicRoot] },",
  '  injections: [{ token: PublicRoot }, { token: Hidden }],',
  '});',
  '',
].join('\n');

const DEV_USE_ROOT = [
  "import { container, PublicRoot } from './container';",
  'export const ok = () => container.resolve(PublicRoot);',
  '',
].join('\n');

const DEV_USE_HIDDEN = [
  "import { container, Hidden } from './container';",
  'export const bad = () => container.resolve(Hidden);',
  '',
].join('\n');

const SYRINGE = path.join(REPO, 'packages/neosyringe').replace(/\\/g, '/');

function devProject(files: Record<string, string>): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 't06-dev-')));
  dirs.push(dir);
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2020',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      lib: ['ES2020'],
      types: [],
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [SYRINGE] },
    },
    include: ['**/*.ts'],
  }));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return dir;
}

function captureLogger(seen: string[]): Logger {
  const logger = createLogger('silent');
  logger.warn = (msg: string) => {
    seen.push(String(msg));
  };
  logger.error = (msg: string) => {
    seen.push(String(msg));
  };
  return logger;
}

async function openDev(
  dir: string,
  validation: 'strict' | 'compatible' | undefined,
  watch: boolean,
  extra?: Plugin,
  seen?: string[],
): Promise<ViteDevServer> {
  return createServer({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    customLogger: seen ? captureLogger(seen) : undefined,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: watch ? {} : null },
    optimizeDeps: { noDiscovery: true },
    plugins: [
      neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json'), validation }),
      ...(extra ? [extra] : []),
    ],
  });
}

describe('T06 vite dev resolve check', () => {
  it('T06-D1 dev server refuses an unregistered interface token', async () => {
    const dir = devProject({ 'types.ts': DEV_TYPES, 'container.ts': DEV_CONTAINER, 'use.ts': DEV_USE_MISSING });
    const folder = folders.open(dir);
    folder.enter();
    const server = await openDev(dir, undefined, false);
    try {
      let failure: unknown;
      try {
        await server.environments.client.transformRequest('/use.ts');
      } catch (error) {
        failure = error;
      }
      const refused = failure as Error & { analysisErrors?: { code?: string }[] };
      expect(refused.message).toMatch(/use\.ts:4:\d+ error NEO_MISSING_PROVIDER[\s\S]*IMissing/);
      expect(refused.analysisErrors?.map((entry) => entry.code)).toEqual(['NEO_MISSING_PROVIDER']);
    } finally {
      folder.leave();
      await server.close();
    }
  }, 20_000);

  it('T06-D2 dev server serves a registered token', async () => {
    const dir = devProject({ 'types.ts': DEV_TYPES, 'container.ts': DEV_CONTAINER, 'ok.ts': DEV_USE_LOGGER });
    const folder = folders.open(dir);
    folder.enter();
    const server = await openDev(dir, undefined, false);
    try {
      const served = await server.environments.client.transformRequest('/ok.ts');
      expect(served?.code).toContain('resolve("ILogger_');
    } finally {
      folder.leave();
      await server.close();
    }
  }, 20_000);

  it('T06-D3 dev server serves the module once the registration is added', async () => {
    const dir = devProject({ 'types.ts': DEV_TYPES, 'container.ts': DEV_CONTAINER, 'use.ts': DEV_USE_MISSING });
    const folder = folders.open(dir);
    folder.enter();
    const container = path.join(dir, 'container.ts');
    let armed = false;
    let resolveWatch: () => void = () => {};
    const watched = new Promise<void>((resolve) => {
      resolveWatch = resolve;
    });
    const watcher: Plugin = {
      name: 't06-d3-watch',
      watchChange(id) {
        if (armed && path.resolve(id) === container) resolveWatch();
      },
    };
    const server = await openDev(dir, undefined, true, watcher);
    try {
      await expect(server.environments.client.transformRequest('/use.ts')).rejects.toThrow(/NEO_MISSING_PROVIDER/);
      await watchedEdit({
        watcher: server.watcher,
        file: container,
        content: DEV_CONTAINER_BOTH,
        arm: () => {
          armed = true;
        },
        done: watched,
        boundMs: 8000,
        everyMs: 100,
      });
      const served = await server.environments.client.transformRequest('/use.ts');
      expect(served?.code).toContain('resolve("IMissing_');
    } finally {
      folder.leave();
      await server.close();
    }
  }, 20_000);

  it('T06-D4 compatible dev server warns on an unknown receiver and serves', async () => {
    const dir = devProject({ 'tokens.ts': TOKENS, 'f5.ts': F5_SOURCE });
    const folder = folders.open(dir);
    folder.enter();
    const seen: string[] = [];
    const compatible = await openDev(dir, 'compatible', false, undefined, seen);
    try {
      const served = await compatible.environments.client.transformRequest('/f5.ts');
      expect(served?.code).toContain('resolve(');
      const unknown = seen.filter((message) => message.includes('NEO_UNKNOWN_CONTAINER'));
      expect(unknown).toHaveLength(1);
    } finally {
      folder.leave();
      await compatible.close();
    }
    folder.enter();
    const strict = await openDev(dir, 'strict', false);
    try {
      await expect(strict.environments.client.transformRequest('/f5.ts')).rejects.toThrow(/NEO_UNKNOWN_CONTAINER/);
    } finally {
      folder.leave();
      await strict.close();
    }
  }, 20_000);

  it('T06-D6 dev server refuses a non-root of a closed container', async () => {
    const dir = devProject({
      'container.ts': DEV_CLOSED,
      'root.ts': DEV_USE_ROOT,
      'hidden.ts': DEV_USE_HIDDEN,
    });
    const folder = folders.open(dir);
    folder.enter();
    const server = await openDev(dir, undefined, false);
    try {
      await server.environments.client.transformRequest('/container.ts');
      await expect(server.environments.client.transformRequest('/hidden.ts')).rejects.toThrow(/NEO_ROOT_NOT_EXPORTED/);
      const served = await server.environments.client.transformRequest('/root.ts');
      expect(served?.code).toContain('resolve(PublicRoot)');
    } finally {
      folder.leave();
      await server.close();
    }
  }, 20_000);

  it('T06-D7 compatible dev server still warns from buildEnd when it closes', async () => {
    const dir = devProject({ 'tokens.ts': TOKENS, 'f5.ts': F5_SOURCE });
    const folder = folders.open(dir);
    folder.enter();
    const seen: string[] = [];
    const server = await openDev(dir, 'compatible', false, undefined, seen);
    try {
      const served = await server.environments.client.transformRequest('/f5.ts');
      expect(served?.code).toContain('resolve(');
      const during = seen.filter((message) => message.includes('NEO_UNKNOWN_CONTAINER'));
      expect(during).toHaveLength(1);
      await server.close();
      const unknown = seen.filter((message) => message.includes('NEO_UNKNOWN_CONTAINER'));
      expect(unknown).toHaveLength(2);
      expect(seen.join('\n')).not.toContain('_formatLog');
    } finally {
      folder.leave();
      await server.close();
    }
  }, 20_000);
});

const FAILED_TRANSFORM_CONTAINER = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  export class UserService {}
  export const container = defineBuilderConfig({
    injections: [{ token: useInterface(), provider: UserService }],
  });
`;

const FAILED_TRANSFORM_MAIN = `
  import { container, UserService } from './container';
  console.log(container.resolve(UserService));
`;

// A valid container that nothing resolves: transforming it opens the project session, main.ts alone does not.
const FAILED_TRANSFORM_OTHER = `
  import { defineBuilderConfig } from '@djodjonx/neosyringe';
  export class Other {}
  export const other = defineBuilderConfig({ injections: [{ token: Other }] });
`;

type FailedHooks = {
  transform: (code: string, id: string) => unknown;
  buildEnd: (this: object, error?: unknown) => void;
};

function failedHooks(): { plugin: FailedHooks; session: () => { closed: boolean } } {
  const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json' });
  if (Array.isArray(plugin) || typeof plugin.transform !== 'function' || typeof plugin.buildEnd !== 'function') {
    throw new Error('hooks transform et buildEnd attendus');
  }
  const checked: unknown = plugin;
  const state: unknown = Reflect.get(plugin, sessionStateKey);
  if (typeof state !== 'object' || state === null) throw new Error('missing session state');
  return {
    plugin: checked as FailedHooks,
    // The open session, read after a file was transformed. A closed state forgets it: the test keeps the object.
    session: () => {
      const session: unknown = Reflect.get(state, 'project');
      if (typeof session !== 'object' || session === null || !('closed' in session) || typeof session.closed !== 'boolean') {
        throw new Error('no session');
      }
      return { get closed(): boolean { return Reflect.get(session, 'closed') === true; } };
    },
  };
}

describe('T06-166 buildEnd after a failed build', () => {
  it('T06-166 buildEnd with an error argument skips the usage check and closes the session', () => {
    const dir = writeProject({ 'container.ts': FAILED_TRANSFORM_CONTAINER, 'main.ts': FAILED_TRANSFORM_MAIN, 'other.ts': FAILED_TRANSFORM_OTHER });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      // Control: main.ts alone, the container never registered. The check throws.
      const control = failedHooks();
      control.plugin.transform(FAILED_TRANSFORM_OTHER, path.join(dir, 'other.ts'));
      control.plugin.transform(FAILED_TRANSFORM_MAIN, path.join(dir, 'main.ts'));
      expect(thrownMessage(() => control.plugin.buildEnd.call({}))).toContain('NEO_UNKNOWN_CONTAINER');

      // Same fixture, the bundler hands buildEnd the error of the build. No transform threw: only the argument can skip.
      const failed = failedHooks();
      failed.plugin.transform(FAILED_TRANSFORM_OTHER, path.join(dir, 'other.ts'));
      failed.plugin.transform(FAILED_TRANSFORM_MAIN, path.join(dir, 'main.ts'));
      const session = failed.session();
      expect(session.closed).toBe(false);
      expect(thrownMessage(() => failed.plugin.buildEnd.call({}, new Error('x')))).toBe('');
      expect(session.closed).toBe(true);
    } finally {
      process.chdir(previous);
    }
  });

  it('T06-166 buildEnd after a failed transform skips the usage check and closes the session', () => {
    const dir = writeProject({ 'container.ts': FAILED_TRANSFORM_CONTAINER, 'main.ts': FAILED_TRANSFORM_MAIN, 'other.ts': FAILED_TRANSFORM_OTHER });
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const { plugin, session: open } = failedHooks();
      plugin.transform(FAILED_TRANSFORM_MAIN, path.join(dir, 'main.ts'));
      expect(() => plugin.transform(FAILED_TRANSFORM_CONTAINER, path.join(dir, 'container.ts'))).toThrow(
        'useInterface() must have a type argument',
      );
      const session = open();
      expect(session.closed).toBe(false);
      const warned: string[] = [];
      // No argument, no watch mode: only the failed transform tells buildEnd to skip the check.
      expect(thrownMessage(() => plugin.buildEnd.call({ warn: (message: string) => { warned.push(message); } }))).toBe('');
      expect(warned).toEqual([]);
      expect(session.closed).toBe(true);
    } finally {
      process.chdir(previous);
    }
  });
});
