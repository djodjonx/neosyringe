import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

// The plugin imports @djodjonx/neosyringe-core from dist. These tests follow src
// so a mutation of FactoryEmitter.ts is visible without a rebuild.
vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));
import { rollup, type Plugin, type RollupBuild } from 'rollup';
import * as esbuild from 'esbuild';
import ts from 'typescript';
import type { PluginConfig } from 'ts-patch';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import { neoSyringePlugin } from '../src/index';
import neoSyringeTransformer from '../src/transformer';

// crossFileParent.test.ts mocks typescript at module level (findConfigFile /
// parseJsonConfigFileContent). A real rollup program cannot live in that file.
const HARNESS_PROJECT = fileURLToPath(new URL('../../../tests/e2e/fixtures/tsconfig.harness.json', import.meta.url));

vi.setConfig({ testTimeout: 30_000 });

afterAll(() => {
  vi.resetConfig();
});

const dirs: string[] = [];
const builds: RollupBuild[] = [];

afterEach(async () => {
  TSContext.reset();
  for (const build of builds.splice(0)) await build.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repoRoot(): string {
  let dir = path.resolve(process.cwd());
  while (!existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('racine du dépôt introuvable');
    dir = parent;
  }
  return dir;
}

function runtimePath(): string {
  return path.join(repoRoot(), 'packages/neosyringe/dist/index.mjs');
}

const MARKER = /useInterface\s*\(|useProperty\s*\(/;

const PARENT_LOGGER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface ILogger { log(m: string): string }
class ConsoleLogger implements ILogger { log(m: string) { return 'log:' + m; } }
interface IThing { n: string }
export const parent = defineBuilderConfig({ name: 'P', injections: [
  { token: useInterface<ILogger>(), provider: ConsoleLogger },
] });
export const container = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [
  { token: useInterface<IThing>(), useFactory: true, dependencies: [useInterface<ILogger>()],
    provider: (ctx) => ({ n: ctx.resolve(useInterface<ILogger>()).log('x') }) },
] });
export const local = defineBuilderConfig({ name: 'L', injections: [
  { token: useInterface<ILogger>(), provider: ConsoleLogger },
  { token: useInterface<IThing>(), useFactory: true, dependencies: [useInterface<ILogger>()],
    provider: (ctx) => ({ n: ctx.resolve(useInterface<ILogger>()).log('x') }) },
] });
export const run = () => container.resolve(useInterface<IThing>()).n;
export const runLocal = () => local.resolve(useInterface<IThing>()).n;
`;

const PARTIAL_FILES: Record<string, string> = {
  'tokens.ts': `import { useInterface } from '@djodjonx/neosyringe';
export interface ILogger { log(m: string): string }
export const LOGGER = useInterface<ILogger>();
export interface IThing { n: string }
export const THING = useInterface<IThing>();
`,
  'logger.ts': `import type { ILogger } from './tokens';
export class ConsoleLogger implements ILogger { log(m: string) { return 'log:' + m; } }
`,
  'parent.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { LOGGER } from './tokens';
import { ConsoleLogger } from './logger';
export const parent = defineBuilderConfig({ name: 'P', injections: [
  { token: LOGGER, provider: ConsoleLogger },
] });
`,
  'partial.ts': `import { definePartialConfig } from '@djodjonx/neosyringe';
import { LOGGER, THING } from './tokens';
export const part = definePartialConfig({
  expects: [LOGGER],
  injections: [{
    token: THING,
    useFactory: true,
    dependencies: [LOGGER],
    provider: (ctx) => ({ n: ctx.resolve(LOGGER).log('x') }),
  }],
});
`,
  'container.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { parent } from './parent';
import { part } from './partial';
import { THING } from './tokens';
export const container = defineBuilderConfig({ name: 'C', useContainer: parent, extends: [part], injections: [] });
export const other = defineBuilderConfig({ name: 'D', useContainer: parent, extends: [part], injections: [] });
export const run = () => container.resolve(THING).n;
export const runOther = () => other.resolve(THING).n;
`,
};

const ALL_PLUGINS = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface IPlugin { name: string }
class PluginA implements IPlugin { name = 'a'; }
class PluginB implements IPlugin { name = 'b'; }
interface ICount { n: number }
export const parent = defineBuilderConfig({ name: 'P', injections: [
  { token: useInterface<IPlugin>(), provider: PluginA, multi: true },
  { token: useInterface<IPlugin>(), provider: PluginB, multi: true },
] });
export const container = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [
  { token: useInterface<ICount>(), useFactory: true, dependencies: [{ all: useInterface<IPlugin>() }],
    provider: (ctx) => ({ n: ctx.resolveAll(useInterface<IPlugin>()).length }) },
] });
export const run = () => container.resolve(useInterface<ICount>()).n;
`;

const MISSING = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface IMissing { tag: string }
interface IThing { n: string }
export const container = defineBuilderConfig({ name: 'C', injections: [
  { token: useInterface<IThing>(), useFactory: true, dependencies: [useInterface<IMissing>()],
    provider: (ctx) => ({ n: ctx.resolve(useInterface<IMissing>()).tag }) },
] });
export const run = () => container.resolve(useInterface<IThing>()).n;
`;

const PROPERTY = `import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
class Cfg { constructor(readonly url?: string) {} }
const URL = useProperty<string>(Cfg, 'url');
interface IThing { n: string }
export const parent = defineBuilderConfig({ name: 'P', injections: [
  { token: URL, useFactory: true, dependencies: [], provider: () => 'http://x' },
] });
export const container = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [
  { token: useInterface<IThing>(), useFactory: true, dependencies: [URL],
    provider: (ctx) => ({ n: ctx.resolve(URL) }) },
] });
export const run = () => container.resolve(useInterface<IThing>()).n;
`;

const PROPERTY_CLOSED = `import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
class Cfg { constructor(readonly url?: string) {} }
const URL = useProperty<string>(Cfg, 'url');
interface IThing { n: string }
export const parent = defineBuilderConfig({
  name: 'P',
  optimization: { mode: 'closed', roots: [URL] },
  injections: [
    { token: URL, useFactory: true, dependencies: [], provider: () => 'http://x' },
  ],
});
export const container = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [
  { token: useInterface<IThing>(), useFactory: true, dependencies: [URL],
    provider: (ctx) => ({ n: ctx.resolve(URL) }) },
] });
export const run = () => container.resolve(useInterface<IThing>()).n;
`;

const ALL_NONE = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface IPlugin { name: string }
interface ICount { n: number }
export const container = defineBuilderConfig({ name: 'C', injections: [
  { token: useInterface<ICount>(), useFactory: true, dependencies: [{ all: useInterface<IPlugin>() }],
    provider: (ctx) => ({ n: ctx.resolveAll(useInterface<IPlugin>()).length }) },
] });
export const run = () => container.resolve(useInterface<ICount>()).n;
`;

const NO_FACTORY = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface ILogger { log(m: string): string }
class ConsoleLogger implements ILogger { log(m: string) { return 'log:' + m; } }
export const parent = defineBuilderConfig({ name: 'P', injections: [
  { token: useInterface<ILogger>(), provider: ConsoleLogger },
] });
export const container = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [] });
export const run = () => container.resolve(useInterface<ILogger>()).log('x');
`;

interface DisposableContainer {
  destroy: () => Promise<void>;
}

interface Loaded {
  run: () => unknown;
  runLocal?: () => string;
  runOther?: () => string;
  container: DisposableContainer;
  local?: DisposableContainer;
  other?: DisposableContainer;
  parent?: DisposableContainer;
}

async function bundle(files: Record<string, string>, entryName = 'container.ts'): Promise<{ code: string; file: string }> {
  const dir = mkdtempSync(path.join(tmpdir(), 'epic68-factory-'));
  dirs.push(dir);
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  const entry = path.join(dir, entryName);
  const runtime = runtimePath();
  const resolution: Plugin = {
    name: 'fixture-resolution',
    resolveId(source, importer) {
      if (source === '@djodjonx/neosyringe') return runtime;
      if (!source.startsWith('.') || !importer) return null;
      const absolute = path.resolve(path.dirname(importer), source);
      const found = [absolute, `${absolute}.ts`, `${absolute}.mjs`].find((candidate) => existsSync(candidate));
      return found ?? null;
    },
  };
  const stripTypes: Plugin = {
    name: 'fixture-typescript',
    async transform(source, id) {
      if (!id.endsWith('.ts')) return null;
      const transformed = await esbuild.transform(source, {
        loader: 'ts',
        target: 'es2022',
        format: 'esm',
        legalComments: 'inline',
      });
      return { code: transformed.code, map: null };
    },
  };
  let build: RollupBuild | undefined;
  try {
    build = await rollup({
      input: entry,
      plugins: [resolution, neoSyringePlugin.rollup({ debug: false, project: HARNESS_PROJECT }), stripTypes],
      treeshake: true,
      onwarn(warning) {
        if (warning.code !== 'SOURCEMAP_BROKEN') throw new Error(warning.message);
      },
    });
    const generated = await build.generate({ format: 'esm' });
    builds.push(build);
    build = undefined;
    const chunk = generated.output[0];
    if (!chunk || chunk.type !== 'chunk') throw new Error('Rollup n\'a pas émis un chunk');
    const file = path.join(dir, 'bundle.mjs');
    writeFileSync(file, chunk.code);
    return { code: chunk.code, file };
  } finally {
    await build?.close();
  }
}

async function load(file: string): Promise<Loaded> {
  return import(pathToFileURL(file).href) as Promise<Loaded>;
}

async function destroy(loaded: Loaded): Promise<void> {
  await loaded.container.destroy();
  await loaded.local?.destroy();
  await loaded.other?.destroy();
  await loaded.parent?.destroy();
}

let cachedFixtureOptions: ts.CompilerOptions | undefined;

function fixtureCompilerOptions(): ts.CompilerOptions {
  if (cachedFixtureOptions) return cachedFixtureOptions;
  const configPath = ts.findConfigFile(repoRoot(), ts.sys.fileExists, 'tsconfig.json');
  if (!configPath) throw new Error('tsconfig.json introuvable');
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, repoRoot());
  cachedFixtureOptions = { ...parsed.options, noLib: true, types: [] };
  return cachedFixtureOptions;
}

function emitContainer(file: string): { js: string; emitSkipped: boolean } {
  const program = ts.createProgram([file], fixtureCompilerOptions());
  const config: PluginConfig = {};
  const next = neoSyringeTransformer(program, undefined, config, { ts });
  if (!next.getSourceFile(file)) throw new Error(`fichier source absent: ${file}`);
  let js = '';
  const emitted = next.emit(undefined, (fileName, text) => {
    if (fileName.endsWith('container.js')) js = text;
  });
  return { js, emitSkipped: emitted.emitSkipped };
}

describe('child factory dependencies use the parent token key', () => {
  it('P1 inline interface token provided by the parent returns log:x', async () => {
    const built = await bundle({ 'container.ts': PARENT_LOGGER });
    const loaded = await load(built.file);
    try {
      expect(loaded.run()).toBe('log:x');
      expect(loaded.runLocal?.()).toBe('log:x');
    } finally {
      await destroy(loaded);
    }
  });

  it('P2 built bundle has no marker call', async () => {
    const built = await bundle({ 'container.ts': PARENT_LOGGER });
    expect(built.code).not.toMatch(MARKER);
  });

  it('P3 partial in another file resolves in both hosts', async () => {
    const built = await bundle(PARTIAL_FILES);
    const loaded = await load(built.file);
    try {
      expect(loaded.run()).toBe('log:x');
      expect(loaded.runOther?.()).toBe('log:x');
    } finally {
      await destroy(loaded);
    }
  });

  it('P4 all-form factory sees the parent two plugins', async () => {
    const built = await bundle({ 'container.ts': ALL_PLUGINS });
    const loaded = await load(built.file);
    try {
      expect(loaded.run()).toBe(2);
    } finally {
      await destroy(loaded);
    }
  });

  it('P5 missing interface token fails the build', async () => {
    const failure = await bundle({ 'container.ts': MISSING }).then(
      () => undefined,
      (error: unknown) => error,
    );
    const message = failure instanceof Error ? failure.message : '';
    expect(message).toContain('Missing injection');
    expect(message).toContain('IMissing');
  });

  it('P6 transformer emit has no useInterface and a second emit matches', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'epic68-factory-'));
    dirs.push(dir);
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
    const file = path.join(dir, 'container.ts');
    writeFileSync(file, PARENT_LOGGER);
    const first = emitContainer(file);
    const second = emitContainer(file);
    expect(first.emitSkipped).toBe(false);
    expect(first.js).toContain('"ILogger_');
    expect(first.js).not.toMatch(/useInterface\s*\(/);
    expect(second.js).toBe(first.js);
  });

  it('P8 parent useProperty constant read by a child factory returns its value', async () => {
    const built = await bundle({ 'container.ts': PROPERTY });
    const loaded = await load(built.file);
    try {
      expect(loaded.run()).toBe('http://x');
    } finally {
      await destroy(loaded);
    }
  });

  it('P9 closed parent useProperty constant read by a child factory returns its value', async () => {
    const built = await bundle({ 'container.ts': PROPERTY_CLOSED });
    const loaded = await load(built.file);
    try {
      expect(loaded.run()).toBe('http://x');
    } finally {
      await destroy(loaded);
    }
  });

  it('P10 all-form with no provider fails the build', async () => {
    const failure = await bundle({ 'container.ts': ALL_NONE }).then(
      () => undefined,
      (error: unknown) => error,
    );
    const message = failure instanceof Error ? failure.message : '';
    expect(message).toContain('Missing injection');
    expect(message).toContain('IPlugin');
  });

  it('P11 a container with no factory has no marker call', async () => {
    const built = await bundle({ 'container.ts': NO_FACTORY });
    const loaded = await load(built.file);
    try {
      expect(built.code).not.toMatch(MARKER);
      expect(loaded.run()).toBe('log:x');
    } finally {
      await destroy(loaded);
    }
  });
});
