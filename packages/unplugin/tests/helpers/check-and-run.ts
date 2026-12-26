import { mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { rspack } from '@rspack/core';
import * as esbuild from 'esbuild';
import { rolldown } from 'rolldown';
import { rollup, type Plugin } from 'rollup';
import esbuildTs from 'rollup-plugin-esbuild';
import { build as viteBuild } from 'vite';
import { Analyzer, formatDiagnostic, toActionableDiagnostic } from '@djodjonx/neosyringe-core/analyzer';
import * as ts from 'typescript';
import webpack from 'webpack';
import { neoSyringePlugin } from '../../src/index';
import { Workspace, repoRoot } from './session-harness';

/**
 * One project on disk, read by the check and built by a real bundler, then run: a test compares what the two say. The caller releases
 * `workspace` after each test. Needs `pnpm build` (core and neosyringe).
 */

export const workspace = new Workspace();

/** Read once, from the folder of the run: `bundle` leaves the process in the project it built. */
const ROOT = repoRoot();

export interface Package {
  /** What follows the name in its package.json. */
  manifest?: Record<string, unknown>;
  /** The packages linked into its node_modules, besides neosyringe. */
  links?: readonly string[];
  files: Record<string, string>;
}

const COMPILER = { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [] };

function link(target: string, at: string): void {
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(target, at, 'junction');
}

/** `app` and its packages, linked as pnpm links them: each package has its own node_modules. */
export function monorepo(app: Record<string, string>, packages: Record<string, Package>): string {
  const root = workspace.tempDir('neosyringe-workspace-source-');
  const neosyringe = path.join(ROOT, 'packages/neosyringe');
  const folderOf = (name: string): string => path.join(root, 'packages', name.replace('@acme/', ''));
  const installed = (folder: string, links: readonly string[]): void => {
    link(neosyringe, path.join(folder, 'node_modules/@djodjonx/neosyringe'));
    for (const name of links) link(folderOf(name), path.join(folder, 'node_modules', name));
  };
  for (const [name, { manifest, links, files }] of Object.entries(packages)) {
    workspace.writeFiles(folderOf(name), {
      'package.json': JSON.stringify({ name, private: true, type: 'module', exports: './src/index.ts', ...manifest }),
      ...files,
    });
    installed(folderOf(name), links ?? []);
  }
  const folder = path.join(root, 'app');
  workspace.writeFiles(folder, {
    'package.json': JSON.stringify({ name: '@acme/app', private: true, type: 'module' }),
    'tsconfig.json': JSON.stringify({ compilerOptions: COMPILER, include: ['src'] }),
    ...app,
  });
  installed(folder, Object.keys(packages));
  return folder;
}

export type Bundler = 'esbuild' | 'vite' | 'rollup' | 'rolldown' | 'webpack' | 'rspack';

export interface BundleOptions {
  /** `preserveSymlinks: true` or `resolve.symlinks: false`: the bundler reads a linked package at the path of its link. */
  keepsLinks?: boolean;
}

/** Rollup has no resolution of packages of its own: the file a package's `exports` name, by its link or by its real path. */
function packagesOf(folder: string, keepsLinks: boolean): Plugin {
  return {
    name: 'packages-of-the-project',
    resolveId(source) {
      if (source.startsWith('.') || path.isAbsolute(source)) return null;
      const installed = path.join(folder, 'node_modules', source);
      const manifest = JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8')) as { exports: string | Record<string, unknown> };
      const main = typeof manifest.exports === 'string' ? manifest.exports : (manifest.exports['.'] as { import: string }).import;
      const file = path.join(installed, main);
      return keepsLinks ? file : realpathSync(file);
    },
  };
}

/** webpack and Rspack take the same configuration, and give a module that exports what the entry does. */
function compilerConfig(folder: string, entry: string, keepsLinks: boolean) {
  return {
    mode: 'development' as const,
    target: 'node' as const,
    context: folder,
    entry,
    devtool: false as const,
    output: { path: path.join(folder, 'dist'), filename: 'bundle.mjs', module: true, library: { type: 'module' } },
    resolve: { extensions: ['.ts', '.js'], symlinks: !keepsLinks },
    module: { rules: [{ test: /\.ts$/, loader: path.join(ROOT, 'packages/unplugin/tests/helpers/ts-loader-with-map.cjs') }] },
    optimization: { minimize: false },
    infrastructureLogging: { level: 'error' as const },
  };
}

interface Stats {
  hasErrors(): boolean;
  toString(options: { all: false; errors: true }): string;
}

function ran(compiler: { run(done: (error: Error | null, stats?: Stats) => void): void; close(done: () => void): void }, folder: string): Promise<string> {
  return new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      const failed = error ?? (stats?.hasErrors() ? new Error(stats.toString({ all: false, errors: true })) : undefined);
      compiler.close(() => {
        if (failed) reject(failed);
        else resolve(readFileSync(path.join(folder, 'dist/bundle.mjs'), 'utf8'));
      });
    });
  });
}

export async function bundle(folder: string, bundler: Bundler, { keepsLinks = false }: BundleOptions = {}): Promise<string> {
  const entry = path.join(folder, 'src/main.ts');
  const options = { project: path.join(folder, 'tsconfig.json') };
  workspace.chdir(folder);
  if (bundler === 'esbuild') {
    const built = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent', preserveSymlinks: keepsLinks, plugins: [neoSyringePlugin.esbuild(options)] });
    return built.outputFiles[0].text;
  }
  if (bundler === 'rollup') {
    const built = await rollup({ input: entry, preserveSymlinks: keepsLinks, plugins: [neoSyringePlugin.rollup(options), packagesOf(folder, keepsLinks), esbuildTs({ tsconfig: false, exclude: [] })] });
    try {
      return (await built.generate({ format: 'esm' })).output[0].code;
    } finally {
      await built.close();
    }
  }
  if (bundler === 'rolldown') {
    const built = await rolldown({ input: entry, platform: 'node', resolve: { symlinks: !keepsLinks }, plugins: [neoSyringePlugin.rolldown(options)] });
    try {
      return (await built.generate({ format: 'esm' })).output[0].code;
    } finally {
      await built.close();
    }
  }
  if (bundler === 'webpack') return ran(webpack({ ...compilerConfig(folder, entry, keepsLinks), plugins: [neoSyringePlugin.webpack(options)] }), folder);
  if (bundler === 'rspack') return ran(rspack({ ...compilerConfig(folder, entry, keepsLinks), plugins: [neoSyringePlugin.rspack(options)] }), folder);
  const built = await viteBuild({ root: folder, configFile: false, logLevel: 'silent', resolve: { preserveSymlinks: keepsLinks }, plugins: [neoSyringePlugin.vite(options)], build: { ssr: entry, write: false, minify: false } });
  const output = Array.isArray(built) ? built[0].output : 'output' in built ? built.output : [];
  const [chunk] = output;
  if (chunk?.type !== 'chunk') throw new Error('no chunk');
  return chunk.code;
}

/** What the bundle exports as `answer`, or the text of what went wrong: the assertion then shows it. */
export async function answerOf(folder: string, bundler: Bundler, options: BundleOptions = {}): Promise<unknown> {
  try {
    const code = await bundle(folder, bundler, options);
    const loaded = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as { answer: unknown };
    return loaded.answer;
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** What `neosyringe-check` reports: the same program and the same analysis, as text. */
export function checkOf(folder: string, options: ts.CompilerOptions = {}): string[] {
  const config = path.join(folder, 'tsconfig.json');
  const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config, ts.sys, folder, options, config);
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  return new Analyzer(program, { root: folder, validation: 'strict' }).extractAllErrors().map((error) => formatDiagnostic(toActionableDiagnostic(error, { root: folder })));
}
