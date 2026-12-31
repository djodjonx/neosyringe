import type { ProgramView, SourceFileRef, Syntax } from '../compiler';
import type { AnalysisError, ConfigCollection, ConfigGraph, DependencyGraph, LocatedError } from './types';
import { assertAnalysisContext, type AnalysisContext } from '../model/analysisContext';
import { ConfigCollector } from './collectors';
import { TokenResolver } from './resolvers';
import {
  CompositeValidator,
  CycleValidator,
  DependencyAnalyzer,
  DisposableTransientCaptureValidator,
  DuplicateValidator,
  MissingDependencyValidator,
  TypeValidator,
  type ValidationContext,
} from './validators';
import { endRegistrations, type EndRegistrations } from './validators/partialDuplicates';
import { placeCaptures } from './validators/capturePlace';
import { CycleError, ErrorFormatter } from './errors';
import { UNSUPPORTED_SHAPE_MESSAGE } from './errors/registrationErrors';
import { createOtherSpellings, type OtherSpellings, type RegistrationReads } from './collectors/otherSpellings';
import { TokenResolverService, namesClass } from './shared';
import { createCompilerTable, type CompilerTable } from './compilerTable';
import { graphsFromSnapshot, mergedGraphFromSnapshot, placeOfContainer } from './graphAdapter';
import { stampErrors, stampGraph } from './shared/plainFacts';
import { nameRefusals, withUnresolvedImports } from './shared/unresolvedImports';

/** A memo that also remembers a failure, so a second read throws the same error instead of recomputing. */
class Memo<T> {
  private state: { ok: true; value: T } | { ok: false; error: unknown } | undefined;

  constructor(private readonly compute: () => T) {}

  get(): T {
    if (!this.state) {
      try {
        this.state = { ok: true, value: this.compute() };
      } catch (error: unknown) {
        this.state = { ok: false, error };
      }
    }
    if (!this.state.ok) throw this.state.error;
    return this.state.value;
  }
}

/**
 * What a compiler-dependent adapter provides, once. Every caller then reads the same snapshot.
 * `K` is the collection (configs plus what could not become one), `G` a graph, `D` a diagnostic.
 */
export interface AnalysisAdapters<P extends object, K, G, D> {
  collect(program: P): K;
  /** Files whose diagnostics make up the whole-program list, in order. */
  files(program: P, collection: K): readonly string[];
  /** Diagnostics of one file. Called at most once per file. */
  validateFile(program: P, collection: K, file: string): readonly D[];
  /** Hook to list the whole-program diagnostics (for example to drop repeats across files). */
  list(diagnostics: readonly D[]): readonly D[];
  graphs(program: P, collection: K): readonly G[];
  fileOfGraph(graph: G): string;
}

/**
 * One analysis of one immutable program. Collection, diagnostics and graphs are separate lazy
 * memos: reading the diagnostics does not build graphs, and a graph that cannot be built does not
 * hide the diagnostics. A failure is kept and thrown again on the next read.
 */
export class SnapshotAnalysis<P extends object, K, G, D> {
  private readonly collected: Memo<K>;
  private readonly graphList: Memo<readonly G[]>;
  private readonly allDiagnostics: Memo<readonly D[]>;
  private readonly perFile = new Map<string, Memo<readonly D[]>>();

  constructor(
    private readonly program: P,
    private readonly adapters: AnalysisAdapters<P, K, G, D>,
  ) {
    this.collected = new Memo(() => adapters.collect(program));
    this.graphList = new Memo(() => adapters.graphs(program, this.collected.get()));
    this.allDiagnostics = new Memo(() => {
      const collection = this.collected.get();
      const all: D[] = [];
      for (const file of adapters.files(program, collection)) all.push(...this.diagnosticsOfFile(file));
      return adapters.list(all);
    });
  }

  collection(): K {
    return this.collected.get();
  }

  graphs(): readonly G[] {
    return this.graphList.get();
  }

  diagnostics(): readonly D[] {
    return this.allDiagnostics.get();
  }

  diagnosticsOfFile(file: string): readonly D[] {
    let memo = this.perFile.get(file);
    if (!memo) {
      memo = new Memo(() => this.adapters.validateFile(this.program, this.collected.get(), file));
      this.perFile.set(file, memo);
    }
    return memo.get();
  }

  forFile(file: string): { graphs: G[]; diagnostics: readonly D[] } {
    return {
      graphs: this.graphs().filter((graph) => this.adapters.fileOfGraph(graph) === file),
      diagnostics: this.diagnosticsOfFile(file),
    };
  }
}

/** What the analyzer reads from a snapshot. */
export interface ProjectSnapshot {
  collection(): ConfigCollection;
  configs(): Map<string, ConfigGraph>;
  diagnostics(): readonly AnalysisError[];
  diagnosticsOfFile(file: string): readonly AnalysisError[];
  graphs(): readonly DependencyGraph[];
  merged(): DependencyGraph;
  /** The nodes and symbols of the compiler the graphs of this snapshot do not hold. */
  compilerTable(): CompilerTable;
}

/** Where an error starts, as one key: the located form reads its node, the plain form its origin. */
function siteOf(syntax: Syntax, error: AnalysisError | LocatedError): string {
  if ('origin' in error) return `${error.origin.file}:${error.origin.start}`;
  return `${syntax.fileNameOf(error.sourceFile)}:${syntax.spanOf(error.node).start}`;
}

/**
 * One diagnostic per file, registration and captured token, per refused import, per duplicate registration of a partial and
 * per cycle that closes in a partial, when errors are listed together.
 */
export function listedCaptures<E extends AnalysisError | LocatedError>(syntax: Syntax, errors: readonly E[]): E[] {
  const seen = new Set<string>();
  const kept: E[] = [];
  for (const error of errors) {
    // A refused import is one error too, however many configurations name it, as is a factory context call of a partial.
    const contextSpelling = error.code === 'NEO_UNDECLARED_FACTORY_DEP' && error.context?.reason === 'other-spelling';
    const partialDuplicate = (error.code === 'NEO_DUPLICATE_PROVIDER' || error.code === 'NEO_CYCLE') && error.neededBy !== undefined;
    if (error.code !== 'NEO_DISPOSABLE_TRANSIENT_CAPTURED' && error.context?.reason !== 'unresolved-import' && !contextSpelling && !partialDuplicate) {
      kept.push(error);
      continue;
    }
    // A cycle names no token: its message says which one it is.
    const key = `${siteOf(syntax, error)}\0${error.context?.tokenText ?? error.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(error);
  }
  return kept;
}

/** What the other spellings of the tokens take from the registrations the snapshot reads with `tokens`. */
function registrationReads(syntax: Syntax, tokens: TokenResolverService): RegistrationReads {
  return { placeOfContainer: (config) => placeOfContainer(syntax, config), namesClass: (tokenId) => namesClass(tokens, tokenId) };
}

/** The second keys of the graph of one container come from the reads of that container. */
function markContainer<G extends DependencyGraph<unknown>>(spelled: OtherSpellings, graph: G, configs: ConfigCollection['configs']): G {
  const config = configs.get(graph.containerKey ?? '');
  return spelled.mark(graph, config ? [config] : [], configs);
}

/** The merged graph has no container of its own: its second keys come from every builder no other one uses as its parent. */
function markMerged<G extends DependencyGraph<unknown>>(spelled: OtherSpellings, graph: G, configs: ConfigCollection['configs']): G {
  const parents = new Set([...configs.values()].map((config) => config.useContainerKey));
  const hosts = [...configs.values()].filter((config) => config.type === 'builder' && !parents.has(config.containerKey));
  return spelled.mark(graph, hosts, configs);
}

let collectionsBuilt = 0;

/** How many project-wide collections the snapshots have built. */
export function analysisCounters(): { collections: number } {
  return { collections: collectionsBuilt };
}

/** The snapshot of one view, built once: a second call on the same view builds a second snapshot over the same handles. */
export function createSnapshot(syntax: Syntax, view: ProgramView, context: AnalysisContext): ProjectSnapshot {
  const { validation } = context;
  const checker = view.semantics;
  const tokens = TokenResolverService.of(checker, context.root, undefined, { syntax });
  const errorFormatter = new ErrorFormatter(syntax);
  const table = createCompilerTable();
  const dependencyAnalyzer = new DependencyAnalyzer(syntax, checker, tokens, table);
  const spelled = createOtherSpellings(view, context.root, registrationReads(syntax, tokens));
  const missingDeps = new MissingDependencyValidator(syntax, dependencyAnalyzer, checker, context, { answers: (...asked) => spelled.answers(...asked), names: nameRefusals(view, tokens, context.root) });
  const tokenResolver = new TokenResolver();
  const endsUpWith: EndRegistrations = (config, allConfigs) => endRegistrations(syntax, config, allConfigs);
  const validator = new CompositeValidator([
    new DuplicateValidator(errorFormatter, syntax),
    new TypeValidator(syntax, checker, errorFormatter, tokens, table),
    missingDeps,
    new CycleValidator(dependencyAnalyzer, endsUpWith),
    new DisposableTransientCaptureValidator(syntax, validation, table, endsUpWith),
  ]);
  const env = { semantics: checker, tokens, validation, root: context.root, table };

  const analysis = new SnapshotAnalysis<ProgramView, ConfigCollection, DependencyGraph, AnalysisError>(view, {
    collect: () => {
      ++collectionsBuilt;
      return new ConfigCollector(view, context, tokens, table).collectAll();
    },
    files: () => view.sourceFiles().filter((file) => !syntax.hasFact(file, 'isDeclarationFile')).map((file) => syntax.fileNameOf(file)),
    validateFile: (_program, collection, fileName) => {
      const allConfigs = collection.configs;
      const errors: LocatedError[] = [];
      const configsInFile = [...allConfigs.values()].filter((config) => syntax.fileNameOf(config.sourceFile) === fileName);
      for (const config of configsInFile) {
        const context: ValidationContext = { allConfigs };
        if (config.type === 'builder') {
          try {
            context.inheritedTokens = tokenResolver.resolveInheritedTokens(config, allConfigs);
            context.inheritedMultiTokens = tokenResolver.resolveInheritedMultiTokens(config, allConfigs);
            context.parentMultiTokens = tokenResolver.resolveParentMultiTokens(config, allConfigs);
          } catch (e) {
            if (e instanceof CycleError) {
              errors.push({
                type: 'cycle',
                message: e.message,
                node: config.node,
                sourceFile: config.sourceFile,
                context: { chain: e.chain },
              });
              continue;
            }
            throw e;
          }
        }
        // valueErrors holds type-mismatch errors produced during collection
        // (useValue+primitive, async+transient, mixed multi/non-multi)
        if (config.valueErrors) errors.push(...config.valueErrors);
        errors.push(...placeCaptures(syntax, config, allConfigs, validator.validate(config, context)));
      }
      for (const entry of collection.rejected) {
        if (syntax.fileNameOf(syntax.sourceFileOf(entry.node)) !== fileName) continue;
        if (entry.reason === 'shape') {
          errors.push({
            type: 'unsupported',
            code: 'NEO_CONFIG_UNSUPPORTED',
            message: UNSUPPORTED_SHAPE_MESSAGE,
            node: entry.node,
            sourceFile: syntax.sourceFileOf(entry.node),
            context: { reason: 'container-shape' },
          });
          continue;
        }
        const error = entry.error;
        errors.push({
          type: 'unsupported',
          code: 'NEO_CONFIG_UNSUPPORTED',
          message: `analysis failed: ${error instanceof Error ? error.message : String(error)}`,
          node: entry.node,
          sourceFile: syntax.sourceFileOf(entry.node),
        });
      }
      const sourceFile = view.sourceFile(fileName);
      const file = sourceFile && !syntax.hasFact(sourceFile, 'isDeclarationFile') ? sourceFile : undefined;
      if (file) errors.push(...missingDeps.validateResolutionUsages(file, allConfigs));
      return stampErrors(syntax, listedCaptures(syntax, withUnresolvedImports(view, { root: context.root, tokens, file }, configsInFile, errors)));
    },
    list: (diagnostics) => listedCaptures(syntax, diagnostics),
    graphs: (_program, collection) => graphsFromSnapshot(syntax, env, collection).map((graph) => stampGraph(syntax, markContainer(spelled, graph, collection.configs))),
    fileOfGraph: (graph) => graph.sourceFileName ?? '',
  });
  const merged = new Memo(() => stampGraph(syntax, markMerged(spelled, mergedGraphFromSnapshot(syntax, env, analysis.collection()), analysis.collection().configs)));

  return {
    collection: () => analysis.collection(),
    configs: () => analysis.collection().configs,
    diagnostics: () => analysis.diagnostics(),
    diagnosticsOfFile: (file) => analysis.diagnosticsOfFile(file),
    graphs: () => analysis.graphs(),
    merged: () => merged.get(),
    compilerTable: () => table,
  };
}

const snapshots = new WeakMap<ProgramView, Map<string, ProjectSnapshot>>();

/** Given to `rootOf`, which hands it back and asks the compiler nothing: only the closed check of the view runs. */
const NO_FILE: SourceFileRef = { fileName: '', pos: 0, end: 0 };

/**
 * The snapshot of an immutable view. It is shared by every analyzer on that view with the same
 * validation mode and project root. Container identity depends on the root (project-relative origin),
 * so two roots never share. A new program has a new view: nothing of the old AST is reused.
 */
export function snapshotForView(view: ProgramView, context: AnalysisContext): ProjectSnapshot {
  assertAnalysisContext(context);
  // A cached snapshot is not answered for a closed view.
  view.rootOf(NO_FILE);
  let byKey = snapshots.get(view);
  if (!byKey) {
    byKey = new Map();
    snapshots.set(view, byKey);
  }
  const key = `${context.validation}\0${context.root}`;
  let snapshot = byKey.get(key);
  if (!snapshot) {
    snapshot = createSnapshot(view.syntax, view, context);
    byKey.set(key, snapshot);
  }
  return snapshot;
}
