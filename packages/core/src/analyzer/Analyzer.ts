import type { DependencyGraph, AnalysisResult, AnalysisError } from './types';
import { assertAnalysisContext, type AnalysisContext } from '../model/analysisContext';
import { snapshotForView, type ProjectSnapshot } from './snapshot';
import type { CompilerTable } from './compilerTable';
import type { ProgramView } from '../compiler';
import { withOriginMemo } from './shared/projectRelative';

/**
 * Analyzes TypeScript source code to extract the dependency injection graph.
 *
 * One analysis serves every question about a program. `ConfigCollector.collect` is the only
 * discovery of builders and partials; graphs, diagnostics and resolve-call checks are all read
 * from that one collection, held in a snapshot that every `Analyzer` on the same immutable
 * `ts.Program` (with the same context: validation mode and project root) shares.
 *
 * - `extractAll()` and `extract()` build `DependencyGraph`s from the collection (see graphAdapter.ts).
 * - `extractAllErrors()` and `extractForFile()` return the diagnostics of the same snapshot; a file is
 *   validated at most once, whichever way it is asked for.
 *
 * A new `ts.Program` has a new snapshot: nothing of an older AST is reused.
 *
 * @example
 * ```typescript
 * const program = TSContext.ts.createProgram(['src/container.ts'], compilerOptions);
 * const analyzer = new Analyzer(program, { root: projectRoot, validation: 'strict' });
 *
 * // One graph per container, for CLI/build
 * const graphs = analyzer.extractAll();
 *
 * // Diagnostics of one file, for the IDE
 * const result = analyzer.extractForFile('src/container.ts');
 * if (!result.errors.length) {
 *   console.log('No errors found!');
 * }
 * ```
 */
export class Analyzer {
  private program: ProgramView | (() => ProgramView);
  private context: AnalysisContext;

  /**
   * @param program - The view to analyse, or a function that gives it, asked on each read. The public entry also takes a
   *   classic program: it hands this class the function that reads its view.
   * @param context - The root its ids are measured from, and the validation mode. Both come from the caller: nothing is ambient.
   * @throws TypeError when `context.root` is missing or empty.
   */
  constructor(program: ProgramView | (() => ProgramView), context: AnalysisContext) {
    assertAnalysisContext(context);
    this.program = program;
    this.context = context;
  }

  /** The analysis of this program, shared with every other analyzer on it. */
  private snapshot(): ProjectSnapshot {
    return snapshotForView(typeof this.program === 'function' ? this.program() : this.program, this.context);
  }

  /**
   * The compiler nodes and symbols of the registrations of this program: what the graphs do not hold. The table belongs to
   * the snapshot, so every analyzer on the same program answers with the same one, and no other program shares it.
   */
  public compilerTable(): CompilerTable {
    return this.snapshot().compilerTable();
  }

  /**
   * Extracts one merged dependency graph from the program's source files.
   *
   * Every builder that is not used as a parent gets folded into the one graph; a partial that no
   * config extends keeps its own errors, listed in `graph.errors`. Parents and extended partials
   * are skipped by configuration identity, never by variable name.
   *
   * @returns A `DependencyGraph` containing all registered services and their dependencies.
   * @see {@link extractAll} for one graph per builder
   * @see {@link extractAllErrors} for batch error extraction
   */
  public extract(): DependencyGraph {
    return withOriginMemo(() => this.snapshot().merged());
  }

  /**
   * Extracts one independent DependencyGraph per defineBuilderConfig call found
   * across all source files in the program.
   *
   * Unlike extract(), this method does NOT skip parent containers. Every config
   * receives its own graph, its own code-generation positions, and independent
   * dependency resolution. The plugin uses this to generate code for every
   * container in a file, regardless of whether it is referenced as a parent.
   *
   * graph.sourceFileName identifies which source file each graph belongs to,
   * allowing the plugin to generate only the graphs for the file being processed
   * while still registering tokens from all graphs (including imported containers).
   *
   * The graphs belong to the program's shared snapshot: two analyzers on one program return the
   * same objects. A caller that writes into a graph copies it first.
   *
   * @returns One DependencyGraph per defineBuilderConfig in the program.
   */
  public extractAll(): DependencyGraph[] {
    return withOriginMemo(() => [...this.snapshot().graphs()]);
  }

  /**
   * Returns the diagnostics of every file of the program, resolve calls included.
   *
   * Reads the same snapshot as the graphs and the IDE: every container configuration is validated
   * with full semantic checks (duplicates, type mismatches, missing dependencies, cycles), and a
   * file with no container still has its resolve calls checked.
   *
   * @returns All analysis errors found across the entire program
   * @see {@link extractForFile} for single-file analysis
   */
  public extractAllErrors(): AnalysisError[] {
    return withOriginMemo(() => [...this.snapshot().diagnostics()]);
  }

  /**
   * Entry point for LSP - the diagnostics of a specific file, from the shared snapshot.
   *
   * The snapshot is built once (collection), then validates each file at most once.
   * Runs full `CompositeValidator` (duplicates, types, missing deps, cycles).
   *
   * @param fileName - The file to analyze
   * @returns Analysis result with errors for this file only
   * @see {@link extractAllErrors} for batch analysis
   */
  public extractForFile(fileName: string): AnalysisResult {
    return withOriginMemo(() => {
      const snapshot = this.snapshot();
      // TypeScript stores forward slashes, including on Windows.
      const normalized = fileName.replace(/\\/g, '/');
      return { configs: snapshot.configs(), errors: [...snapshot.diagnosticsOfFile(normalized)] };
    });
  }
}
