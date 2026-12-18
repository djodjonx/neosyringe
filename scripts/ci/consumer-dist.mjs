#!/usr/bin/env node
// scripts/ci/consumer-dist.mjs
// Does not build. Requires a prebuilt packages/*/dist (run `pnpm build` first).
// Packs every non-private package under packages/, installs those tarballs plus
// typescript, esbuild and rollup from the registry in a temporary directory
// outside this repo, then typechecks, bundles and resolves a published token.
// T21: each tarball is proven to carry the build on disk (scripts/ci/lib/tarball-proof.mjs), then the
// integrated scenario and the closed bundle are compiled by the installed plugin and run.
// G07: the examples of examples/new-api are typechecked against the tarballs, built by the installed plugin and run.
// T12: the pilot of examples/production-http, with its request scopes, is typechecked, built by the installed plugin and run.
// The temporary directory is removed in finally.
// 08: `--candidate <candidate.json>` installs the archives of that candidate (scripts/ci/candidate.mjs), verified byte by
// byte against its manifest, instead of packing again; each installed package is then audited (archive-audit.mjs):
// declared runtime imports only, no local path, no tooling import.
import { checkTransformedConsumerTypes } from './lib/transformed-consumer-types.mjs';
import crossSpawn from 'cross-spawn';
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { assertPackedClean } from './lib/archive-audit.mjs';
import { readCandidate, verifyCandidate } from './lib/candidate.mjs';
import { assertDistNewerThanSrc, assertTarballFromBuild, declaredEntries } from './lib/tarball-proof.mjs';
import { tsPatchMajorFor } from './lib/typescript-pairing.mjs';

/** Thrown after the above-range proof, so the in-range consumer does not also run. */
class AboveRange extends Error {
  constructor() {
    super('above the typescript range');
    this.name = 'AboveRange';
  }
}

const root = realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const started = Date.now();
const workerDirectory = process.env.NEOSYRINGE_CONSUMER_WORKDIR;
if (workerDirectory === undefined) {
  // Windows locks loaded native addons (including Rollup's .node file) until
  // process exit. The parent owns cleanup; only the child loads the packages.
  const directory = mkdtempSync(path.join(os.tmpdir(), 'neosyringe-consumer-dist-'));
  let status = 1;
  try {
    const child = crossSpawn.sync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
      stdio: 'inherit',
      env: { ...process.env, NEOSYRINGE_CONSUMER_WORKDIR: directory },
    });
    if (child.error) console.error(child.error);
    status = child.status ?? 1;
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    console.log(`consumer-dist: cleaned ${directory}`);
    console.log(`consumer-dist: done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
  process.exit(status);
}
const tmp = workerDirectory;
const packDir = path.join(tmp, 'packs');
const consumerDir = path.join(tmp, 'consumer');
const producerDir = path.join(tmp, 'producer');
let failed = false;
let stopEsbuild;
let networkUsed = false;

// Measured on this tree (consumer-dist, 2026-11-01): esbuild 232 bytes, rollup 1374 bytes.
// Bound is about twice the larger bundle. A typescript import is far above it. Do not raise it.
const RUNTIME_BUNDLE_MAX_BYTES = 3072;

const NAMED = [
  ['@djodjonx/neosyringe-core/analyzer', 'Analyzer'],
  ['@djodjonx/neosyringe-core/analyzer', 'TokenResolverService'],
  ['@djodjonx/neosyringe-core/generator', 'Generator'],
  ['@djodjonx/neosyringe-core/generator', 'writeTokensManifest'],
  ['@djodjonx/neosyringe-core/context', 'TSContext'],
  ['@djodjonx/neosyringe', 'useInterface'],
  ['@djodjonx/neosyringe-plugin', 'neoSyringePlugin'],
  ['@djodjonx/neosyringe-ui', 'buildStandaloneHtml'],
  ['@djodjonx/neosyringe-ui/serialize', 'serializeGraph'],
];

const FORBIDDEN_BUNDLE = [
  'require("typescript")',
  "require('typescript')",
  'from "typescript"',
  "from 'typescript'",
  'ts.createProgram',
  'ScriptTarget',
  '@djodjonx/neosyringe-ui',
  'buildStandaloneHtml',
];

function step(line) {
  console.log(`consumer-dist: ${line}`);
}

function fail(message) {
  console.error(message);
  failed = true;
  throw new Error(message);
}

function run(command, args, cwd) {
  const result = crossSpawn.sync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, npm_config_update_notifier: 'false' },
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    output: `${result.stdout ?? ''}\n${result.stderr ?? ''}${result.error ? `\n${result.error.message}` : ''}`,
  };
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function packageDirs() {
  const packagesDir = path.join(root, 'packages');
  return readdirSync(packagesDir)
    .map((name) => path.join(packagesDir, name))
    .filter((dir) => existsSync(path.join(dir, 'package.json')));
}

function parsePack(output) {
  const start = output.indexOf('{');
  const end = output.lastIndexOf('}');
  if (start < 0 || end < start) fail(`pnpm pack did not return json:\n${output}`);
  const parsed = JSON.parse(output.slice(start, end + 1));
  const filename = parsed.filename ?? parsed.name;
  if (typeof filename !== 'string' || !filename.endsWith('.tgz')) {
    fail(`pnpm pack json has no tarball:\n${output}`);
  }
  return path.isAbsolute(filename) ? filename : path.join(packDir, filename);
}

function fileSpec(abs) {
  return `file:${abs}`;
}

function installedPackageDir(name, base = consumerDir) {
  return path.join(base, 'node_modules', ...name.split('/'));
}

function assertEntries(dir, label) {
  const pkg = readJson(path.join(dir, 'package.json'));
  for (const rel of declaredEntries(pkg)) {
    const file = path.join(dir, rel);
    if (!existsSync(file)) fail(`missing dist entry (${label}): ${file}`);
  }
}

function noteNetwork(result) {
  if (/https?:\/\//.test(result.output)) networkUsed = true;
}

function npmInstall(cwd, extraArgs) {
  const result = run('npm', [
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    ...extraArgs,
  ], cwd);
  noteNetwork(result);
  return result;
}

function lockfileVersion(importer, depName) {
  const lines = readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8').split('\n');
  const header = `  ${importer}:`;
  let inImporter = false;
  let inDep = false;
  for (const line of lines) {
    if (/^ {2}[^ ]/.test(line) && line.endsWith(':')) {
      inImporter = line === header;
      inDep = false;
      continue;
    }
    if (!inImporter) continue;
    if (line === `      ${depName}:`) {
      inDep = true;
      continue;
    }
    if (inDep && line.startsWith('        version: ')) {
      const version = line.slice('        version: '.length).trim().split('(')[0];
      if (!/^\d+\.\d+\.\d+/.test(version)) fail(`lockfile version for ${importer} ${depName} is ${version}`);
      return version;
    }
    if (inDep && line.startsWith('      ') && !line.startsWith('        ')) inDep = false;
  }
  fail(`lockfile has no version for ${importer} ${depName}`);
}

function registryDeps() {
  return {
    typescript: lockfileVersion('packages/core', 'typescript'),
    esbuild: lockfileVersion('packages/unplugin', 'esbuild'),
    rollup: lockfileVersion('packages/unplugin', 'rollup'),
  };
}

/** `--typescript <x.y.z>`. Absent: the lockfile version. Anything else stops the script. */
function typescriptVersionFlag() {
  const index = process.argv.indexOf('--typescript');
  if (index < 0) return undefined;
  const version = process.argv[index + 1];
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) fail('--typescript needs an exact x.y.z version');
  return version;
}

function assertInsideConsumer(file, label) {
  const real = realpathSync(file);
  const consumer = realpathSync(consumerDir);
  if (!real.startsWith(`${consumer}${path.sep}`) && real !== consumer) {
    fail(`${label} resolved outside the consumer: ${real}`);
  }
  if (real.startsWith(`${root}${path.sep}`)) fail(`${label} resolved into the monorepo: ${real}`);
}

try {
  const tmpReal = realpathSync(tmp);
  if (tmpReal.startsWith(`${root}${path.sep}`)) fail(`temp dir is inside the repo: ${tmpReal}`);
  mkdirSync(packDir, { recursive: true });
  mkdirSync(consumerDir, { recursive: true });

  const requestedTypeScript = typescriptVersionFlag();
  const versions = registryDeps();
  if (requestedTypeScript !== undefined) versions.typescript = requestedTypeScript;
  const tsPatchMajor = tsPatchMajorFor(versions.typescript);
  const packed = [];
  const candidateIndex = process.argv.indexOf('--candidate');
  if (candidateIndex >= 0) {
    const manifest = process.argv[candidateIndex + 1];
    if (!manifest) fail('--candidate needs the path of a candidate.json');
    const candidate = readCandidate(manifest);
    try {
      verifyCandidate(candidate);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
    for (const item of candidate.packages) packed.push({ name: item.name, tarball: item.file });
    step(`candidate ${candidate.sourceSha}: ${candidate.packages.length} archives verified, none packed again`);
  } else {
    for (const dir of packageDirs()) {
      const pkg = readJson(path.join(dir, 'package.json'));
      if (pkg.private === true) continue;
      for (const rel of declaredEntries(pkg)) {
        if (!existsSync(path.join(dir, rel))) {
          fail(`prebuilt dist is missing: ${path.join(dir, rel)}. This script does not build.`);
        }
      }
      const packedRun = run('pnpm', ['pack', '--json', '--pack-destination', packDir], dir);
      if (packedRun.status !== 0) fail(`pnpm pack failed for ${pkg.name}\n${packedRun.output}`);
      const tarball = parsePack(packedRun.stdout);
      if (!existsSync(tarball)) fail(`missing tarball for ${pkg.name}: ${tarball}`);
      for (const rel of declaredEntries(pkg)) {
        assertDistNewerThanSrc(path.join(dir, rel), path.join(dir, 'src'));
      }
      const proof = assertTarballFromBuild(tarball, dir);
      step(`tarball ${path.basename(tarball)} carries the disk build (${proof.distFiles} dist files, version ${proof.version})`);
      packed.push({ name: pkg.name, tarball });
    }
  }
  step(`packed ${packed.length} tarballs`);

  if (tsPatchMajor === undefined) {
    proveUnsupportedTypeScript(packed, [versions.typescript]);
    throw new AboveRange();
  }

  const dependencies = {};
  for (const item of packed) dependencies[item.name] = fileSpec(item.tarball);
  Object.assign(dependencies, versions);
  writeFileSync(path.join(consumerDir, 'package.json'), `${JSON.stringify({
    name: 't15-consumer',
    private: true,
    dependencies,
  }, null, 2)}\n`);

  let installed = npmInstall(consumerDir, ['--prefer-offline']);
  if (installed.status !== 0) {
    rmSync(path.join(consumerDir, 'node_modules'), { recursive: true, force: true });
    rmSync(path.join(consumerDir, 'package-lock.json'), { force: true });
    installed = npmInstall(consumerDir, []);
  }
  if (installed.status !== 0 || installed.output.includes('ERESOLVE')) fail(`npm install failed\n${installed.output}`);
  step(`installed tarballs (typescript ${versions.typescript}, esbuild ${versions.esbuild}, rollup ${versions.rollup}, npm network: ${networkUsed ? 'yes' : 'no'})`);

  for (const item of packed) {
    const dir = installedPackageDir(item.name);
    if (!existsSync(path.join(dir, 'package.json'))) fail(`package was not installed: ${item.name}`);
    assertEntries(dir, 'installed');
    const installedPkg = readJson(path.join(dir, 'package.json'));
    const depText = JSON.stringify(installedPkg.dependencies ?? {});
    if (depText.includes('workspace:')) fail(`${item.name} still depends on workspace:`);
    assertInsideConsumer(path.join(dir, 'package.json'), item.name);
    try {
      assertPackedClean(dir);
    } catch (error) {
      fail(`${item.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const pluginPkg = readJson(path.join(installedPackageDir('@djodjonx/neosyringe-plugin'), 'package.json'));
  if (pluginPkg.sideEffects === false) {
    fail('plugin package.json sideEffects is false; createUnplugin runs at import');
  }
  const runtimePkg = readJson(path.join(installedPackageDir('@djodjonx/neosyringe'), 'package.json'));
  if (runtimePkg.sideEffects !== false) {
    fail('runtime package sideEffects must be false so an unused import can be dropped');
  }
  step('installed entries exist, imports declared, no local path, no tooling import');

  const tsc = path.join(consumerDir, 'node_modules/.bin/tsc');
  const esbuildBin = path.join(consumerDir, 'node_modules/esbuild/package.json');
  const rollupBin = path.join(consumerDir, 'node_modules/rollup/package.json');
  if (!existsSync(tsc)) fail(`consumer tsc is missing: ${tsc}`);
  if (!existsSync(esbuildBin)) fail(`consumer esbuild is missing: ${esbuildBin}`);
  if (!existsSync(rollupBin)) fail(`consumer rollup is missing: ${rollupBin}`);
  assertInsideConsumer(tsc, 'tsc');
  assertInsideConsumer(esbuildBin, 'esbuild');
  assertInsideConsumer(rollupBin, 'rollup');

  writeFileSync(path.join(consumerDir, 'tsconfig.json'), `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: [],
    },
    files: ['app.mts', 'lsp.cts', 'cjs.cts'],
  }, null, 2)}\n`);
  writeFileSync(path.join(consumerDir, 'tsconfig.node16.json'), `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'Node16',
      moduleResolution: 'Node16',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: [],
    },
    files: ['app.mts', 'cjs.cts'],
  }, null, 2)}\n`);
  writeFileSync(path.join(consumerDir, 'tsconfig.bundler.json'), `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: [],
    },
    files: ['app.mts'],
  }, null, 2)}\n`);
  writeFileSync(path.join(consumerDir, 'app.mts'), [
    "import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';",
    "import { Generator } from '@djodjonx/neosyringe-core/generator';",
    "import { TSContext } from '@djodjonx/neosyringe-core/context';",
    "import { useInterface } from '@djodjonx/neosyringe';",
    "import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';",
    "import transformer from '@djodjonx/neosyringe-plugin/transformer';",
    "import { buildStandaloneHtml } from '@djodjonx/neosyringe-ui';",
    "import { serializeGraph } from '@djodjonx/neosyringe-ui/serialize';",
    'export const surface = [Analyzer, Generator, TSContext, useInterface, neoSyringePlugin, transformer, buildStandaloneHtml, serializeGraph];',
    '',
  ].join('\n'));
  writeFileSync(path.join(consumerDir, 'lsp.cts'), [
    "import lsp = require('@djodjonx/neosyringe-lsp');",
    'export const surface = lsp;',
    '',
  ].join('\n'));
  writeFileSync(path.join(consumerDir, 'cjs.cts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    "import type { Container } from '@djodjonx/neosyringe';",
    "import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';",
    "import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';",
    "import { Generator } from '@djodjonx/neosyringe-core/generator';",
    "import { TSContext } from '@djodjonx/neosyringe-core/context';",
    "import { buildStandaloneHtml } from '@djodjonx/neosyringe-ui';",
    "import { serializeGraph } from '@djodjonx/neosyringe-ui/serialize';",
    "import typescript = require('typescript');",
    "import transformer = require('@djodjonx/neosyringe-plugin/transformer');",
    "import lsp = require('@djodjonx/neosyringe-lsp');",
    'export type T = Container;',
    'function apply(program: typescript.Program): typescript.Program {',
    '  return transformer(program, undefined, {}, { ts: typescript });',
    '}',
    'export const plugin = lsp({ typescript });',
    'export const applied = apply;',
    '',
  ].join('\n'));

  for (const [mode, configFile] of [
    ['Node16', 'tsconfig.node16.json'],
    ['NodeNext', 'tsconfig.json'],
    ['Bundler', 'tsconfig.bundler.json'],
  ]) {
    const typecheck = run(tsc, ['--noEmit', '-p', path.join(consumerDir, configFile)], consumerDir);
    if (typecheck.status !== 0) fail(`tsc ${mode} failed\n${typecheck.output}`);
  }
  step('tsc ok');

  // `node10` ignores `exports`: the subpaths resolve through `typesVersions`. TypeScript 6 answers TS5107 to `node10`.
  if (versions.typescript.startsWith('5.9.')) {
    writeFileSync(path.join(consumerDir, 'tsconfig.node10.json'), `${JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'commonjs',
        moduleResolution: 'node10',
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        types: [],
      },
      files: ['node10.ts'],
    }, null, 2)}\n`);
    writeFileSync(path.join(consumerDir, 'node10.ts'), [
      "import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';",
      "import { Generator } from '@djodjonx/neosyringe-core/generator';",
      "import { TSContext } from '@djodjonx/neosyringe-core/context';",
      "import { serializeGraph } from '@djodjonx/neosyringe-ui/serialize';",
      "import transformer = require('@djodjonx/neosyringe-plugin/transformer');",
      'export const surface = [Analyzer, Generator, TSContext, serializeGraph, transformer];',
      '',
    ].join('\n'));
    const node10 = run(tsc, ['--noEmit', '-p', path.join(consumerDir, 'tsconfig.node10.json')], consumerDir);
    if (node10.status !== 0) fail(`tsc node10 failed\n${node10.output}`);
    step('tsc node10 ok');
  } else {
    step(`tsc node10 not run: TypeScript ${versions.typescript} answers TS5107 to moduleResolution node10`);
  }

  writeFileSync(path.join(consumerDir, 'probe.mjs'), `
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const consumer = ${JSON.stringify(realpathSync(consumerDir))};
const repo = ${JSON.stringify(root)};
const require = createRequire(import.meta.url);
const named = ${JSON.stringify(NAMED)};

function insideConsumer(file) {
  const real = realpathSync(file);
  if (!real.startsWith(consumer + path.sep)) {
    throw new Error('resolved outside the consumer: ' + file + ' -> ' + real);
  }
  if (real.startsWith(repo + path.sep)) {
    throw new Error('resolved into the monorepo: ' + file + ' -> ' + real);
  }
}

function present(value, spec, name) {
  if (name === 'neoSyringePlugin') {
    if (value == null || (typeof value.vite !== 'function' && typeof value.rollup !== 'function')) {
      throw new Error('export missing: ' + spec + ' ' + name);
    }
    return;
  }
  if (typeof value !== 'function') throw new Error('export missing: ' + spec + ' ' + name);
}

for (const [spec, name] of named) {
  const esm = await import(spec);
  present(esm[name], spec, name);
  insideConsumer(fileURLToPath(import.meta.resolve(spec)));
  const cjs = require(spec);
  present(cjs[name], spec, name);
  insideConsumer(require.resolve(spec));
}

const esmTransformer = await import('@djodjonx/neosyringe-plugin/transformer');
if (typeof esmTransformer.default !== 'function') throw new Error('esm transformer default missing');
insideConsumer(fileURLToPath(import.meta.resolve('@djodjonx/neosyringe-plugin/transformer')));
const cjsTransformer = require('@djodjonx/neosyringe-plugin/transformer');
const transformerFn = typeof cjsTransformer === 'function' ? cjsTransformer : cjsTransformer.default;
if (typeof transformerFn !== 'function') throw new Error('cjs transformer export missing');
insideConsumer(require.resolve('@djodjonx/neosyringe-plugin/transformer'));

const lsp = require('@djodjonx/neosyringe-lsp');
const lspFn = typeof lsp === 'function' ? lsp : lsp.default;
if (typeof lspFn !== 'function') throw new Error('cjs lsp export missing');
insideConsumer(require.resolve('@djodjonx/neosyringe-lsp'));
`);
  const probe = run(process.execPath, [path.join(consumerDir, 'probe.mjs')], consumerDir);
  if (probe.status !== 0) fail(`import/require failed\n${probe.output}`);
  step('import and require ok');

  const bin = path.join(consumerDir, 'node_modules/.bin', process.platform === 'win32' ? 'neosyringe-check.cmd' : 'neosyringe-check');
  if (!existsSync(bin)) fail(`installed CLI bin is missing: ${bin}`);
  if (process.platform === 'win32') {
    if (!lstatSync(bin).isFile()) fail('installed CLI bin is not the npm command shim');
  } else if (!lstatSync(bin).isSymbolicLink()) {
    fail('installed CLI bin is not the npm symlink');
  }
  assertInsideConsumer(bin, 'cli bin');
  const cli = run(bin, ['--project', 'does-not-exist.json'], consumerDir);
  if (cli.status === 0) fail(`installed CLI through its installed executable exited 0\n${cli.output}`);
  if (!cli.output.includes('[NeoSyringe]')) fail(`installed CLI through its installed executable printed nothing\n${cli.output}`);
  step('installed CLI executable prints and exits non-zero');

  const effectDir = path.join(consumerDir, 'node_modules/@acme/effect');
  mkdirSync(effectDir, { recursive: true });
  writeFileSync(path.join(effectDir, 'package.json'), `${JSON.stringify({
    name: '@acme/effect',
    version: '1.0.0',
    type: 'module',
    sideEffects: ['./effect.js'],
    exports: {
      './effect.js': './effect.js',
      './dropped.js': './dropped.js',
    },
  }, null, 2)}\n`);
  writeFileSync(path.join(effectDir, 'effect.js'), "export const marker = 'T15_EFFECT_STAYS';\nconsole.log(marker);\n");
  writeFileSync(path.join(effectDir, 'dropped.js'), "export const marker = 'T15_EFFECT_DROPPED';\nconsole.log(marker);\n");
  writeFileSync(path.join(consumerDir, 'bundle-unused.mjs'), [
    "import { useInterface } from '@djodjonx/neosyringe';",
    "import '@acme/effect/effect.js';",
    "import '@acme/effect/dropped.js';",
    'export const ready = 1;',
    '',
  ].join('\n'));
  writeFileSync(path.join(consumerDir, 'bundle-used.mjs'), [
    "import { useInterface } from '@djodjonx/neosyringe';",
    'console.log(useInterface.name);',
    '',
  ].join('\n'));

  const requireConsumer = createRequire(path.join(consumerDir, 'package.json'));
  checkTransformedConsumerTypes(consumerDir, requireConsumer);
  step('source and transformed resolution types agree in all profiles from the exact archives');
  const esbuild = requireConsumer('esbuild');
  stopEsbuild = () => esbuild.stop();
  const rollupPkg = requireConsumer('rollup');
  const rollup = rollupPkg.rollup;
  async function bundleEsbuild(entry) {
    const result = await esbuild.build({
      absWorkingDir: consumerDir,
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      platform: 'node',
      write: false,
      treeShaking: true,
      legalComments: 'none',
      logLevel: 'silent',
    });
    return result.outputFiles[0].text;
  }
  function nearestPackageJson(file) {
    let dir = path.dirname(file);
    while (true) {
      const candidate = path.join(dir, 'package.json');
      if (existsSync(candidate)) return candidate;
      const parent = path.dirname(dir);
      if (parent === dir) return null;
      dir = parent;
    }
  }
  function listedSideEffect(file) {
    const pkgPath = nearestPackageJson(file);
    if (!pkgPath) return true;
    const flag = readJson(pkgPath).sideEffects;
    if (flag === false) return false;
    if (!Array.isArray(flag)) return true;
    const rel = path.relative(path.dirname(pkgPath), file).split(path.sep).join('/');
    return flag.some((entry) => String(entry).replace(/^\.\//, '') === rel);
  }
  function exportFile(pkg, subpath) {
    const node = pkg.exports?.[subpath];
    if (typeof node === 'string') return node;
    if (node && typeof node === 'object') {
      if (typeof node.import === 'string') return node.import;
      if (node.import && typeof node.import === 'object') {
        return typeof node.import.default === 'string' ? node.import.default : null;
      }
      if (typeof node.default === 'string') return node.default;
    }
    if (subpath === '.') return pkg.module ?? pkg.main ?? null;
    return null;
  }
  function resolveFrom(specifier, importer) {
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      return path.resolve(path.dirname(importer), specifier);
    }
    const parts = specifier.split('/');
    const name = specifier.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
    const subpath = specifier.length === name.length ? '.' : `.${specifier.slice(name.length)}`;
    let dir = path.dirname(importer);
    while (true) {
      const pkgDir = path.join(dir, 'node_modules', ...name.split('/'));
      const pkgPath = path.join(pkgDir, 'package.json');
      if (existsSync(pkgPath)) {
        const target = exportFile(readJson(pkgPath), subpath);
        if (typeof target !== 'string') fail(`rollup export missing: ${specifier}`);
        return path.resolve(pkgDir, target);
      }
      const parent = path.dirname(dir);
      if (parent === dir) fail(`rollup could not resolve ${specifier}`);
      dir = parent;
    }
  }
  function nodeResolve() {
    return {
      name: 'node-resolve',
      resolveId(source, importer) {
        if (source.startsWith('\0') || source.startsWith('node:')) return false;
        const id = path.isAbsolute(source) && existsSync(source)
          ? source
          : resolveFrom(source, importer ?? path.join(consumerDir, 'package.json'));
        if (!existsSync(id)) fail(`rollup resolved a missing file: ${source} -> ${id}`);
        return { id, moduleSideEffects: listedSideEffect(id) };
      },
    };
  }
  async function bundleRollup(entry) {
    const build = await rollup({
      input: entry,
      plugins: [nodeResolve()],
      treeshake: { moduleSideEffects: (id) => listedSideEffect(id) },
      onwarn(warning, warn) {
        if (warning.code === 'CIRCULAR_DEPENDENCY' || warning.code === 'THIS_IS_UNDEFINED') return;
        warn(warning);
      },
    });
    try {
      const generated = await build.generate({ format: 'es' });
      return generated.output.map((chunk) => chunk.code ?? '').join('\n');
    } finally {
      await build.close();
    }
  }
  function assertUnused(text, label) {
    const runtimeMarker = 'NeoSyringe: useInterface<T>() called at runtime';
    if (text.includes(runtimeMarker)) fail(`${label}: unused @djodjonx/neosyringe import survived in the bundle`);
    if (!text.includes('T15_EFFECT_STAYS')) fail(`${label}: sideEffects file was dropped from the bundle`);
    if (text.includes('T15_EFFECT_DROPPED')) fail(`${label}: unlisted top-level effect was kept in the bundle`);
  }
  function assertRuntime(text, label) {
    for (const needle of FORBIDDEN_BUNDLE) {
      if (text.includes(needle)) fail(`${label} contains ${needle}`);
    }
    if (Buffer.byteLength(text) > RUNTIME_BUNDLE_MAX_BYTES) {
      fail(`${label} is ${Buffer.byteLength(text)} bytes; bound is ${RUNTIME_BUNDLE_MAX_BYTES}`);
    }
  }
  const unusedEsbuild = await bundleEsbuild(path.join(consumerDir, 'bundle-unused.mjs'));
  const unusedRollup = await bundleRollup(path.join(consumerDir, 'bundle-unused.mjs'));
  assertUnused(unusedEsbuild, 'esbuild');
  assertUnused(unusedRollup, 'rollup');
  step('unused runtime import dropped; listed sideEffects file kept; unlisted effect dropped');

  const usedEsbuild = await bundleEsbuild(path.join(consumerDir, 'bundle-used.mjs'));
  const usedRollup = await bundleRollup(path.join(consumerDir, 'bundle-used.mjs'));
  assertRuntime(usedEsbuild, 'esbuild runtime bundle');
  assertRuntime(usedRollup, 'rollup runtime bundle');
  step(`runtime bundle esbuild ${Buffer.byteLength(usedEsbuild)} bytes, rollup ${Buffer.byteLength(usedRollup)} bytes, bound ${RUNTIME_BUNDLE_MAX_BYTES}`);

  // T21: the integrated scenario and the closed bundle, compiled by the installed plugin and run.
  const t21Dir = path.join(consumerDir, 't21');
  const t21Fixtures = path.join(root, 'tests/e2e/fixtures');
  mkdirSync(path.join(t21Dir, 'out'), { recursive: true });
  cpSync(path.join(t21Fixtures, 't21-scenario.ts'), path.join(t21Dir, 'scenario.ts'));
  cpSync(path.join(t21Fixtures, 't21-closed'), path.join(t21Dir, 'closed'), { recursive: true });
  const t21Config = path.join(consumerDir, 'tsconfig.t21.json');
  writeFileSync(t21Config, `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: [],
    },
    include: ['t21/**/*.ts'],
  }, null, 2)}\n`);
  const t21Types = run(tsc, ['--noEmit', '-p', t21Config], consumerDir);
  if (t21Types.status !== 0) fail(`t21 fixtures do not typecheck against the tarballs\n${t21Types.output}`);
  const installedPlugin = requireConsumer('@djodjonx/neosyringe-plugin').neoSyringePlugin;
  const t21Warnings = [];
  async function bundleT21(entry, pluginOptions, nodeEnv, project = t21Config) {
    const previousEnv = process.env.NODE_ENV;
    const previousWarn = console.warn;
    process.env.NODE_ENV = nodeEnv;
    console.warn = (...args) => { t21Warnings.push(String(args[0])); };
    try {
      const result = await esbuild.build({
        absWorkingDir: consumerDir,
        entryPoints: [entry],
        bundle: true,
        write: false,
        metafile: true,
        format: 'cjs',
        platform: 'node',
        target: 'es2022',
        logLevel: 'silent',
        define: { 'process.env.NODE_ENV': JSON.stringify(nodeEnv) },
        plugins: [installedPlugin.esbuild({ project, ...pluginOptions })],
      });
      return { code: result.outputFiles[0].text, metafile: result.metafile };
    } finally {
      console.warn = previousWarn;
      if (previousEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousEnv;
    }
  }
  function runBundled(name, code) {
    const file = path.join(t21Dir, 'out', name);
    writeFileSync(file, code);
    const executed = run(process.execPath, [
      '-e',
      "require(process.argv[1]).run().then((value) => console.log(JSON.stringify(value)))",
      file,
    ], consumerDir);
    if (executed.status !== 0) fail(`t21 bundle ${name} failed to run\n${executed.output}`);
    return JSON.parse(executed.stdout.trim().split('\n').pop());
  }
  const scenario = await bundleT21('t21/scenario.ts', { validation: 'strict', testOverrides: true }, 'test');
  const scenarioReport = runBundled('scenario.cjs', scenario.code);
  const scenarioExpected = readJson(path.join(t21Fixtures, 't21-scenario.expected.json'));
  if (!isDeepStrictEqual(scenarioReport, scenarioExpected)) {
    fail(`t21 scenario from the tarballs differs from tests/e2e/fixtures/t21-scenario.expected.json\n${JSON.stringify(scenarioReport)}`);
  }
  if (t21Warnings.length > 0) fail(`t21 scenario build warned\n${t21Warnings.join('\n')}`);
  step(`t21 integrated scenario run from the tarballs equals the pinned report (${Object.keys(scenarioExpected).length} slices, no warnings)`);

  const closedBundle = await bundleT21('t21/closed/app.ts', {}, 'production');
  if (closedBundle.code.includes('T21_SENTINEL_UNREACHABLE')) fail('t21 closed bundle from the tarballs kept the unreachable sentinel');
  const closedCarried = Object.values(closedBundle.metafile.outputs).flatMap((output) => (
    Object.entries(output.inputs).filter(([, input]) => input.bytesInOutput > 0).map(([file]) => file)
  ));
  if (closedCarried.some((file) => file.endsWith('heavy.ts'))) fail(`t21 closed bundle carries heavy.ts: ${closedCarried.join(', ')}`);
  if (!closedBundle.code.includes('T21_EFFECT_REQUIRED')) fail('t21 closed bundle from the tarballs lost the required effect');
  const closedReport = runBundled('closed.cjs', closedBundle.code);
  if (!isDeepStrictEqual(closedReport, { names: ['auth', 'log'], workerStarts: 1, effects: ['T21_EFFECT_REQUIRED'] })) {
    fail(`t21 closed bundle run differs\n${JSON.stringify(closedReport)}`);
  }
  step('t21 closed bundle from the tarballs: sentinel absent, effect run once, eager root started');

  // G07: the examples of examples/new-api that tests/e2e/g07-docs-examples.test.ts runs from the sources are typechecked
  // against the tarballs, built by the installed plugin and run. The names and the expected values are in one file.
  const g07Expected = readJson(path.join(t21Fixtures, 'g07-examples.expected.json'));
  const g07Names = Object.keys(g07Expected);
  const g07Dir = path.join(consumerDir, 'g07');
  mkdirSync(g07Dir, { recursive: true });
  for (const name of g07Names) cpSync(path.join(root, 'examples/new-api', `${name}.ts`), path.join(g07Dir, `${name}.ts`));
  const g07Config = path.join(consumerDir, 'tsconfig.g07.json');
  writeFileSync(g07Config, `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: [],
    },
    include: ['g07/**/*.ts'],
  }, null, 2)}\n`);
  const g07Types = run(tsc, ['--noEmit', '-p', g07Config], consumerDir);
  if (g07Types.status !== 0) fail(`g07 examples do not typecheck against the tarballs\n${g07Types.output}`);
  const warningsBefore = t21Warnings.length;
  for (const name of g07Names) {
    const built = await bundleT21(`g07/${name}.ts`, { validation: 'strict' }, 'production', g07Config);
    const report = runBundled(`g07-${name}.cjs`, built.code);
    if (!isDeepStrictEqual(report, g07Expected[name])) {
      fail(`g07 example ${name} from the tarballs differs from tests/e2e/fixtures/g07-examples.expected.json\n${JSON.stringify(report)}`);
    }
  }
  if (t21Warnings.length > warningsBefore) fail(`g07 examples build warned\n${t21Warnings.slice(warningsBefore).join('\n')}`);
  step(`g07 examples from the tarballs (${g07Names.length}): typechecked, built by the installed plugin and run, equal to the pinned values`);

  // T12 pilot: examples/production-http, a Node HTTP pilot with request scopes, is copied as it is, typechecked against
  // the tarballs, built by the installed plugin and run. Its report is compared with the pinned one. Nothing in this block
  // points at a source of the repository: the packages come from `node_modules` of the consumer.
  const pilotDir = path.join(consumerDir, 'pilot');
  mkdirSync(pilotDir, { recursive: true });
  cpSync(path.join(root, 'examples/production-http/src'), path.join(pilotDir, 'src'), { recursive: true });
  const pilotConfig = path.join(consumerDir, 'tsconfig.pilot.json');
  writeFileSync(pilotConfig, `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: ['node'],
    },
    include: ['pilot/src/**/*.ts'],
  }, null, 2)}\n`);
  // The pilot imports node:http. Node's types are a dev dependency of this consumer only, at the version the lockfile
  // holds for the Node major that runs this script (the first one it holds when none matches).
  const nodeTypes = [...readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8').matchAll(/^ {2}'@types\/node@(\d+\.\d+\.\d+)':/gm)].map((match) => match[1]);
  const nodeTypesVersion = nodeTypes.find((version) => version.startsWith(`${process.versions.node.split('.')[0]}.`)) ?? nodeTypes[0];
  if (nodeTypesVersion === undefined) fail('pnpm-lock.yaml pins no @types/node for the pilot typecheck');
  const nodeTypesInstall = npmInstall(consumerDir, ['--prefer-offline', '--save-dev', `@types/node@${nodeTypesVersion}`]);
  if (nodeTypesInstall.status !== 0) fail(`consumer install of @types/node@${nodeTypesVersion} failed\n${nodeTypesInstall.output}`);
  const pilotTypes = run(tsc, ['--noEmit', '-p', pilotConfig], consumerDir);
  if (pilotTypes.status !== 0) fail(`the pilot does not typecheck against the tarballs\n${pilotTypes.output}`);
  const pilotWarningsBefore = t21Warnings.length;
  const pilotBuilt = await bundleT21('pilot/src/smoke.ts', { validation: 'strict' }, 'production', pilotConfig);
  const pilotReport = runBundled('pilot.cjs', pilotBuilt.code);
  const pilotExpected = readJson(path.join(t21Fixtures, 'production-http.expected.json'));
  if (!isDeepStrictEqual(pilotReport, pilotExpected)) {
    fail(`the pilot from the tarballs differs from tests/e2e/fixtures/production-http.expected.json\n${JSON.stringify(pilotReport)}`);
  }
  if (t21Warnings.length > pilotWarningsBefore) fail(`the pilot build warned\n${t21Warnings.slice(pilotWarningsBefore).join('\n')}`);
  step(`pilot from the tarballs (@types/node ${nodeTypesVersion}): typechecked, built by the installed plugin and run, equal to the pinned report`);
  // end T12 pilot

  const runtimeTarball = packed.find((item) => item.name === '@djodjonx/neosyringe')?.tarball;
  if (!runtimeTarball) fail('runtime tarball was not packed');
  mkdirSync(path.join(producerDir, 'src'), { recursive: true });
  cpSync(path.join(root, 'tests/e2e/fixtures/t15-producer/src'), path.join(producerDir, 'src'), { recursive: true });
  writeFileSync(path.join(producerDir, 'package.json'), `${JSON.stringify({
    name: '@acme/tokens',
    version: '1.0.0',
    private: true,
    dependencies: { '@djodjonx/neosyringe': fileSpec(runtimeTarball) },
  }, null, 2)}\n`);
  writeFileSync(path.join(producerDir, 'tsconfig.json'), `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      declaration: true,
      emitDeclarationOnly: true,
      rootDir: 'src',
      outDir: 'dist',
      skipLibCheck: true,
    },
    include: ['src'],
  }, null, 2)}\n`);
  const producerInstall = npmInstall(producerDir, ['--prefer-offline']);
  if (producerInstall.status !== 0) fail(`producer npm install failed\n${producerInstall.output}`);
  const compiled = run(tsc, ['-p', path.join(producerDir, 'tsconfig.json')], producerDir);
  if (compiled.status !== 0) fail(`producer tsc failed\n${compiled.output}`);
  const manifestCmd = run(bin, [
    '--project', 'tsconfig.json',
    '--tokens-manifest', 'dist/tokens-manifest.json',
    '--contract-version', '1',
    '--allow-empty',
  ], producerDir);
  if (manifestCmd.status !== 0) fail(`installed CLI --tokens-manifest failed\n${manifestCmd.output}`);
  const manifestPath = path.join(producerDir, 'dist/tokens-manifest.json');
  if (!existsSync(manifestPath)) fail('producer manifest was not written');
  const manifest = readJson(manifestPath);
  const userToken = manifest.tokens.find((token) => token.exportName === 'UserToken');
  const repoToken = manifest.tokens.find((token) => token.exportName === 'UserRepoToken');
  if (!userToken || !repoToken) fail(`producer manifest is missing tokens\n${JSON.stringify(manifest)}`);
  writeFileSync(path.join(producerDir, 'package.json'), `${JSON.stringify({
    name: '@acme/tokens',
    version: '1.0.0',
    type: 'module',
    files: ['dist'],
    types: './dist/tokens.d.ts',
    exports: {
      '.': {
        types: './dist/tokens.d.ts',
        import: './dist/tokens.d.ts',
        default: './dist/tokens.d.ts',
      },
      './types': {
        types: './dist/types.d.ts',
        import: './dist/types.d.ts',
        default: './dist/types.d.ts',
      },
    },
    peerDependencies: { '@djodjonx/neosyringe': '*' },
    neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
  }, null, 2)}\n`);
  const producerPack = run('npm', ['pack', '--json', '--pack-destination', packDir], producerDir);
  if (producerPack.status !== 0) fail(`producer npm pack failed\n${producerPack.output}`);
  const producerTarball = parsePack(producerPack.stdout || producerPack.output);
  if (!existsSync(producerTarball)) fail(`missing producer tarball: ${producerTarball}`);
  const addProducer = npmInstall(consumerDir, ['--prefer-offline', producerTarball]);
  if (addProducer.status !== 0) fail(`consumer install of producer tarball failed\n${addProducer.output}`);
  assertInsideConsumer(path.join(installedPackageDir('@acme/tokens'), 'package.json'), '@acme/tokens');

  writeFileSync(path.join(consumerDir, 'resolve-token.mts'), [
    "import { UserToken, UserRepoToken } from '@acme/tokens';",
    "import type { User } from '@acme/tokens/types';",
    'export const userProbe: User = null!;',
    'export const constProbe = UserToken;',
    'export const repoProbe = UserRepoToken;',
    '',
  ].join('\n'));
  writeFileSync(path.join(consumerDir, 'tsconfig.tokens.json'), `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
    },
    files: ['resolve-token.mts'],
  }, null, 2)}\n`);
  writeFileSync(path.join(consumerDir, 'check-token.mjs'), `
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { TokenResolverService } from '@djodjonx/neosyringe-core/analyzer';

const repo = ${JSON.stringify(root)};
const expectedUser = process.argv[2];
const expectedRepo = process.argv[3];
const analyzer = realpathSync(fileURLToPath(import.meta.resolve('@djodjonx/neosyringe-core/analyzer')));
if (analyzer.startsWith(repo + path.sep)) throw new Error('analyzer resolved into the monorepo: ' + analyzer);
const tokenPkg = realpathSync(fileURLToPath(import.meta.resolve('@acme/tokens')));
if (tokenPkg.startsWith(repo + path.sep)) throw new Error('producer resolved into the monorepo: ' + tokenPkg);

const dir = process.cwd();
const configPath = path.join(dir, 'tsconfig.tokens.json');
const read = ts.readConfigFile(configPath, ts.sys.readFile);
if (read.error) {
  console.error('tsconfig');
  process.exit(1);
}
const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dir);
const program = ts.createProgram(parsed.fileNames, parsed.options);
const checker = program.getTypeChecker();
const service = new TokenResolverService(checker);
const file = parsed.fileNames.find((name) => name.endsWith('resolve-token.mts'));
if (!file) {
  console.error('missing resolve-token.mts');
  process.exit(1);
}
const source = program.getSourceFile(file);

function varType(name) {
  let found;
  const visit = (node) => {
    if (found) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.type) {
      found = checker.getTypeFromTypeNode(node.type);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!found) throw new Error('missing type ' + name);
  return found;
}

function ident(name) {
  let found;
  const visit = (node) => {
    if (found) return;
    if (
      ts.isIdentifier(node)
      && node.text === name
      && !(ts.isVariableDeclaration(node.parent) && node.parent.name === node)
    ) {
      found = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!found) throw new Error('missing ident ' + name);
  return found;
}

const userKey = service.getTypeId(varType('userProbe'));
const constKey = service.resolveTokenId(ident('UserToken'));
const repoKey = service.resolveTokenId(ident('UserRepoToken'));
if (userKey !== expectedUser || constKey !== expectedUser) {
  console.error('user key mismatch', userKey, constKey, expectedUser);
  process.exit(1);
}
if (repoKey !== expectedRepo) {
  console.error('repo key mismatch', repoKey, expectedRepo);
  process.exit(1);
}
if (userKey.includes('node_modules') || userKey.includes(dir)) {
  console.error('key contains a path', userKey);
  process.exit(1);
}
console.log(userKey);
`);
  function checkTokens(cwd) {
    return run(process.execPath, [
      path.join(cwd, 'check-token.mjs'),
      userToken.runtimeKey,
      repoToken.runtimeKey,
    ], cwd);
  }
  const first = checkTokens(consumerDir);
  if (first.status !== 0) fail(`producer round trip failed\n${first.output}`);
  const moved = path.join(tmp, 'consumer-moved');
  renameSync(consumerDir, moved);
  const second = checkTokens(moved);
  if (second.status !== 0) fail(`producer round trip after move failed\n${second.output}`);
  const firstKey = first.stdout.trim();
  const secondKey = second.stdout.trim();
  if (firstKey !== userToken.runtimeKey || secondKey !== userToken.runtimeKey) {
    fail(`producer key changed: manifest ${userToken.runtimeKey}, first ${firstKey}, moved ${secondKey}`);
  }
  step(`producer key ${firstKey} stable after move`);
  if (requestedTypeScript === undefined) proveUnsupportedTypeScript(packed, ['7.0.2']);
  proveTsPatch(moved, tsPatchMajor, versions.typescript);
} catch (error) {
  if (error instanceof AboveRange) {
    // the version is outside the range: only the unsupported proof ran
  } else if (!failed) {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    failed = true;
  }
} finally {
  await stopEsbuild?.();
}

/** One consumer per TypeScript version outside the range. Each directory is removed here. */
function proveUnsupportedTypeScript(packed, versionsToProve) {
  const versions = registryDeps();
  const proved = new Set();
  for (const version of versionsToProve) {
    const dir = path.join(tmp, `typescript-${version}`);
    try {
      mkdirSync(dir, { recursive: true });
      const dependencies = { typescript: version, esbuild: versions.esbuild };
      for (const item of packed) dependencies[item.name] = fileSpec(item.tarball);
      writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({
        name: `typescript-${version}`,
        private: true,
        type: 'module',
        dependencies,
      }, null, 2)}\n`);
      const installed = npmInstall(dir, ['--legacy-peer-deps']);
      if (installed.status !== 0) fail(`npm install typescript@${version} failed\n${installed.output}`);
      writeFileSync(path.join(dir, 'container.ts'), [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        'class A {}',
        'export const container = defineBuilderConfig({ injections: [{ token: A }] });',
        '',
      ].join('\n'));
      writeFileSync(path.join(dir, 'tsconfig.json'), `${JSON.stringify({
        compilerOptions: { module: 'esnext', moduleResolution: 'bundler', strict: true },
        include: ['container.ts'],
      }, null, 2)}\n`);
      writeFileSync(path.join(dir, 'build.mjs'), [
        "import * as esbuild from 'esbuild';",
        "import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';",
        'await esbuild.build({',
        '  entryPoints: ["container.ts"],',
        '  bundle: true,',
        '  format: "esm",',
        '  platform: "node",',
        '  write: false,',
        '  plugins: [neoSyringePlugin.esbuild()],',
        '});',
        '',
      ].join('\n'));
      const pluginJson = readJson(path.join(installedPackageDir('@djodjonx/neosyringe-plugin', dir), 'package.json'));
      const range = pluginJson.peerDependencies?.typescript;
      if (typeof range !== 'string' || range === '') fail('installed plugin has no typescript peer');
      const expected = `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${range}; found ${version}. Install a supported version: npm install -D "typescript@${range}".`;
      const built = run(process.execPath, ['build.mjs'], dir);
      if (built.status === 0 || !built.output.includes(expected) || built.output.includes('TypeError')) {
        fail(`esbuild on typescript ${version} did not stop with the message\n${built.output}`);
      }
      const binName = process.platform === 'win32' ? 'neosyringe-check.cmd' : 'neosyringe-check';
      const bin = path.join(dir, 'node_modules/.bin', binName);
      const text = run(bin, [], dir);
      if (text.status !== 1 || !`${text.stdout}\n${text.stderr}`.includes(expected) || text.stderr.includes('TypeError')) {
        fail(`neosyringe-check on typescript ${version} did not print the message\n${text.output}`);
      }
      const json = run(bin, ['--json'], dir);
      let fatal;
      try {
        fatal = JSON.parse(json.stdout).fatal;
      } catch {
        fatal = undefined;
      }
      if (json.status !== 1 || fatal !== expected) {
        fail(`neosyringe-check --json on typescript ${version} fatal is ${String(fatal)}\n${json.output}`);
      }
      const doctor = run(bin, ['doctor'], dir);
      const doctorText = `${doctor.stdout}\n${doctor.stderr}`;
      const ids = ['typescript', 'neosyringe-packages', 'package-exports', 'tsconfig', 'integration'];
      if (
        doctor.status !== 1
        || ids.some((id) => !doctorText.includes(id))
        || !/ERROR\s+typescript:/.test(doctorText)
        || !/unknown\s+tsconfig:/.test(doctorText)
        || doctorText.includes('typescript@latest')
      ) {
        fail(`doctor on typescript ${version} did not report every check\n${doctor.output}`);
      }
      step(`typescript ${version}: build, check and doctor stop with NEO_TYPESCRIPT_UNSUPPORTED`);
      if (Number(version.split('.')[0]) >= 7) {
        proved.add(proveTypeScript7Prototype(dir, version));
        proved.add(proveNoBundlerTypeScript7(dir, version));
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // #104: a 7.x run that skipped a proof leaves the report without its evidence, so it fails.
  for (const version of versionsToProve.filter((item) => item.startsWith('7.'))) {
    for (const proof of [`prototype ${version}`, `no-bundler ${version}`]) {
      if (!proved.has(proof)) fail(`typescript ${version}: the ${proof} proof did not run`);
    }
  }
}

/** The names of the line `Calls absent by name on <version>: \`a\`, \`b\`` of contributing/release/typescript-7.md. */
function recordedAbsentCalls(version) {
  const report = path.join(root, 'contributing/release/typescript-7.md');
  const line = readFileSync(report, 'utf8').split('\n').find((text) => text.startsWith('Calls absent by name on ')) ?? '';
  const recorded = /^Calls absent by name on (\d+\.\d+\.\d+):/.exec(line)?.[1];
  if (recorded !== version) fail(`contributing/release/typescript-7.md records absent calls on ${String(recorded)}, this run is typescript ${version}`);
  const names = [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
  if (names.length === 0) fail('contributing/release/typescript-7.md has no recorded absent call');
  return names;
}

/**
 * #104 A4. Opens a project through `typescript/unstable/sync` of the installed TypeScript 7, gets a source file and its
 * checker, and reads the callee and the constructor parameter of one container with a missing provider and one valid
 * container. Then every call recorded as absent in contributing/release/typescript-7.md must still be absent from that package.
 * Returns the proof name checked by proveUnsupportedTypeScript.
 */
function proveTypeScript7Prototype(dir, version) {
  const calls = recordedAbsentCalls(version);
  const project = path.join(dir, 'prototype');
  mkdirSync(path.join(project, 'src'), { recursive: true });
  writeFileSync(path.join(project, 'src', 'missing.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'interface ILogger { log(message: string): void }',
    'class Service { constructor(private logger: ILogger) {} }',
    'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
    '',
  ].join('\n'));
  writeFileSync(path.join(project, 'src', 'valid.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'class Service {}',
    'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
    '',
  ].join('\n'));
  writeFileSync(path.join(project, 'tsconfig.json'), `${JSON.stringify({
    compilerOptions: { module: 'nodenext', target: 'es2022', strict: true, skipLibCheck: true, noEmit: true },
    include: ['src'],
  }, null, 2)}\n`);
  writeFileSync(path.join(project, 'prototype.mjs'), [
    "import { realpathSync } from 'node:fs';",
    "import { createRequire } from 'node:module';",
    "import { API, Checker, Program } from 'typescript/unstable/sync';",
    "import { SyntaxKind, isCallExpression, isConstructorDeclaration } from 'typescript/unstable/ast';",
    // A relative tsconfig path panics in 7.0.2 (`vfs: path ... is not absolute`); names use `/` on every platform.
    "const cwd = realpathSync(process.cwd()).split('\\\\').join('/');",
    'const calls = process.argv.slice(2);',
    "const api = new API({ cwd });",
    'const files = {};',
    'try {',
    "  const config = `${cwd}/tsconfig.json`;",
    '  const project = api.updateSnapshot({ openProjects: [config] }).getProject(config);',
    "  for (const name of ['missing', 'valid']) {",
    '    const source = project.program.getSourceFile(`${cwd}/src/${name}.ts`);',
    '    let call;',
    '    let parameter;',
    '    const visit = (node) => {',
    '      if (call === undefined && isCallExpression(node)) call = node;',
    '      if (isConstructorDeclaration(node)) parameter = node.parameters[0];',
    '      node.forEachChild(visit);',
    '    };',
    '    source.forEachChild(visit);',
    '    files[name] = {',
    '      sourceFile: source.kind === SyntaxKind.SourceFile,',
    '      callee: project.checker.getSymbolAtLocation(call.expression)?.name ?? null,',
    '      parameter: parameter === undefined ? null : project.checker.getSymbolAtLocation(parameter.type.typeName)?.name ?? null,',
    '    };',
    '  }',
    '} finally {',
    '  api.close();',
    '}',
    "const require = createRequire(import.meta.url);",
    "const subpaths = Object.keys(require('typescript/package.json').exports).filter((key) => key.startsWith('./unstable/'));",
    'const namespace = new Set();',
    'for (const subpath of subpaths) for (const key of Object.keys(await import(`typescript${subpath.slice(1)}`))) namespace.add(key);',
    'const owners = { Program: Program.prototype, Checker: Checker.prototype };',
    "const present = calls.filter((name) => {",
    "  const [owner, member] = name.split('.');",
    "  return owner === 'ts' ? namespace.has(member) : owners[owner] !== undefined && member in owners[owner];",
    '});',
    'console.log(JSON.stringify({ files, present }));',
    '',
  ].join('\n'));
  const ran = run(process.execPath, ['prototype.mjs', ...calls], project);
  let result;
  try {
    result = JSON.parse(ran.stdout.trim().split('\n').at(-1) ?? '');
  } catch {
    result = undefined;
  }
  if (ran.status !== 0 || result === undefined) fail(`prototype on typescript ${version} did not run\n${ran.output}`);
  const { missing, valid } = result.files;
  if (
    !missing?.sourceFile || missing.callee !== 'defineBuilderConfig' || missing.parameter !== 'ILogger'
    || !valid?.sourceFile || valid.callee !== 'defineBuilderConfig' || valid.parameter !== null
  ) {
    fail(`prototype on typescript ${version} did not read the containers: ${JSON.stringify(result.files)}`);
  }
  for (const name of result.present) {
    fail(`recorded absent call ${name} exists on typescript ${version}: update contributing/release/typescript-7.md`);
  }
  step(`typescript ${version}: prototype read both containers; absent: ${calls.join(', ')}`);
  return `prototype ${version}`;
}

/**
 * #134: the documented no-bundler build, `neosyringe-tsc-guard && tsc`, stops on TypeScript 7 with NEO_TYPESCRIPT_UNSUPPORTED.
 * `tsc` 7 is native and loads no transformer, so a bare `tsc` still exits 0 and the program throws at start: that limit is
 * pinned here too, so contributing/release/typescript-7.md changes when it does.
 * Returns the proof name checked by proveUnsupportedTypeScript.
 */
function proveNoBundlerTypeScript7(dir, version) {
  const installed = npmInstall(dir, ['--legacy-peer-deps', 'ts-patch@4.0.1']);
  if (installed.status !== 0) fail(`ts-patch@4.0.1 install on typescript ${version} failed\n${installed.output}`);
  const patched = run('npx', ['--no-install', 'ts-patch', 'install', '-s'], dir);
  if (patched.status === 0 || !patched.output.includes("reading 'LineFeed'")) {
    fail(`ts-patch install on typescript ${version} no longer fails as recorded\n${patched.output}`);
  }
  const project = path.join(dir, 'no-bundler');
  mkdirSync(path.join(project, 'src'), { recursive: true });
  writeFileSync(path.join(project, 'src', 'main.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'class A {}',
    'export const container = defineBuilderConfig({ injections: [{ token: A }] });',
    'console.log(container.resolve(A) instanceof A);',
    '',
  ].join('\n'));
  writeFileSync(path.join(project, 'tsconfig.json'), `${JSON.stringify({
    compilerOptions: {
      rootDir: 'src',
      outDir: 'dist',
      module: 'nodenext',
      target: 'es2022',
      strict: true,
      skipLibCheck: true,
      plugins: [{ transform: '@djodjonx/neosyringe-plugin/transformer', transformProgram: true }],
    },
    include: ['src'],
  }, null, 2)}\n`);
  const range = readJson(path.join(installedPackageDir('@djodjonx/neosyringe-plugin', dir), 'package.json')).peerDependencies?.typescript;
  if (typeof range !== 'string' || range === '') fail('installed plugin has no typescript peer');
  const expected = `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${range}; found ${version}. Install a supported version: npm install -D "typescript@${range}".`;
  const script = run('npm', ['pkg', 'set', 'scripts.build=neosyringe-tsc-guard && tsc -p no-bundler/tsconfig.json'], dir);
  if (script.status !== 0) fail(`npm pkg set scripts.build failed\n${script.output}`);
  const emitted = path.join(project, 'dist', 'main.js');
  const built = run('npm', ['run', 'build'], dir);
  if (built.status === 0 || !built.output.includes(expected) || built.output.includes('TypeError') || existsSync(emitted)) {
    fail(`the documented build on typescript ${version} did not stop with the message\n${built.output}`);
  }
  step(`typescript ${version}: the documented no-bundler build stops with NEO_TYPESCRIPT_UNSUPPORTED`);
  // The limit: a bare `tsc` runs no NeoSyringe code, so it exits 0 and the program throws at start.
  const tscRun = run(path.join(dir, 'node_modules/.bin/tsc'), ['-p', 'tsconfig.json'], project);
  if (tscRun.status !== 0) fail(`bare tsc on typescript ${version} no longer exits 0 as recorded\n${tscRun.output}`);
  if (!readFileSync(emitted, 'utf8').includes('defineBuilderConfig')) fail(`bare tsc on typescript ${version} transformed ${emitted}`);
  const executed = run(process.execPath, [emitted], project);
  if (executed.status !== 1 || !executed.output.includes('NeoSyringe: defineBuilderConfig() called at runtime')) {
    fail(`the program of a bare tsc on typescript ${version} no longer throws as recorded\n${executed.output}`);
  }
  step(`typescript ${version}: a bare tsc still exits 0 and the program throws (recorded limit)`);
  return `no-bundler ${version}`;
}

/**
 * The in-range consumer. Installs `ts-patch@<major>`, patches, then `tsc` with the transformer.
 * Major 3 also proves that ts-patch 4 refuses this TypeScript, in its own directory.
 */
function proveTsPatch(dir, major, typescriptVersion) {
  const installed = npmInstall(dir, [`ts-patch@${major}`]);
  if (installed.status !== 0 || installed.output.includes('ERESOLVE')) fail(`ts-patch@${major} install failed\n${installed.output}`);
  const patched = run('npx', ['--no-install', 'ts-patch', 'install', '-s'], dir);
  if (patched.status !== 0 || patched.output.includes('PatchError')) {
    fail(`ts-patch install on ${typescriptVersion} failed\n${patched.output}`);
  }
  const checked = run('npx', ['--no-install', 'ts-patch', 'check'], dir);
  if (checked.status !== 0 || checked.output.includes('PatchError') || !checked.output.includes('is patched')) {
    fail(`ts-patch check on ${typescriptVersion} failed\n${checked.output}`);
  }
  // .mts: scripts/ci/consumer-dist.mjs:291 writes the consumer package.json with no "type" field.
  writeFileSync(path.join(dir, 'patch-app.mts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    "class Greeter { hello(): string { return 'hello'; } }",
    'export const container = defineBuilderConfig({ injections: [{ token: Greeter }] });',
    'console.log(container.resolve(Greeter).hello());',
    '',
  ].join('\n'));
  writeFileSync(path.join(dir, 'tsconfig.patch.json'), `${JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'Node16',
      moduleResolution: 'Node16',
      strict: true,
      skipLibCheck: true,
      types: [],
      outDir: 'patch-out',
      plugins: [{ transform: '@djodjonx/neosyringe-plugin/transformer', transformProgram: true }],
    },
    files: ['patch-app.mts'],
  }, null, 2)}\n`);
  // The documented build script: the guard runs before tsc, and must let a supported TypeScript through.
  const script = run('npm', ['pkg', 'set', 'scripts.build=neosyringe-tsc-guard && tsc -p tsconfig.patch.json'], dir);
  if (script.status !== 0) fail(`npm pkg set scripts.build failed\n${script.output}`);
  const compiled = run('npm', ['run', 'build'], dir);
  if (compiled.status !== 0) fail(`the documented build with ts-patch@${major} failed\n${compiled.output}`);
  const emitted = path.join(dir, 'patch-out', 'patch-app.mjs');
  const text = readFileSync(emitted, 'utf8');
  if (text.includes('defineBuilderConfig')) fail(`defineBuilderConfig left in ${emitted}`);
  const ran = run(process.execPath, [emitted], dir);
  if (ran.status !== 0 || ran.stdout.trim() !== 'hello') fail(`emitted program did not print hello\n${ran.output}`);
  step(`ts-patch@${major} patched typescript ${typescriptVersion} and the documented build printed hello`);
  if (major === 3) proveWrongTsPatch(typescriptVersion);
}

/** ts-patch 4 on the TypeScript 5.9 line refuses by PatchError text, not by exit code. `ts-patch install` (no -s) and `ts-patch check` both print PatchError; check does not say "is patched". */
function proveWrongTsPatch(version) {
  const dir = path.join(tmp, 'ts-patch-wrong-major');
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({
      name: 'ts-patch-wrong',
      private: true,
      dependencies: { typescript: version, 'ts-patch': '4' },
    }, null, 2)}\n`);
    const installed = npmInstall(dir, ['--legacy-peer-deps']);
    if (installed.status !== 0) fail(`ts-patch@4 install on ${version} failed\n${installed.output}`);
    const patched = run('npx', ['--no-install', 'ts-patch', 'install'], dir);
    if (!patched.output.includes('PatchError')) {
      fail(`ts-patch@4 on typescript ${version} did not refuse\n${patched.output}`);
    }
    const checked = run('npx', ['--no-install', 'ts-patch', 'check'], dir);
    if (!checked.output.includes('PatchError') || checked.output.includes('is patched')) {
      fail(`ts-patch@4 check on typescript ${version} did not refuse\n${checked.output}`);
    }
    step(`ts-patch@4 on typescript ${version} refused with PatchError`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
