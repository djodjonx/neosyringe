// The step from what a classic host holds (a program, a checker, a node) to what the analyzer reads (a view, its semantics, a
// syntax), over the active TypeScript module of `TSContext`. `analyzer/index.ts` exports these under the public names. Each
// read of the context is made on the call, never kept here.
import type * as ts from 'typescript';
import { Analyzer as CoreAnalyzer } from '../analyzer/Analyzer';
import { collectResolutionUsagesWith, type ResolutionUsage } from '../analyzer/collectors/resolutionUsages';
import { UnsupportedContainerShapeError as CoreShapeError } from '../analyzer/errors/registrationErrors';
import { reservedNamesWith } from '../analyzer/reservedNames';
import {
  formatUnsupportedMarker as formatMarker,
  resolveNeoMarkerOf,
  specifierResolvesToNoFile,
  unresolvedMarkerIn,
  type NeoMarkerName,
  type NeoMarkerResolution,
} from '../analyzer/shared/markerProvenance';
import { TokenResolverService as CoreTokenResolverService, type TokenResolverOptions } from '../analyzer/shared/TokenResolverService';
import type { ILogger } from '../analyzer/shared/Logger';
import type { CompilerSourceFile } from '../analyzer/shared/plainFacts';
import { snapshotForView, type ProjectSnapshot } from '../analyzer/snapshot';
import { collectTokenEntriesWith, type ParseFile } from '../analyzer/tokensManifestEntries';
import { isRecordedView, type NodeRef, type ParsedFile, type ProgramView, type Semantics, type Syntax } from '../compiler';
import type { AnalysisContext } from '../model/analysisContext';
import type { TokenManifestEntry } from '../model/tokensManifest';
import { TSContext } from '../TSContext';
import { createClassicBinding, type Compiler } from './typescript-classic';
import { resolveClassicModule } from './typescript-classic/modules';

/** The active classic module. */
function activeCompiler(): Compiler {
  return TSContext.ts;
}

/** The view of a program, or `source` itself when it is one. */
function viewOf(source: ts.Program | ProgramView): ProgramView {
  return isRecordedView(source) ? source : TSContext.view(source);
}

/**
 * `core` behind a constructor that takes what a host holds: `read` turns those arguments into the ones of the class. A proxy,
 * not a subclass: one prototype, so `instanceof` answers the same for an instance the analysis made and for one a caller made.
 * The proxy has the type of `core`: each export states the arguments it takes.
 */
function overClassic<C extends new (...args: never[]) => object, A extends unknown[]>(core: C, read: (...args: A) => ConstructorParameters<C>): C {
  return new Proxy(core, {
    construct: (target, args, newTarget) => Reflect.construct(target, read(...(args as A)), newTarget) as object,
  });
}

export type Analyzer = CoreAnalyzer;
/** The analyzer of a classic program, or of a view. The view of a program is asked on each read, not at construction. */
export const Analyzer = overClassic(
  CoreAnalyzer,
  (program: ts.Program | ProgramView, context: AnalysisContext): ConstructorParameters<typeof CoreAnalyzer> => [() => viewOf(program), context],
) as Pick<typeof CoreAnalyzer, 'prototype'> & (new (program: ts.Program | ProgramView, context: AnalysisContext) => CoreAnalyzer);

export type UnsupportedContainerShapeError = CoreShapeError;
export const UnsupportedContainerShapeError = overClassic(
  CoreShapeError,
  (message: string, node: ts.Node, sourceFile: ts.SourceFile, syntax: Syntax = TSContext.syntax()): ConstructorParameters<typeof CoreShapeError> =>
    [message, node, sourceFile, syntax],
) as Pick<typeof CoreShapeError, keyof typeof CoreShapeError>
  & (new (message: string, node: ts.Node, sourceFile: ts.SourceFile, syntax?: Syntax) => CoreShapeError);

type ResolverOptions = Partial<TokenResolverOptions>;

interface ClassicTokenResolver extends Pick<typeof CoreTokenResolverService, 'prototype'> {
  /** A checker is read through `TSContext.semantics`; a caller that holds the reads passes them and no checker. */
  new (checker: ts.TypeChecker | Semantics, root: string, logger?: ILogger, options?: ResolverOptions): CoreTokenResolverService;
  /** A service over reads the caller already holds. */
  of(semantics: Semantics, root: string, logger?: ILogger, options?: ResolverOptions): CoreTokenResolverService;
}

export type TokenResolverService = CoreTokenResolverService;
export const TokenResolverService: ClassicTokenResolver = overClassic(
  CoreTokenResolverService,
  (checker: ts.TypeChecker | Semantics, root: string, logger?: ILogger, options?: ResolverOptions): ConstructorParameters<typeof CoreTokenResolverService> => {
    const syntax = options?.syntax ?? TSContext.syntax();
    return ['symbolAt' in checker ? checker : TSContext.semantics(checker), root, logger, { ...options, syntax }];
  },
) as ClassicTokenResolver;

/** The snapshot of an immutable program, or of a view of one: the one of its view. */
export function snapshotFor(source: ts.Program | ProgramView, context: AnalysisContext): ProjectSnapshot {
  return snapshotForView(viewOf(source), context);
}

/** `resolve` / `resolveAll` calls in one file, and the tokens of `resolveMany` calls, read through a classic checker. */
export function collectResolutionUsages(sourceFile: ts.SourceFile, checker: ts.TypeChecker, context: AnalysisContext): ResolutionUsage[] {
  return collectResolutionUsagesWith(sourceFile, TSContext.semantics(checker), context, TSContext.syntax());
}

/** Every name a source file declares in its module scope, and in the scopes around `around` (see `reservedNamesWith`). */
export function reservedNamesOf(sourceFile: CompilerSourceFile, checker: ts.TypeChecker, around: readonly number[] = []): Set<string> {
  return reservedNamesWith(TSContext.syntax(), TSContext.semantics(checker), sourceFile, around);
}

/** The reads of a checker a JavaScript caller passed. */
function semanticsOf(checker: ts.TypeChecker): Semantics {
  // The public entry takes any value a JavaScript caller passes: the guard reads the member by name, not as a typed `TypeChecker` member.
  if (!checker || typeof Reflect.get(Object(checker), 'getSymbolAtLocation') !== 'function') {
    throw new TypeError('resolveNeoMarker requires a TypeChecker.getSymbolAtLocation');
  }
  return TSContext.semantics(checker);
}

/** Classifies a call by the provenance of its callee (see `resolveNeoMarkerOf`). */
export function resolveNeoMarker(checker: ts.TypeChecker, node: ts.Node): NeoMarkerResolution {
  return resolveNeoMarkerOf(TSContext.syntax(), semanticsOf(checker), node);
}

/**
 * The first call whose callee is a marker imported from a module that resolution does not find (see `unresolvedMarkerIn`).
 * A specifier the program recorded no resolution for is resolved on the disk.
 */
export function unresolvedMarkerCall(
  checker: ts.TypeChecker,
  sourceFile: ts.SourceFile,
  program: ts.Program,
): { call: ts.CallExpression; specifier: ts.StringLiteral; marker: NeoMarkerName } | undefined {
  const syntax = TSContext.syntax();
  return unresolvedMarkerIn(syntax, semanticsOf(checker), sourceFile, (spec) =>
    specifierResolvesToNoFile(syntax, program, spec, (specifier, fromFile, options, mode) =>
      resolveClassicModule(activeCompiler(), specifier, fromFile, options, { mode }) === undefined));
}

/**
 * Stable text for a non-analysable marker call. Includes file and line. A caller that holds the view of the node passes its
 * `syntax`: the default reads the classic module, which TypeScript 7.1 does not ship.
 */
export function formatUnsupportedMarker(node: NodeRef, syntax: Syntax = TSContext.syntax()): string {
  return formatMarker(node, syntax);
}

/** The classic parse of a file on its own, over the active module. */
function parseClassic(file: string, text: string): ParsedFile {
  return createClassicBinding(activeCompiler()).parseFile(file, text);
}

/**
 * The entries of the tokens manifest of a program or a view (see `collectTokenEntriesWith`). `parse` reads the `.d.ts` files
 * with the compiler binding in use; absent, the classic parse.
 * @throws TypeError when `root` is missing or empty.
 */
export function collectTokenEntries(
  source: ts.Program | ProgramView,
  packageRoot: string,
  root: string,
  parse: ParseFile = parseClassic,
): TokenManifestEntry[] {
  return collectTokenEntriesWith(viewOf(source), packageRoot, root, parse);
}
