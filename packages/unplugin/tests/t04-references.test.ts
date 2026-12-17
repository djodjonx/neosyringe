import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';
import { rspack } from '@rspack/core';
import webpack from 'webpack';
import { neoSyringePlugin } from '../src/index';
import { callHook, compilerOptions, NEO, repoRoot, Workspace, outcome } from './helpers/session-harness';
import { memberBuilding, memberKindOf } from './helpers/short-members';

/**
 * Topic 04: a tsconfig with `references` is not followed. A root that also lists its own files warns once.
 * A root that lists no files fails the build.
 */

const workspace = new Workspace();
afterEach(() => workspace.release());

const LOADER = path.join(repoRoot(), 'packages/unplugin/tests/helpers/ts-loader-with-map.cjs');
const RUNTIME = path.join(repoRoot(), 'packages/neosyringe/dist/index.mjs');

describe('T04 tsconfig references', () => {
  it('T04-F1 the references warning carries NEO_PROJECT_REFERENCES_UNSUPPORTED once per instance', () => {
    const dir = workspace.tempDir('t04-f1-');
    workspace.chdir(dir);
    workspace.writeFiles(dir, {
      'sub/tsconfig.json': JSON.stringify({ compilerOptions: { composite: true, target: 'ES2022', module: 'ESNext' }, include: ['*.ts'] }),
      'sub/dep.ts': 'export class Dep { constructor() {} }\n',
      'app.ts': `${NEO}\nimport { Dep } from './sub/dep';\nexport const c = defineBuilderConfig({ injections: [{ token: Dep }] });\n`,
    });
    const config = workspace.writeTsconfig(dir, {}, { include: ['*.ts'], references: [{ path: './sub' }] });
    const hooks = workspace.vite(config);
    const app = path.join(dir, 'app.ts');
    const notices: string[] = [];
    const context = { warn: (message: string) => { notices.push(message); } };
    expect(outcome(() => hooks.transform(app, undefined, context))).toContain('new Dep()');
    expect(outcome(() => hooks.transform(app, undefined, context))).toContain('new Dep()');
    expect(notices).toHaveLength(1);
    expect(notices[0].startsWith('NEO_PROJECT_REFERENCES_UNSUPPORTED:')).toBe(true);
  });

  it('T04 rollup resolves the tsconfig from the working directory', () => {
    const root = workspace.tempDir('t04-rollup-cwd-');
    const src = path.join(root, 'src');
    workspace.writeFiles(src, { 'types.ts': TYPES_TEXT, 'container.ts': CONTAINER_TEXT });
    const strict = path.join(root, 'strict');
    const loose = path.join(root, 'loose');
    workspace.writeFiles(strict, { 'tsconfig.json': tsconfigText(true, ['../src/**/*.ts']) });
    workspace.writeFiles(loose, { 'tsconfig.json': tsconfigText(false, ['../src/**/*.ts']) });
    const container = path.join(src, 'container.ts');
    const hooks = workspace.rollup();
    workspace.chdir(strict);
    const fromStrict = hooks.transform(container);
    workspace.chdir(loose);
    const fromLoose = hooks.transform(container);
    expect(fromStrict).toContain('new Maybe(undefined)');
    // The loose project wires the logger: `Maybe` reads the reader of the registration that builds `ConsoleLogger` (a short name holds no token).
    const wired = /new Maybe\(this\.([\w$]+)\(\)/.exec(String(fromLoose))?.[1];
    expect(wired, 'Maybe is built from an accessor').toBeDefined();
    expect(memberKindOf(wired ?? ''), 'the reader of the registration').toBe('read');
    expect(memberBuilding(String(fromLoose), 'ConsoleLogger')).toBe(wired);
    expect(fromStrict).not.toBe(fromLoose);
  });

  it('T04 a relative project is resolved from the bundler root', () => {
    const parent = workspace.tempDir('t04-project-root-');
    const root = path.join(parent, 'pkg');
    workspace.writeFiles(root, {
      'types.ts': TYPES_TEXT,
      'container.ts': CONTAINER_TEXT,
      'tsconfig.app.json': tsconfigText(true, ['*.ts']),
    });
    workspace.writeFiles(parent, { 'tsconfig.app.json': tsconfigText(false, ['pkg/*.ts']) });
    const hooks = workspace.vite('tsconfig.app.json');
    callHook(hooks.plugin, 'configResolved', {}, [{ root, command: 'build' }]);
    const container = path.join(root, 'container.ts');
    workspace.chdir(root);
    const fromRoot = hooks.transform(container);
    workspace.chdir(parent);
    const fromParent = hooks.transform(container);
    expect(fromRoot).toContain('new Maybe(undefined)');
    expect(fromParent).toBe(fromRoot);
  });

  it('T04 a tsconfig with no files and references fails with NEO_PROJECT_REFERENCES_UNSUPPORTED', () => {
    const layout = workspace.tempDir('t04-create-vite-');
    writeCreateVite(layout);
    const hooks = workspace.vite();
    callHook(hooks.plugin, 'configResolved', {}, [{ root: layout, command: 'build' }]);
    workspace.chdir(layout);
    const text = outcome(() => hooks.transform(path.join(layout, 'src/container.ts')));
    expect(text).toContain('NEO_PROJECT_REFERENCES_UNSUPPORTED');
    expect(text).toContain('tsconfig.app.json');
    expect(text).toContain('project');
    expect(text).toContain('Set the plugin option project to "tsconfig.app.json"');
    expect(text).not.toContain('Set the plugin option project to "tsconfig.node.json"');
  });

  it('T04 a tsconfig with no files and no references still builds the container', () => {
    const dir = workspace.tempDir('t04-no-files-');
    workspace.writeFiles(dir, {
      'app.ts': `${NEO}\nclass Dep { constructor() {} }\nexport const c = defineBuilderConfig({ injections: [{ token: Dep }] });\n`,
    });
    // An include that matches nothing (TS18003 is not blocking) gives an empty file list without references.
    const config = workspace.writeTsconfig(dir, {}, { include: ['nothing/**/*.ts'] });
    const hooks = workspace.vite(config);
    const notices: string[] = [];
    const context = { warn: (message: string) => { notices.push(message); } };
    const text = outcome(() => hooks.transform(path.join(dir, 'app.ts'), undefined, context));
    expect(text).toContain('new Dep()');
    expect(text).not.toContain('NEO_PROJECT_REFERENCES_UNSUPPORTED');
    expect(notices).toHaveLength(0);
  });

  it('T04 the references error lists every reference when none lists the file', () => {
    const one = workspace.tempDir('t04-refs-one-');
    writeReferencesOnly(one, ['one']);
    const oneHooks = workspace.vite();
    callHook(oneHooks.plugin, 'configResolved', {}, [{ root: one, command: 'build' }]);
    workspace.chdir(one);
    const oneText = outcome(() => oneHooks.transform(path.join(one, 'container.ts')));
    expect(oneText).toContain('NEO_PROJECT_REFERENCES_UNSUPPORTED');
    expect(oneText).toContain('one/tsconfig.json');
    expect(oneText).toContain('None of them lists');

    const two = workspace.tempDir('t04-refs-two-');
    writeReferencesOnly(two, ['one', 'two']);
    const twoHooks = workspace.vite();
    callHook(twoHooks.plugin, 'configResolved', {}, [{ root: two, command: 'build' }]);
    workspace.chdir(two);
    const twoText = outcome(() => twoHooks.transform(path.join(two, 'container.ts')));
    expect(twoText).toContain('one/tsconfig.json');
    expect(twoText).toContain('two/tsconfig.json');
    expect(twoText).toContain('None of them lists');
  });

  it('T04 webpack takes the root from context', async () => {
    const { loose, app } = strictAndLoose('t04-webpack-');
    workspace.chdir(loose);
    const code = await webpackBundle(app);
    expect(code).toContain('Maybe(void 0)');
  }, 60_000);

  it('T04 rspack takes the root from context', async () => {
    const { loose, app } = strictAndLoose('t04-rspack-');
    workspace.chdir(loose);
    const code = await rspackBundle(app);
    expect(code).toContain('Maybe(void 0)');
  }, 60_000);

  it('T04 esbuild takes the root from absWorkingDir', async () => {
    const { loose, app } = strictAndLoose('t04-esbuild-');
    workspace.chdir(loose);
    const result = await esbuild.build({
      absWorkingDir: app,
      entryPoints: [path.join(app, 'container.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      minify: false,
      logLevel: 'silent',
      alias: { '@djodjonx/neosyringe': RUNTIME },
      plugins: [neoSyringePlugin.esbuild()],
    });
    const code = result.outputFiles.map((file) => file.text).join('\n');
    expect(code).toContain('new Maybe(void 0)');
  }, 60_000);
});

function writeCreateVite(layout: string): void {
  workspace.writeFiles(layout, {
    'tsconfig.json': JSON.stringify({
      files: [],
      references: [{ path: './tsconfig.app.json' }, { path: './tsconfig.node.json' }],
    }),
    'tsconfig.app.json': JSON.stringify({
      compilerOptions: compilerOptions({ strict: true, composite: true }),
      include: ['src'],
    }),
    'tsconfig.node.json': JSON.stringify({
      compilerOptions: compilerOptions({ strict: true, composite: true }),
      include: ['vite.config.ts'],
    }),
    'vite.config.ts': 'export {};\n',
    'src/types.ts': TYPES_TEXT,
    'src/container.ts': CONTAINER_TEXT,
  });
}

function writeReferencesOnly(layout: string, names: readonly string[]): void {
  const files: Record<string, string> = {
    'container.ts': `${NEO}\nexport const container = defineBuilderConfig({ injections: [] });\n`,
    'tsconfig.json': JSON.stringify({
      files: [],
      references: names.map((name) => ({ path: `./${name}` })),
    }),
  };
  for (const name of names) {
    files[`${name}/tsconfig.json`] = JSON.stringify({
      compilerOptions: compilerOptions({ composite: true }),
      include: ['skip.ts'],
    });
    files[`${name}/skip.ts`] = 'export const skip = 1;\n';
  }
  workspace.writeFiles(layout, files);
}

function strictAndLoose(prefix: string): { loose: string; app: string } {
  const root = workspace.tempDir(prefix);
  const loose = path.join(root, 'loose');
  const app = path.join(root, 'app');
  workspace.writeFiles(app, { 'types.ts': TYPES_TEXT, 'container.ts': CONTAINER_TEXT, 'tsconfig.json': tsconfigText(true, ['*.ts']) });
  workspace.writeFiles(loose, { 'tsconfig.json': tsconfigText(false, ['../app/*.ts']) });
  return { loose, app };
}

function tsconfigText(strict: boolean, include: string[]): string {
  return JSON.stringify({ compilerOptions: compilerOptions({ strict }), include });
}

const TYPES_TEXT = [
  'export interface ILogger { log(m: string): string }',
  'export class ConsoleLogger implements ILogger { log(m: string) { return m; } }',
  'export class Maybe { constructor(readonly logger: ILogger | undefined) {} }',
  '',
].join('\n');

const CONTAINER_TEXT = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { ConsoleLogger, Maybe, type ILogger } from './types';",
  'export const container = defineBuilderConfig({ name: \'A\', injections: [',
  '  { token: useInterface<ILogger>(), provider: ConsoleLogger }, { token: Maybe },',
  '] });',
  '',
].join('\n');

function webpackBundle(app: string): Promise<string> {
  const out = path.join(app, 'dist');
  return new Promise((resolve, reject) => {
    const compiler = webpack({
      mode: 'development',
      target: 'node',
      context: app,
      entry: path.join(app, 'container.ts'),
      devtool: false,
      output: { path: out, filename: 'bundle.js', library: { type: 'commonjs2' } },
      resolve: { extensions: ['.ts', '.js'], alias: { '@djodjonx/neosyringe': RUNTIME } },
      module: { rules: [{ test: /\.ts$/, loader: LOADER }] },
      plugins: [neoSyringePlugin.webpack()],
      optimization: { minimize: false },
      infrastructureLogging: { level: 'error' },
    }, (error, stats) => {
      const settle = (): void => {
        if (error) reject(error);
        else if (stats?.hasErrors()) reject(new Error(stats.toString({ all: false, errors: true })));
        else resolve(readFileSync(path.join(out, 'bundle.js'), 'utf8'));
      };
      if (compiler) compiler.close(settle);
      else settle();
    });
  });
}

function rspackBundle(app: string): Promise<string> {
  const out = path.join(app, 'dist');
  return new Promise((resolve, reject) => {
    const compiler = rspack({
      mode: 'development',
      target: 'node',
      context: app,
      entry: path.join(app, 'container.ts'),
      devtool: false,
      output: { path: out, filename: 'bundle.js', library: { type: 'commonjs2' } },
      resolve: { extensions: ['.ts', '.js'], alias: { '@djodjonx/neosyringe': RUNTIME } },
      module: { rules: [{ test: /\.ts$/, loader: LOADER }] },
      plugins: [neoSyringePlugin.rspack()],
      optimization: { minimize: false },
      infrastructureLogging: { level: 'error' },
    });
    compiler.run((error, stats) => {
      const failed = error ?? (stats?.hasErrors() ? new Error(stats.toString({ all: false, errors: true })) : undefined);
      compiler.close(() => {
        if (failed) reject(failed);
        else resolve(readFileSync(path.join(out, 'bundle.js'), 'utf8'));
      });
    });
  });
}
