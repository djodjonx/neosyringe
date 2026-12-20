// The analysis cost bench: what `Analyzer` costs on an open view, for the classic and the native binding.
// Used by tests/bench/analysis-cost.mjs, scripts/ci/lib/analysis-budget.mjs and tests/ci/analysis-cost-bench.test.ts.
//
// Loader. The bindings, the analyzer and the golden corpus helpers are TypeScript sources that core's dist does not export. `loadCompilers`
// bundles them with esbuild (a devDependency of `@djodjonx/neosyringe-plugin`, as tests/bench/compile-cost.mjs does) into a temp directory,
// with `typescript` and `typescript-native` external and symlinked from packages/core/node_modules. The CLI and the unit tests call it.
// Nothing under packages/*/src changes, and the bundle is deleted by `dispose()`.
//
// Projects. `golden` is the whole golden corpus (every case of `goldenCases()`, one view each); `generated-<n>` is one project of n registrations.
// What a row holds, for REPETITIONS timed runs after WARMUPS warm-up runs (the median of the timed ones):
// - files: the root files of the project; for `golden`, the sum over the cases.
// - analysisMs: `extractAll()` then `extractAllErrors()` of `new Analyzer(view, context)` on an open view (the golden.ts path); for `golden`, the sum over the cases.
// - sessionOpenMs: the time to open the views. Classic: `ts.createProgram` and `viewOf`. Native: the compiler process, the snapshot and `viewOf`
//   (one process per run serves every case of `golden`).
// - compilerCalls: the method calls on `view.syntax` and `view.semantics`, counted by tests/bench/lib/counting-view.mjs in a run of its own.
// Each run opens a fresh program: the analyzer keeps its snapshot per program, so a second analysis of one view would read the cache.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { countingView } from './counting-view.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const core = path.join(root, 'packages/core');

/** The registrations of the large project. The budget reads the row named `generated-<REGISTRATIONS_LARGE>`. */
export const REGISTRATIONS_LARGE = 500;
export const REPETITIONS = 5;
export const WARMUPS = 1;
export const BINDINGS = Object.freeze(['typescript-classic', 'typescript-native']);
export const GOLDEN_PROJECT = 'golden';

/** The name of the row of the generated project of `registrations`. */
export function generatedName(registrations) {
  return `generated-${registrations}`;
}

export const LARGE_PROJECT = generatedName(REGISTRATIONS_LARGE);

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Bundles the code under test and imports it. The result holds the modules (`Analyzer`, the two binding factories, the corpus helpers,
 * `ts`, and the `typescript-native` modules) and `dispose()`, which deletes the bundle.
 */
export async function loadCompilers() {
  const esbuild = createRequire(path.join(root, 'packages/unplugin/package.json'))('esbuild');
  const outdir = mkdtempSync(path.join(tmpdir(), 'analysis-bench-bundle-'));
  const dispose = () => rmSync(outdir, { recursive: true, force: true });
  try {
    for (const name of ['typescript', 'typescript-native']) {
      mkdirSync(path.join(outdir, 'node_modules'), { recursive: true });
      symlinkSync(path.join(core, 'node_modules', name), path.join(outdir, 'node_modules', name));
    }
    const from = (file) => JSON.stringify(path.join(root, file));
    const outfile = path.join(outdir, 'analysis-bench.mjs');
    await esbuild.build({
      stdin: {
        contents: [
          `export { Analyzer } from ${from('packages/core/src/analyzer/index.ts')};`,
          `export { createClassicBinding } from ${from('packages/core/src/bindings/typescript-classic/index.ts')};`,
          `export { createNativeBinding } from ${from('packages/core/src/bindings/typescript-native/index.ts')};`,
          `export * as corpus from ${from('tests/e2e/helpers/golden-corpus.ts')};`,
          `export { default as ts } from 'typescript';`,
          `export * as sync from 'typescript-native/sync';`,
          `export * as ast from 'typescript-native/ast';`,
          `export * as is from 'typescript-native/ast/is';`,
          `export * as fs from 'typescript-native/fs';`,
        ].join('\n'),
        resolveDir: root,
        sourcefile: 'analysis-bench-entry.ts',
        loader: 'ts',
      },
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile,
      external: ['typescript', 'typescript-native', 'typescript-native/*'],
      plugins: [
        {
          // golden-corpus.ts finds the repository from `import.meta.url`, which is the bundle once bundled: keep it the source file's.
          name: 'source-url',
          setup(build) {
            build.onLoad({ filter: /golden-corpus\.ts$/ }, (args) => ({
              contents: readFileSync(args.path, 'utf8').replaceAll('import.meta.url', JSON.stringify(pathToFileURL(args.path).href)),
              loader: 'ts',
            }));
          },
        },
      ],
      logLevel: 'silent',
    });
    const modules = await import(pathToFileURL(outfile).href);
    return { ...modules, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

/** A project of `registrations` services in `dir`: `services.ts` holds the classes (every odd one injects the one before), `container.ts` registers them all. */
export function writeGeneratedProject(dir, registrations, { noLib = false } = {}) {
  mkdirSync(dir, { recursive: true });
  const names = Array.from({ length: registrations }, (_, index) => `S${index}`);
  const classes = names.map((name, index) => (index % 2 === 1 ? `export class ${name} { constructor(public dep: ${names[index - 1]}) {} }` : `export class ${name} {}`));
  writeFileSync(path.join(dir, 'services.ts'), `${classes.join('\n')}\n`);
  writeFileSync(
    path.join(dir, 'container.ts'),
    [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      `import { ${names.join(', ')} } from './services';`,
      `export const container = defineBuilderConfig({ name: 'Generated', injections: [${names.map((name) => `{ token: ${name} }`).join(', ')}] });`,
      '',
    ].join('\n'),
  );
  const config = path.join(dir, 'tsconfig.json').split(path.sep).join('/');
  writeJson(config, {
    compilerOptions: {
      target: 'ESNext',
      module: 'ESNext',
      moduleResolution: 'bundler',
      esModuleInterop: true,
      experimentalDecorators: true,
      strict: true,
      skipLibCheck: true,
      types: [],
      ...(noLib ? { noLib: true } : {}),
      paths: { '@djodjonx/neosyringe': [path.join(root, 'packages/neosyringe/src').split(path.sep).join('/')] },
    },
    files: ['container.ts', 'services.ts'],
  });
  return { config, root: dir };
}

function parseConfig(loaded, config, label) {
  const { ts } = loaded;
  const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  if (parsed === undefined) throw new Error(`${label}: the tsconfig did not parse`);
  return parsed;
}

/** One case of a project: the tsconfig the two bindings open, the root its ids are measured from, and how strict the analysis is. */
function caseOf(loaded, config, caseRoot, validation, label) {
  const parsed = parseConfig(loaded, config, label);
  return { config, root: caseRoot, validation, files: parsed.fileNames.length, parsed };
}

function goldenProject(loaded, scratch) {
  const { corpus } = loaded;
  const cases = corpus.goldenCases().map((golden) => {
    const dir = path.join(scratch, 'golden', golden.name);
    const config = path.join(dir, 'tsconfig.json').split(path.sep).join('/');
    writeJson(config, {
      extends: corpus.TSCONFIG.split(path.sep).join('/'),
      include: [],
      files: [corpus.entryOf(golden).split(path.sep).join('/')],
    });
    // The one case analysed in `compatible` mode: `NEO_CLOSED_REQUIRES_STRICT` fires nowhere else (as golden.ts does).
    const validation = golden.name === 'diag-NEO_CLOSED_REQUIRES_STRICT' ? 'compatible' : 'strict';
    return caseOf(loaded, config, corpus.GOLDEN_ROOT, validation, golden.name);
  });
  return { name: GOLDEN_PROJECT, cwd: corpus.GOLDEN_ROOT, cases };
}

function generatedProject(loaded, scratch, registrations, options = {}) {
  const name = generatedName(registrations);
  const written = writeGeneratedProject(path.join(scratch, name), registrations, options);
  return { name, cwd: written.root, cases: [caseOf(loaded, written.config, written.root, 'strict', name)] };
}

/** Opens one view of a case in `binding`. Returns the view and what releases it. */
function openView(loaded, binding, api, one) {
  if (binding === 'typescript-classic') {
    const program = loaded.ts.createProgram({ rootNames: one.parsed.fileNames, options: one.parsed.options });
    const view = loaded.createClassicBinding(loaded.ts).viewOf(program);
    return { view, release: () => view.close() };
  }
  const snapshot = api.createSnapshot({ openProjects: [one.config] });
  try {
    const project = snapshot.getProjects()[0];
    if (project === undefined) throw new Error(`${one.config}: the native project did not open`);
    const view = loaded.createNativeBinding({ sync: loaded.sync, ast: loaded.ast, is: loaded.is, fs: loaded.fs }).viewOf(project.program);
    return {
      view,
      release: () => {
        view.close();
        snapshot.dispose();
      },
    };
  } catch (error) {
    snapshot.dispose();
    throw error;
  }
}

/** The analysis the row times. A refusal (a diagnostic case throws from `extractAll`) is part of the work, not a failure. */
function analyze(loaded, view, one) {
  const analyzer = new loaded.Analyzer(view, { root: one.root, validation: one.validation });
  for (const read of [() => analyzer.extractAll(), () => analyzer.extractAllErrors()]) {
    try {
      read();
    } catch {
      // The analyzer refused this case; the other binding refuses it too.
    }
  }
}

function startNative(loaded, project) {
  return new loaded.sync.API({ cwd: project.cwd });
}

/** One run over every case of the project: the time to open the views and the time of the analysis. Everything it opens is released. */
function runOnce(loaded, binding, project) {
  let openMs = 0;
  let analysisMs = 0;
  const started = performance.now();
  const api = binding === 'typescript-native' ? startNative(loaded, project) : undefined;
  openMs += performance.now() - started;
  try {
    for (const one of project.cases) {
      const t0 = performance.now();
      const opened = openView(loaded, binding, api, one);
      const t1 = performance.now();
      try {
        analyze(loaded, opened.view, one);
        analysisMs += performance.now() - t1;
      } finally {
        opened.release();
      }
      openMs += t1 - t0;
    }
  } finally {
    api?.close();
  }
  return { openMs, analysisMs };
}

/** The method calls one analysis of the whole project makes on `syntax` and `semantics`. */
function callsOf(loaded, binding, project) {
  let total = 0;
  const api = binding === 'typescript-native' ? startNative(loaded, project) : undefined;
  try {
    for (const one of project.cases) {
      const opened = openView(loaded, binding, api, one);
      try {
        const counted = countingView(opened.view);
        analyze(loaded, counted.view, one);
        total += counted.calls();
      } finally {
        opened.release();
      }
    }
  } finally {
    api?.close();
  }
  return total;
}

function rowOf(loaded, binding, project, repetitions, warmups) {
  const opens = [];
  const analyses = [];
  for (let run = 0; run < warmups + repetitions; run += 1) {
    const sample = runOnce(loaded, binding, project);
    if (run < warmups) continue;
    opens.push(sample.openMs);
    analyses.push(sample.analysisMs);
  }
  return {
    binding,
    project: project.name,
    files: project.cases.reduce((sum, one) => sum + one.files, 0),
    analysisMs: median(analyses),
    compilerCalls: callsOf(loaded, binding, project),
    sessionOpenMs: median(opens),
  };
}

/**
 * The `AnalysisCost[]` of the bench: one row per project (`golden` when asked, then `generated-<n>` for each n) and binding.
 * `registrations` lists the sizes of the generated projects.
 */
export async function measureAnalysisCost(loaded, options = {}) {
  const { registrations = [REGISTRATIONS_LARGE], repetitions = REPETITIONS, warmups = WARMUPS, golden = true } = options;
  const scratch = mkdtempSync(path.join(tmpdir(), 'analysis-bench-'));
  try {
    const projects = [];
    if (golden) projects.push(goldenProject(loaded, scratch));
    for (const size of registrations) projects.push(generatedProject(loaded, scratch, size));
    return projects.flatMap((project) => BINDINGS.map((binding) => rowOf(loaded, binding, project, repetitions, warmups)));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * The compiler calls of one analysis of the generated project of `registrations`, in `binding`.
 * With `noLib` the project reads no default library: the two compilers ship different library files, and the analyzer reads their
 * declarations (`syntax.hasFact` 192 calls on the classic library, 220 on the native one, on 5 registrations), so the counts of the
 * two bindings are equal only on a project with no library.
 */
export async function countCalls(loaded, binding, registrations, options = {}) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'analysis-bench-'));
  try {
    return callsOf(loaded, binding, generatedProject(loaded, scratch, registrations, options));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The nodes (registered tokens) the analysis of the generated project of `registrations` finds, in `binding`. */
export async function countRegistrations(loaded, binding, registrations) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'analysis-bench-'));
  try {
    const project = generatedProject(loaded, scratch, registrations);
    const api = binding === 'typescript-native' ? startNative(loaded, project) : undefined;
    try {
      const one = project.cases[0];
      const opened = openView(loaded, binding, api, one);
      try {
        const graphs = new loaded.Analyzer(opened.view, { root: one.root, validation: one.validation }).extractAll();
        return graphs.reduce((sum, graph) => sum + [...graph.nodes].length, 0);
      } finally {
        opened.release();
      }
    } finally {
      api?.close();
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
