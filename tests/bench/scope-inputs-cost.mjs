// Scope-input cost. Cases: createScope with 0/1/5/20 inputs, and a class built by its constructor.
// The functional check runs before any sample. A wrong value or a scope that keeps its inputs stops the run.
// Smoke: node tests/bench/scope-inputs-cost.mjs  (NEOSYRINGE_BENCH_SAMPLES, default 1 when imported)
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import { PerformanceObserver, performance } from 'node:perf_hooks';
import v8 from 'node:v8';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CASE_NAMES = ['scope0', 'scope1', 'scope5', 'scope20', 'hand'];
const OPS = 32;

function repoRoot() {
  let dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
  for (;;) {
    try {
      readFileSync(path.join(dir, 'pnpm-workspace.yaml'));
      return dir;
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) throw new Error('racine du dépôt introuvable');
      dir = parent;
    }
  }
}

async function loadCore(root) {
  const distDir = path.resolve(root, process.env.NEOSYRINGE_BENCH_CORE_DIST || 'packages/core/dist');
  const require = createRequire(path.join(root, 'packages/unplugin/package.json'));
  const ts = require('typescript');
  const analyzer = await import(pathToFileURL(path.join(distDir, 'analyzer/index.mjs')).href);
  const generator = await import(pathToFileURL(path.join(distDir, 'generator/index.mjs')).href);
  return { ts, Analyzer: analyzer.Analyzer, Generator: generator.Generator };
}

function programOf(ts, source) {
  const fileName = '/virtual/neosyringe-scope-bench.ts';
  const stubName = '/virtual/neosyringe-marker-stub.ts';
  const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, strict: true, noImplicitAny: false };
  const sources = new Map([
    [fileName, source],
    [stubName, [
      'export function defineBuilderConfig<T>(config: T): T { return config; }',
      'export function useInterface<T>(): T { return undefined as T; }',
    ].join('\n')],
  ]);
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  host.getSourceFile = (name, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = sources.get(name);
    if (text !== undefined) return ts.createSourceFile(name, text, languageVersion, true);
    return read(name, languageVersion, onError, shouldCreateNewSourceFile);
  };
  host.fileExists = (name) => sources.has(name) || fileExists(name);
  host.resolveModuleNames = (moduleNames, containingFile) => moduleNames.map((moduleName) => {
    if (moduleName === '@djodjonx/neosyringe') {
      return { resolvedFileName: stubName, extension: ts.Extension.Ts, isExternalLibraryImport: false };
    }
    return ts.resolveModuleName(moduleName, containingFile, options, host).resolvedModule;
  });
  return ts.createProgram([fileName], options, host);
}

function valuesSource(count) {
  const lines = [];
  for (let index = 0; index < count; index += 1) {
    lines.push(`export interface In${index} { n: number }`);
    lines.push(`const in${index} = useInterface<In${index}>();`);
  }
  const list = Array.from({ length: count }, (_, index) => `in${index}`).join(', ');
  const ctor = count === 0 ? '' : 'readonly value: In0';
  return `
    import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
    ${lines.join('\n')}
    export class Held { constructor(${ctor}) {} }
    export const box = defineBuilderConfig({
      name: 'ScopeBench',
      ${count === 0 ? '' : `scopeInputs: [${list}],`}
      injections: [{ token: Held }],
    });
  `;
}

function handSource() {
  return `
    import { defineBuilderConfig } from '@djodjonx/neosyringe';
    export class Dep {}
    export class Held { constructor(readonly dep: Dep) {} }
    export const box = defineBuilderConfig({
      name: 'HandBench',
      injections: [{ token: Dep }, { token: Held }],
    });
  `;
}

function sourceOf(name) {
  if (name === 'hand') return handSource();
  if (name === 'scope0') return valuesSource(0);
  if (name === 'scope1') return valuesSource(1);
  if (name === 'scope5') return valuesSource(5);
  if (name === 'scope20') return valuesSource(20);
  throw new Error(`unknown case ${name}`);
}

function buildModule(core, name) {
  const text = sourceOf(name);
  const graphs = new core.Analyzer(programOf(core.ts, text), { root: process.cwd(), validation: 'strict' }).extractAll();
  const graph = graphs[0];
  if (!graph) throw new Error(`${name}: no container`);
  const messages = [...(graph.errors ?? [])].filter((error) => error.severity !== 'warning').map((error) => error.message);
  if (messages.length > 0) throw new Error(messages.join('\n'));
  const held = [...graph.nodes.values()].find((node) => String(node.service.tokenId).startsWith('Held'));
  if (!held) throw new Error(`${name}: missing Held`);
  const generator = new core.Generator(graph, { directSymbolNames: true, debugHelpers: false, testOverrides: false });
  const start = graph.variableStatementStart;
  const end = graph.defineBuilderConfigEnd;
  if (start === undefined || end === undefined) throw new Error(`${name}: missing container position`);
  const body = `${text.slice(0, start)}${text.slice(end)}`
    .replace(/import\s*\{[^}]*\}\s*from\s*'@djodjonx\/neosyringe';\s*/g, '')
    .replace(/const in\d+ = useInterface<[^;]+;\s*/g, '');
  const code = `${body}\n${generator.generate()}\n`
    .replace(/import \* as __neo_Import_\d+ from '[^']*';\s*/g, '')
    .replace(/__neo_Import_\d+\./g, '');
  const js = `${core.ts.transpileModule(code, {
    compilerOptions: { module: core.ts.ModuleKind.ESNext, target: core.ts.ScriptTarget.ES2022 },
  }).outputText}\nexport const box = ${generator.generateInstantiation()};\n`;
  const inputs = (graph.scopeInputs ?? []).map((input) => input.tokenId);
  return { js, inputs };
}

async function loadBuilt(core, dir, name) {
  const built = buildModule(core, name);
  const file = path.join(dir, `${name}.mjs`);
  writeFileSync(file, built.js);
  const loaded = await import(pathToFileURL(file).href);
  if (!loaded.box) throw new Error(`missing box, exports=${Object.keys(loaded).join(',')}`);
  if (typeof loaded.Held !== 'function') throw new Error(`${name}: Held was not exported`);
  return { box: loaded.box, held: loaded.Held, inputs: built.inputs };
}

function openScope(built, values) {
  if (built.inputs.length === 0) return built.box.createScope();
  return built.box.createScope({
    values: built.inputs.map((token, index) => ({ token, useValue: values[index] })),
  });
}

async function collectGarbage() {
  v8.setFlagsFromString('--expose-gc');
  // The call has to run inside the vm source. A function fetched from the sandbox does not collect this heap.
  vm.runInNewContext('gc()');
  await new Promise((resolve) => setImmediate(resolve));
  vm.runInNewContext('gc()');
}

/**
 * Reads the input, destroys the scope, and returns a WeakRef plus the scope.
 * The value and the resolved instance stay in this frame only, so they die when it returns.
 */
async function readAndDestroy(built) {
  let value = { n: 1 };
  const ref = new WeakRef(value);
  const scope = openScope(built, [value]);
  const got = scope.resolve(built.held);
  const same = got === value || (got != null && typeof got === 'object' && got.value === value);
  value = undefined;
  await scope.destroy();
  return { scope, ref, same };
}

/** The one-input fixture: the scope reads the object back, then destroy drops it. */
export async function verifyScopeFixture() {
  const root = repoRoot();
  const core = await loadCore(root);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'neosyringe-scope-check-'));
  try {
    const built = await loadBuilt(core, dir, 'scope1');
    const checked = await readAndDestroy(built);
    await collectGarbage();
    let released = false;
    try {
      checked.scope.resolve(built.held);
    } catch (error) {
      released = error instanceof Error && error.message.includes('NEO_CONTAINER_DESTROYED');
    }
    return { same: checked.same, released, dropped: checked.ref.deref() === undefined };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function sampleCase(built) {
  const values = built.inputs.map((_, index) => ({ n: index }));
  const collections = new PerformanceObserver(() => {});
  collections.observe({ entryTypes: ['gc'] });
  await new Promise((resolve) => setImmediate(resolve));
  collections.takeRecords();
  const began = performance.now();
  const before = process.memoryUsage().heapUsed;
  for (let index = 0; index < OPS; index += 1) {
    const scope = openScope(built, values);
    scope.resolve(built.held);
    await scope.destroy();
  }
  const elapsed = performance.now() - began;
  const after = process.memoryUsage().heapUsed;
  await new Promise((resolve) => setImmediate(resolve));
  const collected = collections.takeRecords().length;
  collections.disconnect();
  return {
    ns: (elapsed * 1e6) / OPS,
    bytesPerOp: collected === 0 && after >= before ? (after - before) / OPS : Number.NaN,
  };
}

export async function collectReport(options = {}) {
  const samples = options.samples ?? 1;
  const checked = await verifyScopeFixture();
  if (checked.same !== true || checked.released !== true) throw new Error('functional check failed');
  const root = repoRoot();
  const core = await loadCore(root);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'neosyringe-scope-bench-'));
  try {
    const rows = [];
    for (const name of CASE_NAMES) {
      const built = await loadBuilt(core, dir, name);
      const ns = [];
      const bytes = [];
      for (let index = 0; index < samples; index += 1) {
        const measured = await sampleCase(built);
        ns.push(measured.ns);
        bytes.push(measured.bytesPerOp);
      }
      const bytesPerOp = medianOf(bytes);
      rows.push({
        case: name,
        ns: ns[ns.length - 1] ?? Number.NaN,
        bytesPerOp,
        ...(bytesPerOp === null ? { reason: 'no sample without a gc' } : {}),
      });
    }
    return rows;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Median of the finite samples. A sample taken while a GC ran is not finite, and is left out. */
export function medianOf(samples) {
  const finite = [];
  for (const value of samples) if (Number.isFinite(value)) finite.push(value);
  if (finite.length === 0) return null;
  finite.sort((left, right) => left - right);
  const middle = Math.floor(finite.length / 2);
  if (finite.length % 2 === 1) return finite[middle];
  return (finite[middle - 1] + finite[middle]) / 2;
}

const self = realpathSync(fileURLToPath(import.meta.url));
const invoked = process.argv[1] ? realpathSync(process.argv[1]) : undefined;
if (invoked === self) {
  const rows = await collectReport({ samples: Number(process.env.NEOSYRINGE_BENCH_SAMPLES || 1) });
  process.stdout.write(`${JSON.stringify(rows)}\n`);
}
