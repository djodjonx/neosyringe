#!/usr/bin/env node
// esbuild watch files bench. What one real bundler build of n classes in n files (one container that registers all of them) costs:
// wall time, peak RSS and, for esbuild, the sum of the `watchFiles` that the `onLoad` results return. The adapter of `unplugin` 2
// returns one shared list from every `onLoad`, so that sum grows as (n + 1)^2; `unplugin` 3 returns one list per module.
//
//   node tests/bench/esbuild-watch-files.mjs [--bundler esbuild|webpack|rspack] [--sizes 500,2000,5000]
//
// Build first (`pnpm build`): the bench reads `packages/unplugin/dist`. Every size is its own child process, so the peak RSS
// (`process.resourceUsage().maxRSS`, kilobytes) is the one of that build alone. No NODE_OPTIONS is set: a build that needs a
// larger heap fails, and says so. For esbuild the script ends with the acceptance lines (sum below 4 x 2001 at 2000, peak RSS
// below 1 GB at 5000) and exits 1 when one fails; webpack and rspack are reported, never judged.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const pluginDist = path.join(repoRoot, 'packages/unplugin/dist/index.cjs');
const runtime = path.join(repoRoot, 'packages/neosyringe/dist/index.mjs');
const runtimeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const tsLoader = path.join(repoRoot, 'tests/e2e/helpers/esbuild-ts-loader.cjs');
const require = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));

const SUM_BOUND_AT_2000 = 4 * 2001;
const RSS_BOUND_AT_5000 = 1024 ** 3;

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

/** n classes in n files and one container that registers them all. */
function generate(n) {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-watch-bench-'));
  const src = path.join(root, 'src');
  mkdirSync(src, { recursive: true });
  writeFileSync(
    path.join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        skipLibCheck: true,
        types: [],
        noEmit: true,
        paths: { '@djodjonx/neosyringe': [runtimeTypes] },
      },
      include: ['src'],
    }),
  );
  const imports = [];
  const tokens = [];
  for (let i = 0; i < n; i += 1) {
    writeFileSync(path.join(src, `dep${i}.ts`), `export class Dep${i} { constructor() {} }\n`);
    imports.push(`import { Dep${i} } from './dep${i}';`);
    tokens.push(`{ token: Dep${i} }`);
  }
  writeFileSync(
    path.join(src, 'app.ts'),
    ["import { defineBuilderConfig } from '@djodjonx/neosyringe';", ...imports, `export const container = defineBuilderConfig({ injections: [${tokens.join(', ')}] });`, ''].join('\n'),
  );
  return root;
}

async function buildEsbuild(root) {
  const esbuild = require('esbuild');
  const { neoSyringePlugin } = require(pluginDist);
  let sum = 0;
  const real = neoSyringePlugin.esbuild({ project: path.join(root, 'tsconfig.json') });
  const counter = {
    name: 'watch-files-counter',
    setup(build) {
      real.setup({
        ...build,
        onLoad(options, callback) {
          build.onLoad(options, async (args) => {
            const result = await callback(args);
            if (result != null) sum += (result.watchFiles ?? []).length;
            return result;
          });
        },
      });
    },
  };
  await esbuild.build({
    absWorkingDir: root,
    entryPoints: [path.join(root, 'src/app.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    alias: { '@djodjonx/neosyringe': runtime },
    plugins: [counter],
  });
  return sum;
}

function compile(compiler) {
  return new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      if (error) reject(error);
      else if (stats?.hasErrors()) reject(new Error(stats.toString({ errors: true })));
      else compiler.close(() => resolve());
    });
  });
}

async function buildWebpack(root) {
  const { neoSyringePlugin } = require(pluginDist);
  const webpack = require('webpack');
  await compile(
    webpack({
      mode: 'production',
      target: 'node',
      context: root,
      entry: path.join(root, 'src/app.ts'),
      output: { path: path.join(root, 'dist'), filename: 'app.cjs', library: { type: 'commonjs2' } },
      resolve: { extensions: ['.ts', '.js'], alias: { '@djodjonx/neosyringe': runtime } },
      module: { rules: [{ test: /\.ts$/, use: [tsLoader] }] },
      plugins: [neoSyringePlugin.webpack({ project: path.join(root, 'tsconfig.json') })],
      infrastructureLogging: { level: 'error' },
      optimization: { minimize: false },
    }),
  );
  return null;
}

async function buildRspack(root) {
  const { neoSyringePlugin } = require(pluginDist);
  const { rspack } = require('@rspack/core');
  await compile(
    rspack({
      mode: 'production',
      target: 'node',
      context: root,
      entry: path.join(root, 'src/app.ts'),
      output: { path: path.join(root, 'dist'), filename: 'app.cjs', library: { type: 'commonjs2' } },
      resolve: { extensions: ['.ts', '.js'], alias: { '@djodjonx/neosyringe': runtime } },
      module: { rules: [{ test: /\.ts$/, use: [tsLoader] }] },
      plugins: [neoSyringePlugin.rspack({ project: path.join(root, 'tsconfig.json') })],
      infrastructureLogging: { level: 'error' },
      optimization: { minimize: false },
    }),
  );
  return null;
}

const BUILDERS = { esbuild: buildEsbuild, webpack: buildWebpack, rspack: buildRspack };

async function worker(bundler, root) {
  process.env.NODE_ENV = 'production';
  const started = performance.now();
  const sum = await BUILDERS[bundler](root);
  const wallMs = performance.now() - started;
  process.stdout.write(`RESULT ${JSON.stringify({ wallMs, rssBytes: process.resourceUsage().maxRSS * 1024, sum })}\n`);
}

function measure(bundler, n) {
  const root = generate(n);
  try {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', bundler, root], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const line = child.stdout.split('\n').find((text) => text.startsWith('RESULT '));
    if (child.status !== 0 || line === undefined) {
      const reason = child.signal ?? `exit ${child.status}`;
      const tail = (child.stderr || '').trim().split('\n').slice(-3).join(' | ');
      return { n, failed: `${reason}: ${tail}` };
    }
    return { n, ...JSON.parse(line.slice('RESULT '.length)) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--worker') {
  await worker(process.argv[3], process.argv[4]);
} else {
  for (const file of [pluginDist, runtime]) {
    if (!existsSync(file)) {
      process.stderr.write(`${file} is missing: run pnpm build first\n`);
      process.exit(2);
    }
  }
  const bundler = argument('--bundler', 'esbuild');
  if (!(bundler in BUILDERS)) {
    process.stderr.write(`unknown bundler ${bundler}\n`);
    process.exit(2);
  }
  const sizes = argument('--sizes', '500,2000,5000').split(',').map(Number);
  process.stdout.write(`bundler=${bundler} node=${process.version}\n`);
  process.stdout.write('n\twall_ms\tpeak_rss_bytes\twatch_files_sum\n');
  const results = sizes.map((n) => {
    const result = measure(bundler, n);
    if (result.failed) process.stdout.write(`${n}\tFAILED\t-\t-\t${result.failed}\n`);
    else process.stdout.write(`${n}\t${result.wallMs.toFixed(0)}\t${result.rssBytes}\t${result.sum ?? 'n/a'}\n`);
    return result;
  });
  if (bundler === 'esbuild') {
    const at2000 = results.find((result) => result.n === 2000);
    const at5000 = results.find((result) => result.n === 5000);
    const checks = [];
    if (at2000) checks.push([`sum at 2000 below ${SUM_BOUND_AT_2000}`, at2000.sum !== undefined && at2000.sum < SUM_BOUND_AT_2000]);
    if (at5000) checks.push([`peak RSS at 5000 below ${RSS_BOUND_AT_5000} bytes`, at5000.rssBytes !== undefined && at5000.rssBytes < RSS_BOUND_AT_5000]);
    for (const [label, ok] of checks) process.stdout.write(`${ok ? 'OK  ' : 'FAIL'} ${label}\n`);
    if (checks.some(([, ok]) => !ok) || results.some((result) => result.failed)) process.exit(1);
  }
}
