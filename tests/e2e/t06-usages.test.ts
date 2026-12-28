import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { errorText, rspackBuildErrors, webpackBuildErrors } from './helpers/bundler-builds';
import { executeFixture } from './helpers/execute-fixture';

const KNOWN_MISSING = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Present {}
class MissingToken {}

export const c = defineBuilderConfig({
  injections: [{ token: Present }],
});

export function run() {
  return c.resolve(MissingToken);
}
`;

const UNDECIDABLE = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Present {}
class MissingToken {}

export const c = defineBuilderConfig({
  injections: [{ token: Present }],
});

export function run() {
  const get = () => c;
  return get().resolve(MissingToken);
}
`;

const CHILD_SCOPES = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Shared {}
class Local {}

export const root = defineBuilderConfig({
  injections: [{ token: Shared }],
});

export const child = defineBuilderConfig({
  useContainer: root,
  injections: [{ token: Local }],
});
`;

const SCOPE_PAIR = `
${CHILD_SCOPES}
export async function run() {
  const scope1 = child.createScope();
  const scope2 = child.createScope();
  const rootA = root.createScope();
  const rootB = root.createScope();
  const value = {
    local1: scope1.resolve(Local),
    local2: scope2.resolve(Local),
    shared1: scope1.resolve(Shared),
    shared2: scope2.resolve(Shared),
    rootShared1: rootA.resolve(Shared),
    rootShared2: rootB.resolve(Shared),
  };
  await scope1.destroy();
  await scope2.destroy();
  await rootA.destroy();
  await rootB.destroy();
  await child.destroy();
  await root.destroy();
  return value;
}
`;

const SCOPE_OF_SCOPE = `
${CHILD_SCOPES}
export async function run() {
  const scope = child.createScope();
  const inner1 = scope.createScope();
  const inner2 = scope.createScope();
  const value = {
    local1: inner1.resolve(Local),
    local2: inner2.resolve(Local),
    shared1: inner1.resolve(Shared),
    shared2: inner2.resolve(Shared),
  };
  await inner1.destroy();
  await inner2.destroy();
  await scope.destroy();
  await child.destroy();
  await root.destroy();
  return value;
}
`;

const SCOPE_MISSING = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Present {}
class Unregistered {}

export const c = defineBuilderConfig({
  injections: [{ token: Present }],
});

export function run() {
  return c.createScope().resolve(Unregistered);
}
`;

const SCOPE_GET = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Present {}

export const c = defineBuilderConfig({
  injections: [{ token: Present }],
});

export function run() {
  const get = () => c;
  return get().createScope().resolve(Present);
}
`;

const SCOPE_OPTIONAL = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Present {}

export const container = defineBuilderConfig({
  injections: [{ token: Present }],
});

export function run() {
  const scope = container.createScope?.();
  if (scope === undefined) return 'missing';
  return scope.resolve(Present) instanceof Present;
}
`;

interface ScopeIdentities {
  local1: object;
  local2: object;
  shared1: object;
  shared2: object;
  rootShared1?: object;
  rootShared2?: object;
}

describe('T06 e2e usages', () => {
  it('T06 strict build rejects resolve of a missing token on a known container', async () => {
    const outcome = await executeFixture(KNOWN_MISSING);
    expect(outcome.phase).toBe('build');
    const diagnostic = outcome.phase === 'build' ? outcome.diagnostic : '';
    expect(diagnostic).toContain('NEO_MISSING_PROVIDER');
  });

  it('T06 compatible undecidable receiver reaches the runtime guard', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const outcome = await executeFixture(UNDECIDABLE, { validation: 'compatible' });
      expect(outcome.phase).toBe('runtime');
      const error = outcome.phase === 'runtime' ? outcome.error : '';
      expect(error).toContain('Service not found or token not registered: MissingToken');
      const warned = warn.mock.calls.map((call) => call.map(String).join(' ')).join('\n');
      expect(warned).toContain('NEO_UNKNOWN_CONTAINER');
      expect(warned).toMatch(/:\d+:\d+/);
    } finally {
      warn.mockRestore();
    }
  });

  it('T06-A06 resolveAll on a single token fails the build', async () => {
    const source = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class Present {}
      export const c = defineBuilderConfig({ injections: [{ token: Present }] });
      export function run() { return c.resolveAll(Present); }
    `;
    const outcome = await executeFixture(source);
    expect(outcome.phase).toBe('build');
    expect(outcome.phase === 'build' ? outcome.diagnostic : '').toContain("NEO_MULTI_REQUIRES_RESOLVE_ALL: 'Present' is registered without multi: true");
  });

  it('T06-A06 resolveAll on an absent token builds and returns nothing', async () => {
    const source = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class Present {}
      class MissingToken {}
      export const c = defineBuilderConfig({ injections: [{ token: Present }] });
      export function run() { return c.resolveAll(MissingToken); }
    `;
    const outcome = await executeFixture(source);
    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toEqual([]);
  });

  it('T06-A06 resolve on a multi token fails the build', async () => {
    const source = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface IPlugin { id: number }
      class AuthPlugin implements IPlugin { id = 1; }
      class LogPlugin implements IPlugin { id = 2; }
      export const c = defineBuilderConfig({
        injections: [
          { token: useInterface<IPlugin>(), provider: AuthPlugin, multi: true },
          { token: useInterface<IPlugin>(), provider: LogPlugin, multi: true },
        ],
      });
      export function run() { return c.resolve(useInterface<IPlugin>()); }
    `;
    const outcome = await executeFixture(source);
    expect(outcome.phase).toBe('build');
    const diagnostic = outcome.phase === 'build' ? outcome.diagnostic : '';
    expect(diagnostic).toContain('NEO_MULTI_REQUIRES_RESOLVE_ALL');
  });

  it('T06-A06 resolveAll on a multi token builds', async () => {
    const source = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface IPlugin { id: number }
      class AuthPlugin implements IPlugin { id = 1; }
      class LogPlugin implements IPlugin { id = 2; }
      export const c = defineBuilderConfig({
        injections: [
          { token: useInterface<IPlugin>(), provider: AuthPlugin, multi: true },
          { token: useInterface<IPlugin>(), provider: LogPlugin, multi: true },
        ],
      });
      export function run() {
        return c.resolveAll(useInterface<IPlugin>()).map((plugin: IPlugin) => plugin.id);
      }
    `;
    const outcome = await executeFixture(source);
    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toEqual([1, 2]);
  });

  it('strict createScope resolve builds and runs', async () => {
    const outcome = await executeFixture(SCOPE_PAIR);
    expect(outcome.phase, JSON.stringify(outcome)).toBe('ok');
    if (outcome.phase !== 'ok') return;
    const value = outcome.value as ScopeIdentities;
    expect(value.local1).not.toBe(value.local2);
    expect(value.shared1).toBe(value.shared2);
    expect(value.rootShared1).not.toBe(value.rootShared2);
  });

  it('strict scope of a scope', async () => {
    const outcome = await executeFixture(SCOPE_OF_SCOPE);
    expect(outcome.phase, JSON.stringify(outcome)).toBe('ok');
    if (outcome.phase !== 'ok') return;
    const value = outcome.value as ScopeIdentities;
    expect(value.local1).not.toBe(value.local2);
    expect(value.shared1).toBe(value.shared2);
  });

  it('strict scope.resolve(Unregistered)', async () => {
    const outcome = await executeFixture(SCOPE_MISSING);
    expect(outcome.phase).toBe('build');
    const diagnostic = outcome.phase === 'build' ? outcome.diagnostic : '';
    expect(diagnostic).toContain("NEO_MISSING_PROVIDER: 'Unregistered'");
  });

  it('undecidable get().createScope().resolve(X)', async () => {
    const outcome = await executeFixture(SCOPE_GET);
    expect(outcome.phase).toBe('build');
    const diagnostic = outcome.phase === 'build' ? outcome.diagnostic : '';
    expect(diagnostic).toContain('NEO_UNKNOWN_CONTAINER: resolve receiver is not a known container');
  });

  it('strict createScope?.() resolve builds and runs', async () => {
    const outcome = await executeFixture(SCOPE_OPTIONAL);
    expect(outcome.phase, JSON.stringify(outcome)).toBe('ok');
    if (outcome.phase !== 'ok') return;
    expect(outcome.value).toBe(true);
  });
});

const E2E_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const e2eRequire = createRequire(path.join(E2E_ROOT, 'packages/unplugin/package.json'));

const E2E_TYPES = [
  'export interface ILogger { log(m: string): string }',
  'export interface IMissing { x: number }',
  'export interface IOther { y: number }',
  'export class ConsoleLogger implements ILogger { log(m: string) { return m; } }',
  '',
].join('\n');

const E2E_CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { ConsoleLogger, type ILogger } from './types';",
  "export const container = defineBuilderConfig({ name: 'A', injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });",
  '',
].join('\n');

function e2eUse(token: string, exportName: string): string {
  return [
    "import { useInterface } from '@djodjonx/neosyringe';",
    "import { container } from './container';",
    `import type { ${token} } from './types';`,
    `export const ${exportName} = () => container.resolve(useInterface<${token}>());`,
    '',
  ].join('\n');
}

/** The text without the color codes a bundler prints when the terminal supports them (CI does). */
function uncolored(text: string): string {
  return text.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '');
}

function placeTree(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 't06-e2e-'));
  const syringe = path.join(E2E_ROOT, 'packages/neosyringe').replace(/\\/g, '/');
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['**/*.ts'],
  }));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return dir;
}

async function viteBuildWarnings(dir: string, entry: string): Promise<string[]> {
  const plugin = e2eRequire('./dist/index.cjs') as {
    neoSyringePlugin: { vite: (options: { project: string; validation: 'compatible' }) => { name: string } };
  };
  const vite = e2eRequire('vite') as { build: (config: object) => Promise<unknown> };
  const seen: string[] = [];
  vi.stubEnv('NODE_ENV', 'production');
  try {
    await vite.build({
      configFile: false,
      mode: 'production',
      root: dir,
      publicDir: false,
      logLevel: 'silent',
      plugins: [plugin.neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json'), validation: 'compatible' })],
      build: {
        lib: { entry: path.join(dir, entry), formats: ['es'], fileName: 'app' },
        minify: false,
        write: false,
        rollupOptions: {
          onwarn(warning: { message?: string }, handler: (item: { message?: string }) => void) {
            if (typeof warning.message === 'string') seen.push(warning.message);
            handler(warning);
          },
        },
      },
    });
    return seen;
  } finally {
    vi.unstubAllEnvs();
  }
}

async function viteBuildMessage(dir: string, entry: string): Promise<string> {
  const plugin = e2eRequire('./dist/index.cjs') as {
    neoSyringePlugin: { vite: (options: { project: string }) => { name: string } };
  };
  const vite = e2eRequire('vite') as { build: (config: object) => Promise<unknown> };
  vi.stubEnv('NODE_ENV', 'production');
  try {
    await vite.build({
      configFile: false,
      mode: 'production',
      root: dir,
      publicDir: false,
      logLevel: 'silent',
      plugins: [plugin.neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json') })],
      build: {
        lib: { entry: path.join(dir, entry), formats: ['es'], fileName: 'app' },
        minify: false,
        write: false,
      },
    });
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    vi.unstubAllEnvs();
  }
}

describe('T06 vite build usage errors', () => {
  it('T06-D5 vite build reports each usage error once under one invalid resolve call header', async () => {
    const one = placeTree({
      'types.ts': E2E_TYPES,
      'container.ts': E2E_CONTAINER,
      'use.ts': e2eUse('IMissing', 'broken'),
    });
    const two = placeTree({
      'types.ts': E2E_TYPES,
      'container.ts': E2E_CONTAINER,
      'use.ts': e2eUse('IMissing', 'broken'),
      'other.ts': e2eUse('IOther', 'also'),
      'app.ts': "import './use';\nimport './other';\n",
    });
    try {
      const single = await viteBuildMessage(one, 'use.ts');
      expect(single).toContain('Build failed with 1 error');
      expect(single).toContain('NEO-SYRINGE: 1 invalid resolve call(s) found!');
      expect(single.split('invalid resolve call(s)').length - 1).toBe(1);
      const both = await viteBuildMessage(two, 'app.ts');
      expect(both).toContain('Build failed with 1 error');
      expect(both).toContain('NEO-SYRINGE: 2 invalid resolve call(s) found!');
      expect(both.split('invalid resolve call(s)').length - 1).toBe(1);
      // On Windows the temporary folder may come through its short name, so a folder may precede the file.
      expect(uncolored(both)).toMatch(/^(?:.*[\\/])?use\.ts:4:\d+ error NEO_MISSING_PROVIDER$/m);
      expect(uncolored(both)).toMatch(/^(?:.*[\\/])?other\.ts:4:\d+ error NEO_MISSING_PROVIDER$/m);
    } finally {
      rmSync(one, { recursive: true, force: true });
      rmSync(two, { recursive: true, force: true });
    }
  }, 20_000);

  it('T06-D6 a lone usage error is announced as an invalid resolve call, not an unregistered token', async () => {
    const unknown = placeTree({
      'types.ts': E2E_TYPES,
      'container.ts': E2E_CONTAINER,
      'use.ts': [
        "import { useInterface, type Container } from '@djodjonx/neosyringe';",
        "import type { ILogger } from './types';",
        'export const read = (box: Container) => box.resolve(useInterface<ILogger>());',
        '',
      ].join('\n'),
    });
    const missing = placeTree({
      'types.ts': E2E_TYPES,
      'container.ts': E2E_CONTAINER,
      'use.ts': e2eUse('IMissing', 'broken'),
    });
    try {
      const receiver = await viteBuildMessage(unknown, 'use.ts');
      expect(receiver).toContain('NEO-SYRINGE: 1 invalid resolve call(s) found!');
      expect(uncolored(receiver)).toMatch(/^(?:.*[\\/])?use\.ts:3:\d+ error NEO_UNKNOWN_CONTAINER$/m);
      expect(receiver).not.toContain('unregistered token');
      const provider = await viteBuildMessage(missing, 'use.ts');
      expect(provider).toContain('NEO-SYRINGE: 1 invalid resolve call(s) found!');
      expect(provider).toContain('NEO_MISSING_PROVIDER');
      expect(uncolored(provider)).toMatch(/^(?:.*[\\/])?use\.ts:4:\d+ error NEO_MISSING_PROVIDER$/m);
      expect(provider).not.toContain('unregistered token');
    } finally {
      rmSync(unknown, { recursive: true, force: true });
      rmSync(missing, { recursive: true, force: true });
    }
  }, 20_000);

  it('T06-D5b compatible vite build warns once for an unknown receiver', async () => {
    const dir = placeTree({
      'tokens.ts': 'export interface IFoo { id: number }\n',
      'f5.ts': [
        "import { defineBuilderConfig, useInterface, type Container } from '@djodjonx/neosyringe';",
        "import { IFoo } from './tokens';",
        'export const containerB = defineBuilderConfig({ injections: [] });',
        'function getContainer(): Container { return containerB; }',
        'getContainer().resolve(useInterface<IFoo>());',
        '',
      ].join('\n'),
    });
    try {
      const seen = await viteBuildWarnings(dir, 'f5.ts');
      const unknown = seen.filter((message) => message.includes('NEO_UNKNOWN_CONTAINER'));
      expect(unknown).toHaveLength(1);
      expect(unknown[0]).toContain('/f5.ts:');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);
});

async function viteBuildBundle(dir: string, entry: string): Promise<{ error: string; code: string }> {
  const plugin = e2eRequire('./dist/index.cjs') as {
    neoSyringePlugin: { vite: (options: { project: string }) => { name: string } };
  };
  const vite = e2eRequire('vite') as { build: (config: object) => Promise<unknown> };
  vi.stubEnv('NODE_ENV', 'production');
  try {
    const built = (await vite.build({
      configFile: false,
      mode: 'production',
      root: dir,
      publicDir: false,
      logLevel: 'silent',
      plugins: [plugin.neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json') })],
      build: {
        lib: { entry: path.join(dir, entry), formats: ['es'], fileName: 'app' },
        minify: false,
        write: false,
      },
    })) as { output: { type: string; code?: string }[] }[];
    const code = built.flatMap((item) => item.output).map((chunk) => chunk.code ?? '').join('\n');
    return { error: '', code };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), code: '' };
  } finally {
    vi.unstubAllEnvs();
  }
}

describe('T06 vite build typeof receiver', () => {
  it('T06-TQ9 typeof receiver builds and prints the value', async () => {
    const dir = placeTree({
      'container.ts': [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        'export class Greeter { greet() { return "hello from typeof"; } }',
        'export const container = defineBuilderConfig({ injections: [{ token: Greeter }] });',
        '',
      ].join('\n'),
      'use.ts': [
        "import { container as main, Greeter } from './container';",
        'export const read = (c: typeof main) => c.resolve(Greeter).greet();',
        '',
      ].join('\n'),
      'app.ts': [
        "import { container } from './container';",
        "import { read } from './use';",
        'console.log(read(container));',
        '',
      ].join('\n'),
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const built = await viteBuildBundle(dir, 'app.ts');
      expect(built.error).toBe('');
      await import(`data:text/javascript;base64,${Buffer.from(built.code).toString('base64')}`);
      expect(log.mock.calls.map((call) => call.map(String).join(' '))).toEqual(['hello from typeof']);
    } finally {
      log.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);
});

// A container with `useInterface()` and no type argument: its transform throws. main.ts resolves from it.
const FAILED_CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export interface ILogger { log(message: string): void }',
  'export class ConsoleLogger implements ILogger { log(message: string): void { console.log(message); } }',
  'export class UserService { constructor(public logger: ILogger) {} }',
  "export const container = defineBuilderConfig({ name: 'AppContainer', injections: [{ token: useInterface(), provider: ConsoleLogger }, { token: UserService }] });",
  '',
].join('\n');

const FIXED_CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export interface ILogger { log(message: string): void }',
  'export class ConsoleLogger implements ILogger { log(message: string): void { console.log(message); } }',
  'export class UserService { constructor(public logger: ILogger) {} }',
  "export const container = defineBuilderConfig({ name: 'AppContainer', injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });",
  '',
].join('\n');

const FAILED_MAIN = [
  "import { container, UserService } from './container';",
  'console.log(container.resolve(UserService));',
  '',
].join('\n');

// The same container once fixed: UserService is no longer a token of it.
const UNREGISTERED_MAIN = FAILED_MAIN;

const FAILED_FILES = { 'container.ts': FAILED_CONTAINER, 'main.ts': FAILED_MAIN };

// TypeScript for Rollup: the plugin under test is 'pre', this one strips the types after it.
function rollupTypeScript(): object {
  const esbuild = e2eRequire('esbuild') as {
    transformSync: (code: string, options: object) => { code: string };
  };
  return {
    name: 't06-typescript',
    resolveId(source: string, importer: string | undefined) {
      if (source === '@djodjonx/neosyringe') return '\0t06-neosyringe';
      if (!importer || !source.startsWith('.')) return null;
      const base = path.resolve(path.dirname(importer), source);
      if (existsSync(`${base}.ts`)) return `${base}.ts`;
      return null;
    },
    load(id: string) {
      if (id !== '\0t06-neosyringe') return null;
      return [
        'export function defineBuilderConfig(config) { return config; }',
        'export function useInterface() { return {}; }',
      ].join('\n');
    },
    transform(code: string, id: string) {
      if (!id.endsWith('.ts')) return null;
      return { code: esbuild.transformSync(code, { loader: 'ts', format: 'esm', target: 'es2022' }).code };
    },
  };
}

interface RollupPluginApi {
  neoSyringePlugin: Record<'rollup' | 'esbuild', (options: { project: string }) => object>;
}

async function rollupBuildMessage(dir: string, entry: string): Promise<string> {
  const plugin = e2eRequire('./dist/index.cjs') as RollupPluginApi;
  const rollup = e2eRequire('rollup') as { rollup: (options: object) => Promise<{ close: () => Promise<void> }> };
  vi.stubEnv('NODE_ENV', 'production');
  try {
    const bundle = await rollup.rollup({
      input: path.join(dir, entry),
      plugins: [plugin.neoSyringePlugin.rollup({ project: path.join(dir, 'tsconfig.json') }), rollupTypeScript()],
      onwarn() {},
    });
    await bundle.close();
    return '';
  } catch (error) {
    return errorText(error);
  } finally {
    vi.unstubAllEnvs();
  }
}

async function esbuildBuildErrors(dir: string, entry: string): Promise<string[]> {
  const plugin = e2eRequire('./dist/index.cjs') as RollupPluginApi;
  const esbuild = e2eRequire('esbuild') as { build: (options: object) => Promise<unknown> };
  vi.stubEnv('NODE_ENV', 'production');
  try {
    await esbuild.build({
      entryPoints: [path.join(dir, entry)],
      bundle: true,
      write: false,
      format: 'esm',
      logLevel: 'silent',
      tsconfig: path.join(dir, 'tsconfig.json'),
      plugins: [plugin.neoSyringePlugin.esbuild({ project: path.join(dir, 'tsconfig.json') })],
    });
    return [];
  } catch (error) {
    const errors = (error as { errors?: { text: string }[] }).errors;
    return (errors ?? []).map((item) => item.text);
  } finally {
    vi.unstubAllEnvs();
  }
}

describe('T06-166 a failed container transform reports only its own error', () => {
  it('T06-166 rollup build of a failed container reports only the transform error', async () => {
    const dir = placeTree(FAILED_FILES);
    try {
      const message = await rollupBuildMessage(dir, 'main.ts');
      expect(message).toContain('useInterface() must have a type argument');
      expect(message).not.toContain('Additionally');
      expect(message).not.toContain('NEO_UNKNOWN_CONTAINER');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it('T06-166 vite build of a failed container reports only the transform error', async () => {
    const dir = placeTree(FAILED_FILES);
    try {
      const message = await viteBuildMessage(dir, 'main.ts');
      expect(message).toContain('useInterface() must have a type argument');
      expect(message).not.toContain('NEO_UNKNOWN_CONTAINER');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it('T06-166 esbuild build of a failed container reports one error', async () => {
    const dir = placeTree(FAILED_FILES);
    try {
      const errors = await esbuildBuildErrors(dir, 'main.ts');
      expect(errors, errors.join('\n---\n')).toHaveLength(1);
      expect(errors[0]).toContain('useInterface()');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it('T06-166 webpack and rspack builds of a failed container report only the transform error', async () => {
    const files = { ...FAILED_FILES, 'app.ts': "import './main';\n" };
    const webpackText = await webpackBuildErrors(files);
    const rspackText = await rspackBuildErrors(files);
    // Soft: a failure of one bundler does not hide the other.
    expect.soft(webpackText, 'webpack').toContain('useInterface()');
    expect.soft(webpackText, 'webpack').not.toContain('NEO_UNKNOWN_CONTAINER');
    expect.soft(rspackText, 'rspack').toContain('useInterface()');
    expect.soft(rspackText, 'rspack').not.toContain('NEO_UNKNOWN_CONTAINER');
  }, 60_000);

  it('T06-166 rollup watch reports the usage error of the second build', async () => {
    const dir = placeTree({ 'container.ts': FAILED_CONTAINER, 'main.ts': UNREGISTERED_MAIN });
    const plugin = e2eRequire('./dist/index.cjs') as RollupPluginApi;
    const rollup = e2eRequire('rollup') as { watch: (options: object) => RollupWatchHandle };
    let watcher: RollupWatchHandle | undefined;
    try {
      vi.stubEnv('NODE_ENV', 'production');
      watcher = rollup.watch({
        input: path.join(dir, 'main.ts'),
        output: { file: path.join(dir, 'out.cjs'), format: 'cjs' },
        treeshake: false,
        watch: { clearScreen: false, buildDelay: 300 },
        plugins: [plugin.neoSyringePlugin.rollup({ project: path.join(dir, 'tsconfig.json') }), rollupTypeScript()],
        onwarn() {},
      });
      const outcomes: { code: string; text: string; starts: number }[] = [];
      let starts = 0;
      let wake: (() => void) | undefined;
      watcher.on('event', (event) => {
        if (event.code === 'BUNDLE_START') starts += 1;
        if (event.code === 'END' || event.code === 'ERROR') {
          outcomes.push({ code: event.code, text: event.code === 'ERROR' ? errorText(event.error) : '', starts });
        }
        wake?.();
      });
      const outcomeOfBuild = (build: number): Promise<{ code: string; text: string }> => new Promise((resolve) => {
        const check = (): void => {
          const found = outcomes.find((item) => item.starts >= build);
          if (!found) return;
          wake = undefined;
          resolve(found);
        };
        wake = check;
        check();
      });
      const first = await outcomeOfBuild(1);
      expect(first.text).toContain('useInterface() must have a type argument');
      // Fix the container, and touch main.ts: a failed build may not watch the file whose transform threw.
      // main.ts still resolves UserService, which the fixed container does not register. buildDelay merges both writes.
      // The file watcher of Rollup may not be ready when the first build ends: write again until a second build starts.
      for (let attempt = 1; starts < 2; attempt += 1) {
        writeFileSync(path.join(dir, 'container.ts'), FIXED_CONTAINER);
        writeFileSync(path.join(dir, 'main.ts'), `${UNREGISTERED_MAIN}// fixed ${attempt}\n`);
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      const second = await outcomeOfBuild(2);
      expect(second.code).toBe('ERROR');
      expect(second.text).toMatch(/NEO_MISSING_PROVIDER|NEO_UNKNOWN_CONTAINER/);
      expect(second.text).toContain('main.ts');
    } finally {
      try {
        await watcher?.close();
      } finally {
        vi.unstubAllEnvs();
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }, 30_000);
});

interface RollupWatchHandle {
  on: (name: 'event', handler: (event: { code: string; error?: unknown }) => void) => void;
  close: () => Promise<void>;
}
