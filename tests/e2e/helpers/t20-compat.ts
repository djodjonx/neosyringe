import path from 'node:path';
import ts from 'typescript';
import { assertDistFresh } from './execute-fixture';
import { closeView, openProgramView, optionsFrom } from './program-view';
import type { CompilerBinding, ProgramView } from '../../../packages/core/src/compiler';

// Runs the built core with `validation: 'compatible'`. The plugin has no such path:
// packages/unplugin/src/session.ts:527 builds its Analyzer without options.
const COMPAT_FILE = path.join(process.cwd(), 'tests/e2e/fixtures/t20-compat-program.ts').replace(/\\/g, '/');

export type CompatOutcome =
  | { phase: 'build'; errors: string[] }
  | { phase: 'runtime'; error: string }
  | { phase: 'ok'; value: unknown; warnings: string[] };

interface CompatGraph {
  errors?: { message: string; severity?: 'error' | 'warning' }[];
  sourceFileName?: string;
  variableStatementStart?: number;
  defineBuilderConfigStart?: number;
  defineBuilderConfigEnd?: number;
}

interface CoreAnalyzerModule {
  Analyzer: new (program: ProgramView, context: { root: string; validation: 'strict' | 'compatible' }) => {
    extractAll(): CompatGraph[];
  };
}

/** The built core selects its binding from the compiler it finds, as the plugin and the CLI do. */
interface CoreContextModule {
  selectBinding(): { binding: CompilerBinding } | { unsupported: string };
}

interface CoreGeneratorModule {
  Generator: new (
    graph: CompatGraph,
    options: { directSymbolNames: boolean; debugHelpers: boolean; testOverrides: boolean },
  ) => { generate(): string; generateInstantiation(): string };
}

/** The program of `source` as the binding of the built core reads it. */
function viewFor(binding: CompilerBinding, source: string): ProgramView {
  const options = optionsFrom({
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    paths: { '@djodjonx/neosyringe': [path.join(process.cwd(), 'packages/neosyringe/src')] },
  }, binding);
  return openProgramView({ files: { [COMPAT_FILE]: source }, roots: [COMPAT_FILE], options }, binding);
}

/** Analyzes with `validation: 'compatible'`, generates like the plugin does, runs `run()`. */
export async function executeCompatible(source: string, testOverrides: boolean): Promise<CompatOutcome> {
  assertDistFresh(path.join(process.cwd(), 'packages/core/dist/analyzer/index.mjs'), path.join(process.cwd(), 'packages/core/src'));
  const analyzerModule = await import('../../../packages/core/dist/analyzer/index.mjs') as unknown as CoreAnalyzerModule;
  const generatorModule = await import('../../../packages/core/dist/generator/index.mjs') as unknown as CoreGeneratorModule;
  const contextModule = await import('../../../packages/core/dist/TSContext.mjs') as unknown as CoreContextModule;
  const picked = contextModule.selectBinding();
  if ('unsupported' in picked) throw new Error(picked.unsupported);
  const view = viewFor(picked.binding, source);
  let graphs: CompatGraph[];
  try {
    graphs = new analyzerModule.Analyzer(view, { root: process.cwd(), validation: 'compatible' }).extractAll();
  } finally {
    closeView(view);
    picked.binding.close?.();
  }
  const all = graphs.flatMap((graph) => graph.errors ?? []);
  const errors = all.filter((error) => error.severity !== 'warning').map((error) => error.message);
  if (errors.length > 0) return { phase: 'build', errors };
  const warnings = all.filter((error) => error.severity === 'warning').map((error) => error.message);

  let transformed = source;
  const spliced = [...graphs]
    .filter((graph) => graph.variableStatementStart !== undefined)
    .sort((a, b) => (b.variableStatementStart ?? 0) - (a.variableStatementStart ?? 0));
  for (const graph of spliced) {
    const start = graph.variableStatementStart ?? 0;
    const declarationEnd = graph.defineBuilderConfigStart ?? start;
    const end = graph.defineBuilderConfigEnd ?? start;
    const generator = new generatorModule.Generator(graph, { directSymbolNames: true, debugHelpers: false, testOverrides });
    const declaration = transformed.slice(start, declarationEnd);
    transformed = `${transformed.slice(0, start)}${generator.generate()}\n${declaration}${generator.generateInstantiation()}${transformed.slice(end)}`;
  }

  const javascript = ts.transpileModule(transformed, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const record: { exports: { run?: () => unknown } } = { exports: {} };
  const execute = new Function('module', 'exports', 'require', javascript) as (
    module: typeof record,
    exports: typeof record.exports,
    require: (specifier: string) => unknown,
  ) => void;
  try {
    execute(record, record.exports, () => ({}));
    const run = record.exports.run;
    if (typeof run !== 'function') return { phase: 'runtime', error: 'fixture did not export run' };
    return { phase: 'ok', value: await run(), warnings };
  } catch (error) {
    return { phase: 'runtime', error: error instanceof Error ? error.message : String(error) };
  }
}
