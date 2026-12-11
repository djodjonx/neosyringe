import { rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';
import { rollup, type InputPluginOption, type OutputOptions } from 'rollup';
import webpack from 'webpack';
import { rspack } from '@rspack/core';
import { createUnplugin } from 'unplugin';
import { createServer, build as viteBuild } from 'vite';
import { TraceMap, eachMapping, originalPositionFor, sourceContentFor } from '@jridgewell/trace-mapping';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import { neoSyringePlugin, type NeoSyringePluginOptions } from '../src/index';

// Topic 07, test 4: a provider that throws is traced back, after minification (Rollup and Vite builds) and in the Vite dev
// transform, to the file and line of the user statement that throws. The provider is local to the container file, imported
// from its own module, or imported from a barrel that re-exports it. For an imported or re-exported provider the stack also
// holds a frame of the generated call, which only the map that the plugin returns for the container can send back to
// `provider: makeBox` in app.ts (without it that frame lands on the generated lines). Everything runs on real bundlers: no
// map is built by hand.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const RUNTIME = path.join(ROOT, 'packages/neosyringe/dist/index.mjs');
const dirs: string[] = [];
let cwdToRestore: string | undefined;

afterEach(async () => {
  await esbuild.stop();
  if (cwdToRestore !== undefined) {
    process.chdir(cwdToRestore);
    cwdToRestore = undefined;
  }
  TSContext.reset();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const LOCAL = 'UNIQUE_LOCAL_BOOM_T07';
const REEXPORTED = 'UNIQUE_REEXPORT_BOOM_T07';

type Where = 'local' | 'imported' | 'reexported' | 'foreign';

const FOREIGN = 'UNIQUE_FOREIGN_BOOM_T07';

interface Fixture {
  dir: string;
  project: string;
  entry: string;
  /** The file and the 1-based line of the statement that throws. */
  throwsAt: { file: string; line: number };
  /** The file and line of `provider: makeBox`, where the generated call of an imported provider must land (dev transform). */
  callsAt: { file: string; line: number };
  /** The file and line of the top-level `container.resolve(Box)`, which the generated class pushes down. */
  resolvesAt: { file: string; line: number };
}

/** A temp project whose container resolves a provider that throws: local, imported from its module, or behind a barrel. */
function fixture(where: Where): Fixture {
  const dir = mkdtempSync(path.join(tmpdir(), 't07-sourcemap-'));
  dirs.push(dir);
  cwdToRestore ??= process.cwd();
  process.chdir(dir);
  const project = path.join(dir, 'tsconfig.json');
  writeFileSync(project, JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: false,
      noLib: true,
      types: [],
      skipLibCheck: true,
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [path.join(ROOT, 'packages/neosyringe/src/index.ts')] },
    },
  }));
  const entry = path.join(dir, 'app.ts');
  if (where === 'foreign') {
    // The factory is written in part.ts and copied into the container of app.ts: the map of app.ts must name part.ts for it.
    writeFileSync(path.join(dir, 'part.ts'), [
      "import { definePartialConfig } from '@djodjonx/neosyringe';",
      'export class Box { value = 1; }',
      'export const part = definePartialConfig({',
      `  injections: [{ token: Box, useFactory: true, dependencies: [], provider: () => { throw new Error('${FOREIGN}'); } }],`,
      '});',
      '',
    ].join('\n'));
    writeFileSync(entry, [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      "import { Box, part } from './part';",
      'export const container = defineBuilderConfig({ extends: [part], injections: [] });',
      'container.resolve(Box);',
      '',
    ].join('\n'));
    return { dir, project, entry, throwsAt: { file: 'part.ts', line: 4 }, callsAt: { file: 'app.ts', line: 3 }, resolvesAt: { file: 'app.ts', line: 4 } };
  }
  if (where !== 'local') {
    writeFileSync(path.join(dir, 'provider.ts'), [
      '// the provider of the container, defined in its own file',
      'export class Box { value = 1; }',
      'export const makeBox = () => {',
      `  throw new Error('${REEXPORTED}');`,
      '};',
      '',
    ].join('\n'));
    const from = where === 'reexported' ? './barrel' : './provider';
    if (where === 'reexported') writeFileSync(path.join(dir, 'barrel.ts'), "export { Box, makeBox } from './provider';\n");
    writeFileSync(entry, [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      `import { Box, makeBox } from '${from}';`,
      'export const container = defineBuilderConfig({',
      '  injections: [{ token: Box, useFactory: true, dependencies: [], provider: makeBox }],',
      '});',
      'container.resolve(Box);',
      '',
    ].join('\n'));
    return { dir, project, entry, throwsAt: { file: 'provider.ts', line: 4 }, callsAt: { file: 'app.ts', line: 4 }, resolvesAt: { file: 'app.ts', line: 6 } };
  }
  writeFileSync(entry, [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'class Box { value = 1; }',
    'export const container = defineBuilderConfig({',
    '  injections: [{',
    '    token: Box,',
    '    useFactory: true,',
    '    dependencies: [],',
    `    provider: () => { throw new Error('${LOCAL}'); },`,
    '  }],',
    '});',
    'container.resolve(Box);',
    '',
  ].join('\n'));
  return { dir, project, entry, throwsAt: { file: 'app.ts', line: 8 }, callsAt: { file: 'app.ts', line: 8 }, resolvesAt: { file: 'app.ts', line: 11 } };
}

interface Built {
  code: string;
  map: string;
  /** The text of the `.map` file the bundler emitted beside the chunk. Absent when it emitted none. */
  mapFile?: string;
  /** The map object of the chunk as a later plugin or a caller of the JS API gets it (`chunk.map`). */
  sourceMap: { toString(): string; toUrl(): string };
}

type SourcemapMode = true | 'hidden' | 'inline';

/**
 * Writes `code` next to the project and runs it in a Node process of its own, so that the positions of the stack are those of the
 * bundle (an in-process import goes through the test runner, which wraps line 1 of the module). Returns what Node printed.
 */
function thrownBy(dir: string, code: string, marker: string): { stack: string; bundle: string } {
  const bundle = path.join(dir, 'bundle.mjs');
  // The map is read by this test, not by the runtime: a Vite build appends a `sourceMappingURL` comment, a hidden Rollup map does not.
  writeFileSync(bundle, code.replace(/\n?\/\/# sourceMappingURL=.*$/m, ''));
  const env = { ...process.env };
  delete env.FORCE_COLOR;
  env.NO_COLOR = '1';
  const ran = spawnSync(process.execPath, [bundle], { cwd: dir, encoding: 'utf8', env });
  expect(ran.status).not.toBe(0);
  expect(ran.stderr).toContain(marker);
  return { stack: ran.stderr, bundle };
}

/** The original `{ file, line }` of every frame of the stack that is inside `bundle`, read through its map. */
function originalFrames(stack: string, bundle: string, map: string): { file: string; line: number }[] {
  const tracer = new TraceMap(map);
  const markers = [bundle, pathToFileURL(bundle).href].map((value) => value.replace(/\\/g, '/'));
  return stack.split('\n').flatMap((frame) => {
    const normalized = frame.replace(/\\/g, '/');
    if (!markers.some((marker) => normalized.includes(marker))) return [];
    const match = [...normalized.matchAll(/:(\d+):(\d+)/g)].pop();
    if (!match) return [];
    const original = originalPositionFor(tracer, { line: Number(match[1]), column: Number(match[2]) - 1 });
    return original.source === null || original.line === null
      ? []
      : [{ file: path.basename(original.source), line: original.line }];
  });
}

/** The plugins of a Rollup build of a fixture: resolve, the plugin under test, the TypeScript strip, and optionally a minify. */
function rollupPlugins(project: string, minify: boolean): InputPluginOption[] {
  const plugins: InputPluginOption[] = [
    {
      name: 'resolve-neo',
      resolveId(source, importer) {
        if (source === '@djodjonx/neosyringe') return RUNTIME;
        if (importer === undefined || !source.startsWith('./')) return null;
        const file = path.join(path.dirname(importer), `${source}.ts`);
        return existsSync(file) ? file : null;
      },
    },
    neoSyringePlugin.rollup({ project }),
    {
      name: 'strip-ts',
      async transform(text, id) {
        if (!id.endsWith('.ts')) return null;
        const out = await esbuild.transform(text, { loader: 'ts', target: 'es2022', format: 'esm', sourcemap: true, sourcefile: id });
        return { code: out.code, map: out.map };
      },
    },
  ];
  if (minify) {
    plugins.push({
      // The map of this step is chained by Rollup into the map of the chunk.
      name: 'minify',
      async renderChunk(code) {
        const out = await esbuild.transform(code, { minify: true, target: 'es2022', format: 'esm', sourcemap: true });
        return { code: out.code, map: out.map };
      },
    });
  }
  return plugins;
}

/** One chunk of a build: its text, the JSON of its map, and the text of the `.map` file the bundler wrote under the name the chunk gives it. */
interface BuiltChunk extends Built {
  fileName: string;
}

/** Every chunk of a Rollup build of `input`, in the order Rollup gives them. */
async function rollupChunks(project: string, input: string, output: OutputOptions, minify = false): Promise<BuiltChunk[]> {
  const build = await rollup({ input, plugins: rollupPlugins(project, minify), onwarn() {} });
  try {
    const generated = await build.generate({ format: 'esm', ...output });
    return generated.output.flatMap((item) => {
      if (item.type !== 'chunk' || !item.map) return [];
      return [{ fileName: item.fileName, code: item.code, map: JSON.stringify(item.map), mapFile: mapFileOf(generated.output, item), sourceMap: item.map }];
    });
  } finally {
    await build.close();
  }
}

/** The text of the `.map` asset a chunk names (`chunk.sourcemapFileName`, which `output.sourcemapFileNames` changes), if the build wrote one. */
function mapFileOf(outputs: readonly { type: string; fileName: string }[], chunk: { fileName: string; sourcemapFileName?: string | null }): string | undefined {
  const name = chunk.sourcemapFileName ?? `${chunk.fileName}.map`;
  const file = outputs.find((item) => item.fileName === name);
  return file && file.type === 'asset' && 'source' in file ? String(file.source) : undefined;
}

async function rollupMinified(fixtureValue: Fixture, sourcemap: SourcemapMode = 'hidden', output: OutputOptions = {}): Promise<Built> {
  const chunks = await rollupChunks(fixtureValue.project, fixtureValue.entry, { sourcemap, ...output }, true);
  const chunk = chunks[0];
  if (!chunk) throw new Error('the chunk or its map is absent');
  return { code: chunk.code, map: chunk.map, mapFile: chunk.mapFile, sourceMap: chunk.sourceMap };
}

/** The output option that names the `.map` file: Rollup and the bundler under Vite take the same one. */
interface MapNames {
  sourcemapFileNames?: string;
}

async function viteMinified(fixtureValue: Fixture, output: MapNames = {}): Promise<Built> {
  const result = await viteBuild({
    root: fixtureValue.dir,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: { '@djodjonx/neosyringe': RUNTIME } },
    plugins: [neoSyringePlugin.vite({ project: fixtureValue.project })],
    build: {
      write: false,
      minify: 'esbuild',
      sourcemap: true,
      target: 'es2022',
      // An application build, not `lib`: a library build in the `es` format keeps its whitespace.
      rollupOptions: { input: fixtureValue.entry, output: { format: 'es', entryFileNames: 'bundle.mjs', ...output } },
    },
  });
  const outputs = Array.isArray(result) ? result.flatMap((item) => ('output' in item ? item.output : [])) : 'output' in result ? result.output : [];
  const chunk = outputs.find((item) => item.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk' || !chunk.map) throw new Error('the Vite chunk or its map is absent');
  return { code: chunk.code, map: JSON.stringify(chunk.map), mapFile: mapFileOf(outputs, chunk), sourceMap: chunk.map };
}

/** esbuild keeps every source of a transform map itself: its build is not folded and needs no restore. */
async function esbuildMinified(fixtureValue: Fixture): Promise<Built> {
  const result = await esbuild.build({
    entryPoints: [fixtureValue.entry],
    bundle: true,
    write: false,
    outfile: path.join(fixtureValue.dir, 'bundle.mjs'),
    format: 'esm',
    platform: 'node',
    minify: true,
    target: 'es2022',
    sourcemap: 'external',
    alias: { '@djodjonx/neosyringe': RUNTIME },
    plugins: [neoSyringePlugin.esbuild({ project: fixtureValue.project })],
    logLevel: 'silent',
  });
  const code = result.outputFiles.find((file) => file.path.endsWith('bundle.mjs'));
  const map = result.outputFiles.find((file) => file.path.endsWith('bundle.mjs.map'));
  if (!code || !map) throw new Error('the esbuild output or its map is absent');
  return { code: code.text, map: map.text, sourceMap: { toString: () => map.text, toUrl: () => '' } };
}

interface WebpackBuildOptions {
  minimize?: boolean;
  devtool?: webpack.Configuration['devtool'];
  plugins?: webpack.Configuration['plugins'];
  /** Directory under the fixture. Two builds of one fixture must not share it. */
  outDir?: string;
}

async function webpackMinified(fixtureValue: Fixture, options: WebpackBuildOptions = {}): Promise<Built> {
  const minimize = options.minimize ?? true;
  const devtool = options.devtool === undefined ? 'source-map' : options.devtool;
  const plugins = options.plugins ?? [neoSyringePlugin.webpack({ project: fixtureValue.project })];
  const out = path.join(fixtureValue.dir, options.outDir ?? 'dist');
  await new Promise<void>((resolve, reject) => {
    const compiler: webpack.Compiler | null = webpack({
      mode: minimize ? 'production' : 'development',
      target: 'node',
      context: fixtureValue.dir,
      entry: fixtureValue.entry,
      devtool,
      optimization: { minimize },
      output: { path: out, filename: 'bundle.js' },
      resolve: { extensions: ['.ts', '.js'], alias: { '@djodjonx/neosyringe': RUNTIME } },
      module: { rules: [{ test: /\.ts$/, loader: path.join(ROOT, 'packages/unplugin/tests/helpers/ts-loader-with-map.cjs') }] },
      plugins,
      infrastructureLogging: { level: 'error' },
      stats: 'none',
    }, (error, stats) => {
      const settle = (): void => {
        if (error) reject(error);
        else if (stats?.hasErrors()) reject(new Error(stats.toString({ all: false, errors: true })));
        else resolve();
      };
      if (compiler) compiler.close(settle);
      else settle();
    });
  });
  const code = readFileSync(path.join(out, 'bundle.js'), 'utf8');
  if (!devtool) return { code, map: '', sourceMap: { toString: () => '', toUrl: () => '' } };
  const map = readFileSync(path.join(out, 'bundle.js.map'), 'utf8');
  return { code, map, sourceMap: { toString: () => map, toUrl: () => '' } };
}

/** Rspack has no callback form that leaves the compiler open: `rspack(config)`, then `run`, then `close`. */
async function rspackMinified(fixtureValue: Fixture): Promise<Built> {
  const out = path.join(fixtureValue.dir, 'dist-rspack');
  await new Promise<void>((resolve, reject) => {
    const compiler = rspack({
      mode: 'production',
      target: 'node',
      context: fixtureValue.dir,
      entry: fixtureValue.entry,
      devtool: 'source-map',
      output: { path: out, filename: 'bundle.js' },
      resolve: { extensions: ['.ts', '.js'], alias: { '@djodjonx/neosyringe': RUNTIME } },
      module: { rules: [{ test: /\.ts$/, loader: path.join(ROOT, 'packages/unplugin/tests/helpers/ts-loader-with-map.cjs') }] },
      plugins: [neoSyringePlugin.rspack({ project: fixtureValue.project })],
      infrastructureLogging: { level: 'error' },
    });
    compiler.run((error, stats) => {
      const failed = error ?? (stats?.hasErrors() ? new Error(stats.toString({ all: false, errors: true })) : undefined);
      compiler.close(() => {
        if (failed) reject(failed);
        else resolve();
      });
    });
  });
  const code = readFileSync(path.join(out, 'bundle.js'), 'utf8');
  const map = readFileSync(path.join(out, 'bundle.js.map'), 'utf8');
  return { code, map, sourceMap: { toString: () => map, toUrl: () => '' } };
}

/** Mappings of `plain.ts` inside a bundle map: original line, column and name, plus the embedded source text. Paths use `/`. */
function plainMappings(mapText: string): { segments: { line: number; column: number; name: string | null }[]; content: string | null } {
  const tracer = new TraceMap(mapText);
  const segments: { line: number; column: number; name: string | null }[] = [];
  let content: string | null = null;
  eachMapping(tracer, (mapping) => {
    if (mapping.source === null || mapping.originalLine === null) return;
    const source = mapping.source.replace(/\\/g, '/');
    if (!source.endsWith('/plain.ts')) return;
    segments.push({ line: mapping.originalLine, column: mapping.originalColumn, name: mapping.name });
    content ??= sourceContentFor(tracer, mapping.source);
  });
  return { segments, content };
}

describe('T07 test 4: source maps after minification and in the Vite dev transform', () => {
  it('rollup build minified (esbuild renderChunk, chained map): thrown stack maps to the user statement file:line', async () => {
    const f = fixture('local');
    const built = await rollupMinified(f);
    expect(built.code.split('\n').length).toBeLessThan(8);
    const { stack, bundle } = thrownBy(f.dir, built.code, LOCAL);
    expect(originalFrames(stack, bundle, built.map)).toContainEqual(f.throwsAt);
  }, 60_000);

  it('vite build (minify esbuild, sourcemap true): thrown stack maps to the user statement file:line', async () => {
    const f = fixture('local');
    const built = await viteMinified(f);
    expect(built.code.split('\n').length).toBeLessThan(8);
    const { stack, bundle } = thrownBy(f.dir, built.code, LOCAL);
    expect(originalFrames(stack, bundle, built.map)).toContainEqual(f.throwsAt);
  }, 60_000);

  it.each([true, false])('webpack build (minimize %s, source-map): thrown stack maps to the user statement file:line', async (minimize) => {
    const f = fixture('local');
    const built = await webpackMinified(f, { minimize });
    if (minimize) expect(built.code.split('\n').length).toBeLessThan(8);
    // The container was rewritten. Without that rewrite the original lines already map, so a missing loader would stay green.
    expect(built.code).not.toContain('defineBuilderConfig');
    const { stack, bundle } = thrownBy(f.dir, built.code, LOCAL);
    const frames = originalFrames(stack, bundle, built.map);
    expect(frames).toContainEqual(f.throwsAt);
    expect(frames).toContainEqual(f.resolvesAt);
  }, 60_000);

  it('rspack build minified (source-map): thrown stack maps to the user statement file:line', async () => {
    const f = fixture('local');
    const built = await rspackMinified(f);
    expect(built.code.split('\n').length).toBeLessThan(8);
    expect(built.code).not.toContain('defineBuilderConfig');
    const { stack, bundle } = thrownBy(f.dir, built.code, LOCAL);
    const frames = originalFrames(stack, bundle, built.map);
    expect(frames).toContainEqual(f.throwsAt);
    expect(frames).toContainEqual(f.resolvesAt);
  }, 60_000);

  it('webpack build of a factory copied from another file maps the throw to that file:line', async () => {
    const f = fixture('foreign');
    const built = await webpackMinified(f);
    expect(built.code).not.toContain('defineBuilderConfig');
    const { stack, bundle } = thrownBy(f.dir, built.code, FOREIGN);
    expect(originalFrames(stack, bundle, built.map)).toContainEqual(f.throwsAt);
  }, 60_000);

  it('webpack build keeps the map of a file the plugin does not change', async () => {
    const f = fixture('local');
    writeFileSync(path.join(f.dir, 'util.ts'), 'export const helper = (n: number) => n + 1;\n');
    writeFileSync(path.join(f.dir, 'plain.ts'), "import { helper } from './util';\nexport const value = helper(1);\n");
    writeFileSync(f.entry, `import { value } from './plain';\n${readFileSync(f.entry, 'utf8')}export const used = value;\n`);
    const withPlugin = await webpackMinified(f, { minimize: false, outDir: 'dist-plugin' });
    const withoutPlugin = await webpackMinified(f, { minimize: false, plugins: [], outDir: 'dist-bare' });
    const bare = plainMappings(withoutPlugin.map);
    expect(bare.segments.length).toBeGreaterThan(0);
    expect(plainMappings(withPlugin.map)).toEqual(bare);
  }, 60_000);

  it('webpack build reports NEO_CONFIG_UNSUPPORTED when analysis rejects the container', async () => {
    const f = fixture('local');
    // A computed call is a marker the analyzer refuses while the file is transformed. The loader must give that throw to webpack.
    writeFileSync(f.entry, [
      "import * as neo from '@djodjonx/neosyringe';",
      "const name = 'defineBuilderConfig';",
      'export const container = neo[name]({ injections: [] });',
      '',
    ].join('\n'));
    await expect(webpackMinified(f, { minimize: false })).rejects.toThrow(/NEO_CONFIG_UNSUPPORTED: non-analysable config form/);
  }, 60_000);

  it('webpack build without source maps emits the same bundle as the unplugin transform loader', async () => {
    const f = fixture('local');
    // `raw` with the vite framework keeps the transform hook, so unplugin's own loader runs it.
    const referencePlugin = createUnplugin((options: NeoSyringePluginOptions | undefined) => neoSyringePlugin.raw(options, { framework: 'vite', versions: {} })).webpack({ project: f.project });
    const ours = await webpackMinified(f, { devtool: false, outDir: 'dist-ours' });
    const reference = await webpackMinified(f, { devtool: false, plugins: [referencePlugin], outDir: 'dist-reference' });
    expect(ours.code).toBe(reference.code);
  }, 60_000);

  it('esbuild build minified (external map): thrown stack maps to the user statement file:line', async () => {
    const f = fixture('local');
    const built = await esbuildMinified(f);
    expect(built.code.split('\n').length).toBeLessThan(8);
    const { stack, bundle } = thrownBy(f.dir, built.code, LOCAL);
    expect(originalFrames(stack, bundle, built.map)).toContainEqual(f.throwsAt);
  }, 60_000);

  it('vite dev transformRequest in middleware mode maps the transformed container back to its statement', async () => {
    const f = fixture('local');
    const server = await createServer({
      root: f.dir,
      configFile: false,
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
      resolve: { alias: { '@djodjonx/neosyringe': RUNTIME } },
      plugins: [neoSyringePlugin.vite({ project: f.project })],
    });
    try {
      const result = await server.transformRequest('/app.ts');
      if (!result || !result.map) throw new Error('the dev transform has no map');
      const at = result.code.indexOf(LOCAL);
      expect(at).toBeGreaterThan(-1);
      const before = result.code.slice(0, at).split('\n');
      const original = originalPositionFor(new TraceMap(JSON.stringify(result.map)), {
        line: before.length,
        column: (before[before.length - 1] ?? '').length,
      });
      expect(original.source === null ? null : path.basename(original.source)).toBe('app.ts');
      expect(original.line).toBe(f.throwsAt.line);
    } finally {
      await server.close();
    }
  }, 60_000);

  it.each(['imported', 'reexported'] as const)('a provider %s from another module keeps both positions, in a minified rollup build and a minified vite build', async (where) => {
    const f = fixture(where);
    for (const built of [await rollupMinified(f), await viteMinified(f)]) {
      const { stack, bundle } = thrownBy(f.dir, built.code, REEXPORTED);
      const frames = originalFrames(stack, bundle, built.map);
      // The throw sits in provider.ts, which the plugin never edits: its position comes from the bundler's own map.
      expect(frames).toContainEqual(f.throwsAt);
      // The top-level `container.resolve(Box)` sits after the generated class: only the map the plugin returns for app.ts
      // sends it back to its line (without it the line is the one of the generated code, a few hundred lines further).
      expect(frames).toContainEqual(f.resolvesAt);
    }
  }, 60_000);

  it.each(['imported', 'reexported'] as const)('vite dev transform of a provider %s from another module maps the generated call to `provider: makeBox`', async (where) => {
    const f = fixture(where);
    const server = await createServer({
      root: f.dir,
      configFile: false,
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
      resolve: { alias: { '@djodjonx/neosyringe': RUNTIME } },
      plugins: [neoSyringePlugin.vite({ project: f.project })],
    });
    try {
      const result = await server.transformRequest('/app.ts');
      if (!result || !result.map) throw new Error('the dev transform has no map');
      const tracer = new TraceMap(JSON.stringify(result.map));
      const originalOf = (needle: string) => {
        // The last occurrence: the first `makeBox` is the import line, the last one is the generated call of the provider.
        const at = result.code.lastIndexOf(needle);
        expect(at, needle).toBeGreaterThan(-1);
        const before = result.code.slice(0, at).split('\n');
        const original = originalPositionFor(tracer, { line: before.length, column: (before[before.length - 1] ?? '').length });
        return { file: original.source === null ? null : path.basename(original.source), line: original.line };
      };
      expect(originalOf('makeBox')).toEqual(f.callsAt);
      expect(originalOf('container.resolve')).toEqual(f.resolvesAt);
    } finally {
      await server.close();
    }
  }, 60_000);

  it.each([true, 'hidden'] as const)('T07-foreign a stack frame of a statement written in another source maps to that file after minification: rollup (sourcemap %s) and vite build', async (sourcemap) => {
    const f = fixture('foreign');
    const rollupBuilt = await rollupMinified(f, sourcemap);
    const viteBuilt = await viteMinified(f);
    for (const built of [rollupBuilt, viteBuilt]) {
      const { stack, bundle } = thrownBy(f.dir, built.code, FOREIGN);
      const frames = originalFrames(stack, bundle, built.map);
      // The factory is written in part.ts: the plugin copied it into app.ts and the bundler chained the map of that copy.
      expect(frames).toContainEqual(f.throwsAt);
      // The statement of app.ts after the generated class still maps to its own line.
      expect(frames).toContainEqual(f.resolvesAt);
      // The file the bundler wrote beside the chunk says the same as the map of the chunk.
      expect(built.mapFile).toBe(built.map);
    }
  }, 60_000);

  it.each(['rollup', 'vite'] as const)('T07-foreign-names %s with output.sourcemapFileNames: the .map file under the name the chunk gives is the map of the chunk and maps the stack to part.ts', async (bundler) => {
    const f = fixture('foreign');
    const output: MapNames = { sourcemapFileNames: 'maps/[name].js.map' };
    const built = bundler === 'rollup' ? await rollupMinified(f, true, output) : await viteMinified(f, output);
    expect(built.mapFile, 'the .map file is under the name of the chunk').toBeDefined();
    expect(built.mapFile).toBe(built.map);
    const { stack, bundle } = thrownBy(f.dir, built.code, FOREIGN);
    expect(originalFrames(stack, bundle, built.mapFile ?? '')).toContainEqual(f.throwsAt);
  }, 60_000);

  it.each(['rollup', 'vite'] as const)('T07-foreign-shape %s: the restored chunk.map keeps toString() and toUrl(), which give the restored map', async (bundler) => {
    const f = fixture('foreign');
    const built = bundler === 'rollup' ? await rollupMinified(f, true) : await viteMinified(f);
    expect(JSON.parse(built.map).sources.map((source: string) => path.basename(source))).toContain('part.ts');
    // A later plugin's generateBundle, or a caller of the JS API, writes the map through these two methods.
    expect(built.sourceMap.toString()).toBe(built.map);
    const url = built.sourceMap.toUrl();
    expect(url.startsWith('data:application/json;charset=utf-8;base64,')).toBe(true);
    expect(Buffer.from(url.slice(url.indexOf('base64,') + 'base64,'.length), 'base64').toString('utf8')).toBe(built.map);
  }, 60_000);

  it('T07-foreign-split a rollup build with a dynamic import: the container chunk and the chunk that holds part.ts each map the statement to part.ts:4 and each .map file is the map of its chunk', async () => {
    const f = fixture('foreign');
    const main = path.join(f.dir, 'main.ts');
    // part.ts is imported by the entry and by the container: Rollup puts it in a chunk shared with the entry (`main2.js`), and the
    // container app.ts, loaded later, is in its own chunk.
    writeFileSync(main, ["import { part } from './part';", "export const loaded = [part, () => import('./app')];", ''].join('\n'));
    const chunks = await rollupChunks(f.project, main, { sourcemap: true, chunkFileNames: '[name].js' });
    expect(chunks.map((chunk) => chunk.fileName).sort()).toEqual(['app.js', 'main.js', 'main2.js']);
    const holding = chunks.filter((chunk) => chunk.code.includes(FOREIGN)).map((chunk) => chunk.fileName).sort();
    expect(holding, 'the chunks that hold the statement').toEqual(['app.js', 'main2.js']);
    for (const chunk of chunks) {
      expect(chunk.mapFile, `${chunk.fileName}.map`).toBe(chunk.map);
      const at = chunk.code.indexOf(FOREIGN);
      if (at < 0) continue;
      const before = chunk.code.slice(0, at).split('\n');
      const original = originalPositionFor(new TraceMap(chunk.map), { line: before.length, column: (before[before.length - 1] ?? '').length });
      expect({ chunk: chunk.fileName, file: original.source === null ? null : path.basename(original.source), line: original.line }).toEqual({ chunk: chunk.fileName, file: f.throwsAt.file, line: f.throwsAt.line });
    }
  }, 60_000);

  it('T07-foreign-inline a rollup build with sourcemap inline: the comment at the end of the chunk is the map of the chunk, and maps the stack to part.ts:4', async () => {
    const f = fixture('foreign');
    const built = await rollupMinified(f, 'inline');
    expect(built.mapFile, 'an inline map writes no .map file').toBeUndefined();
    const inline = /\/\/# sourceMappingURL=data:application\/json;charset=utf-8;base64,([A-Za-z0-9+/=]+)/.exec(built.code)?.[1];
    expect(inline, 'the chunk ends with an inline map').toBeDefined();
    const text = Buffer.from(inline ?? '', 'base64').toString('utf8');
    expect(text).toBe(built.map);
    const { stack, bundle } = thrownBy(f.dir, built.code, FOREIGN);
    expect(originalFrames(stack, bundle, text)).toContainEqual(f.throwsAt);
  }, 60_000);

  it('T07-foreign-dev vite dev transform of a factory written in another source maps its statement to that file and line', async () => {
    const f = fixture('foreign');
    const server = await createServer({
      root: f.dir,
      configFile: false,
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
      resolve: { alias: { '@djodjonx/neosyringe': RUNTIME } },
      plugins: [neoSyringePlugin.vite({ project: f.project })],
    });
    try {
      const result = await server.transformRequest('/app.ts');
      if (!result || !result.map) throw new Error('the dev transform has no map');
      const at = result.code.indexOf(FOREIGN);
      expect(at).toBeGreaterThan(-1);
      const before = result.code.slice(0, at).split('\n');
      const original = originalPositionFor(new TraceMap(JSON.stringify(result.map)), {
        line: before.length,
        column: (before[before.length - 1] ?? '').length,
      });
      expect({ file: original.source === null ? null : path.basename(original.source), line: original.line }).toEqual(f.throwsAt);
    } finally {
      await server.close();
    }
  }, 60_000);

  it('T07-foreign-esbuild an esbuild build is not folded: a frame of a statement written in another source maps to that file', async () => {
    const f = fixture('foreign');
    const built = await esbuildMinified(f);
    const { stack, bundle } = thrownBy(f.dir, built.code, FOREIGN);
    expect(originalFrames(stack, bundle, built.map)).toContainEqual(f.throwsAt);
    expect(JSON.parse(built.map).sources.map((source: string) => path.basename(source))).toContain('part.ts');
  }, 60_000);
});
