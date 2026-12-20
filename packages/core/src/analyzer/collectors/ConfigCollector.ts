import type { ts } from '../shared/plainFacts';
import { declarationNodes, sourceFileNodes, valueDeclarationNode } from '../shared/plainFacts';
import { basename } from 'node:path';
import type { Syntax } from '../../compiler';
import type { ConfigCollection, ConfigGraph, ExtendsLink, RejectedBuilder, ServiceDefinition, InjectionInfo, ConfigType, TokenId, LocatedError, DiagnosticReason } from '../types';
import type { AnalysisContext } from '../../model/analysisContext';
import { createCompilerTable, type CompilerTableWriter } from '../compilerTable';
import { HashUtils, TokenResolverService, DEFAULT_EXPORT_CONTAINER_NAME } from '../shared';
import { containerKeyFor, partialInjectionsSpreadError, stampRegistration, valueCaptureFor } from '../shared/registrationGraph';
import { buildContainerTokenView } from './resolutionUsages';
import { extendsCaptureText, extendsReferenceName } from '../shared/extendsReference';
import { resolveNeoMarkerOf } from '../shared/markerProvenance';
import { unknownKeyErrors } from '../shared/registrationKeys';
import { child, children, isKind, parent as parentOf, textOfName } from '../shared/syntaxReads';
import { NeoTokenError } from '../errors/NeoTokenError';
import { PARTIAL_INITIALIZATION_MESSAGE, PARTIAL_SCOPE_INPUTS_MESSAGE, closedModeDiagnostics, readInitialization, readOptimization, readRuntimeProfile, readScopeInputs, type OptimizationTarget } from '../parsers/ConfigParser';
import { InjectionParser } from '../parsers/InjectionParser';
import { DependencyAnalyzer } from '../validators/DependencyAnalyzer';
import type { ProgramView, Semantics } from '../../compiler';

const LIST_REMEDY = 'Share registrations with definePartialConfig and list the partial in extends.';

type ConfigMarker = 'defineBuilderConfig' | 'definePartialConfig';

function inlineShapeMessage(what: string, marker: ConfigMarker, remedy: string): string {
  return `NEO_CONFIG_UNSUPPORTED: ${what} must be written inline in ${marker}. ${remedy}`;
}

function inlineShapeError(
  node: ts.Node,
  sourceFile: ts.SourceFile,
  what: string,
  marker: ConfigMarker,
  remedy: string = LIST_REMEDY,
): LocatedError {
  return {
    type: 'unsupported',
    code: 'NEO_CONFIG_UNSUPPORTED',
    message: inlineShapeMessage(what, marker, remedy),
    node,
    sourceFile,
    context: { reason: 'inline-shape' },
  };
}

function markerOf(type: ConfigType): ConfigMarker {
  return type === 'partial' ? 'definePartialConfig' : 'defineBuilderConfig';
}

/** What the walk of one source file fills: every config, the configs of this file, the refusals and the discovery order. */
interface ConfigWalk {
  configs: Map<string, ConfigGraph>;
  fileConfigs: Map<string, ConfigGraph> | undefined;
  rejected: RejectedBuilder[];
  discovery: Array<ConfigGraph | RejectedBuilder>;
}

/** What the `injections` list of one config yields. `multiInjections` exists once a multi registration is placed. */
interface CollectedInjections {
  injections: Map<TokenId, InjectionInfo>;
  duplicates: InjectionInfo[];
  valueErrors: LocatedError[];
  rejected: LocatedError[];
  conflicts: InjectionInfo[];
  multiInjections?: Map<TokenId, InjectionInfo[]>;
}

/** The config the elements of an `injections` list belong to. */
interface InjectionSite {
  sourceFile: ts.SourceFile;
  containerKey: string;
  isPartial: boolean;
}

/** A refused element or key is both a value error and a rejected registration. */
function refuseInjection(collected: CollectedInjections, error: LocatedError): void {
  collected.valueErrors.push(error);
  collected.rejected.push(error);
}

/** Puts a parsed registration in its list: single, multi, duplicate, or a conflict of the two kinds. */
function placeInjection(collected: CollectedInjections, info: InjectionInfo, sourceFile: ts.SourceFile): void {
  const tokenId = info.definition.tokenId;
  const mixed = info.isMulti ? collected.injections.has(tokenId) : collected.multiInjections?.has(tokenId);
  if (mixed) {
    collected.valueErrors.push({
      type: 'duplicate',
      message: `Token '${info.tokenText}' is registered both with and without 'multi: true'. All registrations for a token must consistently use multi: true or not at all.`,
      node: info.node,
      sourceFile,
    });
    collected.conflicts.push(info);
  } else if (info.isMulti) {
    if (!collected.multiInjections) collected.multiInjections = new Map();
    const existing = collected.multiInjections.get(tokenId) ?? [];
    existing.push(info);
    collected.multiInjections.set(tokenId, existing);
  } else if (collected.injections.has(tokenId)) {
    // This is a duplicate - store it for error reporting
    collected.duplicates.push(info);
  } else {
    collected.injections.set(tokenId, info);
  }
}

/** Opaque factories of a closed builder and of the partials folded into it: single registrations, then multi ones. */
interface OpaqueNames {
  single: string[];
  multi: string[];
}

/**
 * Interface for collecting configurations from source files.
 */
export interface IConfigCollector {
  /** Collect all configs from the program */
  collect(): Map<string, ConfigGraph>;

  /** Collect all configs, plus the builder calls that could not become one, in discovery order. */
  collectAll(): ConfigCollection;
}

/**
 * Collects defineBuilderConfig and definePartialConfig calls from the program.
 *
 * This collector scans all source files for container configurations and builds
 * a map of ConfigGraph objects. It uses the TokenResolverService for consistent
 * token ID generation across the analyzer.
 *
 * @example
 * ```typescript
 * const collector = new ConfigCollector(view, context);
 * const configs = collector.collect();
 *
 * for (const [key, config] of configs) {
 *   console.log(`Found config: ${config.containerId}`);
 *   console.log(`Injections: ${config.localInjections.size}`);
 * }
 * ```
 */
export class ConfigCollector implements IConfigCollector {
  private readonly syntax: Syntax;
  private readonly semantics: Semantics;
  private readonly tokenResolverService: TokenResolverService;
  private readonly injectionParser: InjectionParser;
  private readonly dependencyAnalyzer: DependencyAnalyzer;

  constructor(
    private readonly view: ProgramView,
    private context: AnalysisContext,
    tokenResolverService?: TokenResolverService,
    /** Where the nodes and the symbols of the registrations are kept. A collector on its own keeps them in a table of its own. */
    private readonly table: CompilerTableWriter = createCompilerTable(),
  ) {
    this.syntax = view.syntax;
    this.semantics = view.semantics;
    this.tokenResolverService = tokenResolverService ?? TokenResolverService.of(view.semantics, context.root, undefined, { syntax: view.syntax });
    this.injectionParser = new InjectionParser(view, this.tokenResolverService, context);
    this.dependencyAnalyzer = new DependencyAnalyzer(this.syntax, this.semantics, this.tokenResolverService, this.table);
  }

  collect(): Map<string, ConfigGraph> {
    return this.collectAll().configs;
  }

  /**
   * The only discovery of builders and partials. Every consumer (graphs, diagnostics, usages)
   * reads this collection; none walks the program again.
   */
  collectAll(): ConfigCollection {
    const configs = new Map<string, ConfigGraph>();
    const rejected: RejectedBuilder[] = [];
    const discovery: Array<ConfigGraph | RejectedBuilder> = [];
    const containerIdsByFile = new Map<string, Map<string, ConfigGraph>>();

    for (const sourceFile of sourceFileNodes(this.view)) {
      if (this.syntax.hasFact(sourceFile, 'isDeclarationFile')) continue;

      const fileConfigs = new Map<string, ConfigGraph>();
      this.visitNode(sourceFile, sourceFile, { configs, fileConfigs, rejected, discovery });

      if (fileConfigs.size > 0) {
        containerIdsByFile.set(this.syntax.fileNameOf(sourceFile), fileConfigs);
      }
    }

    // Roots and runtime profile are read once every config exists, so a root registered by an
    // extended partial counts as registered.
    this.finalizeOptimization(configs);

    // Validate no duplicate containerIds in the same file; errors are attached
    // to the offending config's valueErrors instead of thrown, so LSP keeps running.
    this.validateContainerIdCollisions(containerIdsByFile);
    this.restampDependencyEdges(configs);
    this.bindExtendsCaptures(configs);

    return { configs, rejected, discovery };
  }

  /**
   * Reads `optimization` and `runtime` of every builder. A token registered by a partial the
   * builder extends (directly or through another partial) is known, as it is in the built graph.
   */
  private finalizeOptimization(configs: Map<string, ConfigGraph>): void {
    for (const config of configs.values()) {
      if (config.type !== 'builder') continue;
      const configArg = this.configObjectOf(config.node);
      if (!configArg) continue;
      const known = new Set<TokenId>();
      const opaque: OpaqueNames = { single: [], multi: [] };
      this.addKnownTokens(config, configs, known, new Set(), opaque);
      const optimization: OptimizationTarget = {};
      readOptimization(this.syntax, configArg, optimization, { known, aliases: this.aliasTokensOf(config, configs) }, (expr) => this.tokenResolverService.resolveTokenId(expr));
      this.readRuntimeAndInputs(config, configArg, optimization, configs);
      // Same order as the built graph: every single registration (partials first), then the multi ones.
      const opaqueNames = [...opaque.single, ...opaque.multi];
      const closedErrors = closedModeDiagnostics(
        optimization.optimizationMode,
        this.context.validation,
        opaqueNames,
        configArg,
        config.sourceFile,
      );
      config.optimizationMode = optimization.optimizationMode;
      config.publicRoots = optimization.publicRoots;
      config.publicMultiRoots = optimization.publicMultiRoots;
      config.eagerRoots = optimization.eagerRoots;
      config.runtimeProfile = optimization.runtimeProfile;
      config.initializationConcurrency = optimization.initializationConcurrency;
      config.optimizationErrors = optimization.errors;
      const added = [...(optimization.errors ?? []), ...closedErrors];
      if (added.length > 0) config.valueErrors = [...(config.valueErrors ?? []), ...added];
    }
  }

  private addKnownTokens(
    config: ConfigGraph,
    configs: Map<string, ConfigGraph>,
    known: Set<TokenId>,
    seen: Set<string>,
    opaque: OpaqueNames,
  ): void {
    for (const link of config.extendsLinks ?? []) {
      if (seen.has(link.key)) continue;
      seen.add(link.key);
      const partial = configs.get(link.key);
      if (partial) this.addKnownTokens(partial, configs, known, seen, opaque);
    }
    for (const [id, info] of config.localInjections) {
      known.add(id);
      if (info.definition.opaque === true) opaque.single.push(info.definition.tokenId);
    }
    if (config.multiInjections) {
      for (const [id, infos] of config.multiInjections) {
        known.add(id);
        for (const info of infos) {
          if (info.definition.opaque === true) opaque.multi.push(info.definition.tokenId);
        }
      }
    }
  }

  private validateContainerIdCollisions(
    containerIdsByFile: Map<string, Map<string, ConfigGraph>>
  ): void {
    for (const [, fileConfigs] of containerIdsByFile) {
      const seenIds = new Map<string, ConfigGraph>();

      for (const config of fileConfigs.values()) {
        const existing = seenIds.get(config.containerId);
        if (existing) {
          const existingLine =
            this.syntax.positionOf(config.sourceFile, this.syntax.spanOf(existing.node).start).line + 1;
          const duplicateLine =
            this.syntax.positionOf(config.sourceFile, this.syntax.spanOf(config.node).start).line + 1;
          const error: LocatedError = {
            type: 'duplicate',
            message:
              `Duplicate container name '${config.containerId}' in this file.\n` +
              `Each container must have a unique 'name' field within the same file.\n` +
              `First occurrence: line ${existingLine}\n` +
              `Second occurrence: line ${duplicateLine}`,
            node: config.node,
            sourceFile: config.sourceFile,
          };
          config.valueErrors = [...(config.valueErrors ?? []), error];
        } else {
          seenIds.set(config.containerId, config);
        }
      }
    }
  }

  /**
   * Recursively visits AST nodes to find container configurations.
   *
   * Identifies defineBuilderConfig and definePartialConfig calls and
   * collects them into the configs map with unique keys.
   *
   * @param node - AST node to visit
   * @param sourceFile - Source file containing the node
   * @param walk - What the walk of one file fills: global configs, configs of this file, refusals, discovery order
   */
  private visitNode(node: ts.Node, sourceFile: ts.SourceFile, walk: ConfigWalk): void {
    if (isKind<ts.CallExpression>(this.syntax, node, 'CallExpression')) {
      const parsed = this.tryParseConfig(node, sourceFile);
      if (parsed && 'reason' in parsed) {
        walk.rejected.push(parsed);
        walk.discovery.push(parsed);
      } else if (parsed) {
        this.recordConfig(parsed, node, sourceFile, walk);
      }
    }

    this.syntax.forEachChild(node, (next) => this.visitNode(next as ts.Node, sourceFile, walk));
  }

  private recordConfig(config: ConfigGraph, node: ts.CallExpression, sourceFile: ts.SourceFile, walk: ConfigWalk): void {
    // Identity is the container key (relative path + position + text), not the name.
    // Per-file key uses name:position so the same name in another file is not a duplicate.
    const uniqueKey = config.containerKey ?? `${this.syntax.fileNameOf(sourceFile)}:${config.name}`;
    walk.configs.set(uniqueKey, config);
    walk.discovery.push(config);
    if (walk.fileConfigs) {
      const fileUniqueKey = `${config.name}:${this.syntax.spanOf(node).start}`;
      walk.fileConfigs.set(fileUniqueKey, config);
    }
  }

  /**
   * Attempts to parse a call expression as a container configuration.
   *
   * Checks if the call is to defineBuilderConfig or definePartialConfig
   * and delegates to parseConfig if so.
   *
   * @param node - Call expression to analyze
   * @param sourceFile - Source file containing the call
   * @returns ConfigGraph if successful, null otherwise
   */
  private tryParseConfig(
    node: ts.CallExpression,
    sourceFile: ts.SourceFile
  ): ConfigGraph | RejectedBuilder | null {
    const marker = resolveNeoMarkerOf(this.syntax, this.semantics, node);

    try {
      if (marker === 'defineBuilderConfig') {
        return this.parseConfig(node, sourceFile, 'builder');
      }

      if (marker === 'definePartialConfig') {
        return this.parseConfig(node, sourceFile, 'partial');
      }
    } catch (error) {
      return { node, reason: 'failed', error };
    }

    return null;
  }

  private parseConfig(
    node: ts.CallExpression,
    sourceFile: ts.SourceFile,
    type: ConfigType
  ): ConfigGraph | RejectedBuilder | null {
    // Get the variable name
    const name = this.getConfigName(node);
    if (!name) return type === 'builder' ? { node, reason: 'shape' } : null;

    // Parse the config object
    const configArg = children<ts.Expression>(this.syntax, node, 'arguments')[0];
    if (!isKind<ts.ObjectLiteralExpression>(this.syntax, configArg, 'ObjectLiteralExpression')) {
      const fileName = basename(this.syntax.fileNameOf(sourceFile), '.ts');
      return {
        containerId: HashUtils.generateContainerId(fileName, this.syntax.spanOf(node).start, this.syntax.textOf(node)),
        containerKey: containerKeyFor(this.syntax, node, this.context.root),
        name,
        type,
        sourceFile,
        node,
        localInjections: new Map(),
        duplicates: [],
        extendsRefs: [],
        useContainerRef: null,
        containerName: undefined,
        valueErrors: [inlineShapeError(configArg ?? node, sourceFile, 'the configuration argument', markerOf(type))],
      };
    }

    // Generate unique container ID from 'name' field or hash
    const containerId = this.generateContainerId(configArg, sourceFile, this.syntax.spanOf(node).start);
    const containerKey = containerKeyFor(this.syntax, node, this.context.root);

    // Collect injections and detect internal duplicates
    const { injections: localInjections, duplicates, valueErrors, rejected, conflicts, multiInjections } = this.collectInjections(
      configArg,
      sourceFile,
      containerKey,
      type === 'partial',
    );
    this.stampCollected(localInjections, multiInjections, duplicates, containerKey);

    // Get extends and useContainer (for builders only)
    const extendsRefs = type === 'builder' ? this.getExtendsRefs(configArg) : [];
    const useContainerRef = type === 'builder' ? this.getUseContainerRef(configArg) : null;

    // The parent is named by identity, not by text: `useContainer: P` may be an alias of another variable.
    const parent = type === 'builder' ? this.resolveUseContainer(configArg) : undefined;
    const { links: extendsLinks, errors: extendsErrors } = this.extendsLinksOf(configArg, type, sourceFile);

    // Get legacy parent tokens (for builders with declareContainerTokens parent)
    const legacyParentTokens = parent?.kind === 'declared' ? parent.tokens : undefined;

    // Collect expected external tokens (for partials only)
    const { tokens: expectedExternalTokens, errors: expectedErrors } = type === 'partial'
      ? this.collectExpectedTokens(configArg, sourceFile)
      : { tokens: undefined, errors: [] };

    // Get container name
    const containerName = this.getContainerName(configArg);
    // Optimization and runtime are read in finalizeOptimization, once every partial is known.
    const mergedValueErrors = [...this.configPropertyErrors(configArg, sourceFile, markerOf(type)), ...valueErrors, ...expectedErrors, ...extendsErrors, ...this.partialInputErrors(configArg, type, sourceFile), ...this.partialInitializationErrors(configArg, type, sourceFile)];

    return {
      containerId,
      containerKey,
      name,
      type,
      sourceFile,
      node,
      localInjections,
      duplicates,
      extendsRefs,
      useContainerRef,
      legacyParentTokens,
      expectedExternalTokens,
      containerName,
      valueErrors: mergedValueErrors.length > 0 ? mergedValueErrors : undefined,
      multiInjections: multiInjections && multiInjections.size > 0 ? multiInjections : undefined,
      extendsLinks: extendsLinks.length > 0 ? extendsLinks : undefined,
      useContainerKey: parent?.kind === 'config' ? parent.key : undefined,
      useContainerKind: parent?.kind,
      rejectedInjections: rejected.length > 0 ? rejected : undefined,
      conflicts: conflicts.length > 0 ? conflicts : undefined,
    };
  }

  private getConfigName(node: ts.CallExpression): string | null {
    const parent = parentOf<ts.Node>(this.syntax, node);
    if (parent === undefined) return null;

    // Case 1: const x = defineBuilderConfig(...)
    const declared = this.syntax.is(parent, 'VariableDeclaration') ? child(this.syntax, parent, 'name') : undefined;
    if (declared !== undefined && this.syntax.is(declared, 'Identifier')) {
      return textOfName(this.syntax, declared);
    }

    // Case 2: export default defineBuilderConfig(...)
    if (this.syntax.is(parent, 'ExportAssignment')) {
      return DEFAULT_EXPORT_CONTAINER_NAME;
    }

    return null;
  }

  private collectInjections(
    configObj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    containerKey: string,
    isPartial: boolean,
  ): CollectedInjections {
    const collected: CollectedInjections = {
      injections: new Map(),
      duplicates: [],
      valueErrors: [],
      rejected: [],
      conflicts: [],
    };
    const marker = markerOf(isPartial ? 'partial' : 'builder');
    const injectionsBinding = this.namedValue(configObj, 'injections');
    if (!injectionsBinding) return collected;
    if (!this.syntax.is(injectionsBinding.value, 'ArrayLiteralExpression')) {
      refuseInjection(collected, inlineShapeError(injectionsBinding.value, sourceFile, 'injections', marker));
      return collected;
    }
    const elements = children<ts.Expression>(this.syntax, injectionsBinding.value, 'elements');
    const spread = isPartial ? partialInjectionsSpreadError(this.syntax, elements) : undefined;
    if (spread) {
      refuseInjection(collected, {
        type: 'unsupported',
        code: spread.code,
        message: spread.message,
        node: spread.node,
        sourceFile,
      });
      return collected;
    }

    // Parse each injection. A spread, a variable or any other non-object element is an error at that element.
    const site: InjectionSite = { sourceFile, containerKey, isPartial };
    this.injectionParser.readAhead(elements.filter((element): element is ts.ObjectLiteralExpression => this.syntax.is(element, 'ObjectLiteralExpression')));
    for (const [index, element] of elements.entries()) this.collectElement(collected, element, index, site);
    return collected;
  }

  private collectElement(collected: CollectedInjections, element: ts.Expression, index: number, site: InjectionSite): void {
    const { sourceFile, containerKey, isPartial } = site;
    if (!isKind<ts.ObjectLiteralExpression>(this.syntax, element, 'ObjectLiteralExpression')) {
      refuseInjection(collected, inlineShapeError(element, sourceFile, 'an injections element', markerOf(isPartial ? 'partial' : 'builder')));
      return;
    }

    const info = this.parseInjection(element, sourceFile, containerKey, index, isPartial);
    // An unknown key is reported at the key, after the refusal of the registration if it has one, whatever the registration reads.
    const keyErrors = unknownKeyErrors(this.syntax, element, sourceFile);
    // An LocatedError (InjectionInfo has __kind: 'info')
    if (info && !('__kind' in info)) refuseInjection(collected, info);
    for (const error of keyErrors) refuseInjection(collected, error);
    if (!info || !('__kind' in info)) return;
    if (info.warnings) collected.valueErrors.push(...info.warnings);
    if (info.contextErrors) collected.valueErrors.push(...info.contextErrors);
    placeInjection(collected, info, sourceFile);
  }

  private stampCollected(
    localInjections: Map<TokenId, InjectionInfo>,
    multiInjections: Map<TokenId, InjectionInfo[]> | undefined,
    duplicates: InjectionInfo[],
    containerKey: string,
  ): void {
    const stamp = (info: InjectionInfo) => {
      stampRegistration(this.syntax, info.definition, info.node, containerKey, this.context.root);
    };
    for (const info of localInjections.values()) stamp(info);
    if (multiInjections) {
      for (const infos of multiInjections.values()) {
        for (const info of infos) stamp(info);
      }
    }
    for (const info of duplicates) stamp(info);
  }

  /** Local, extends, parent, and legacy tokens. `expects` stay in the stamp set only. */
  private restampDependencyEdges(configs: Map<string, ConfigGraph>): void {
    for (const config of configs.values()) {
      const known = new Set<TokenId>();
      const multi = new Set<TokenId>();
      this.collectStampTokens(config, configs, known, multi);
      this.writeDependencyEdges(config, known, multi);
    }
  }

  private collectStampTokens(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>,
    known: Set<TokenId>,
    multi: Set<TokenId>,
  ): void {
    const view = buildContainerTokenView(this.syntax, config, allConfigs, { semantics: this.semantics, root: this.context.root });
    for (const tokenId of view.single) known.add(tokenId);
    for (const tokenId of view.multi) {
      known.add(tokenId);
      multi.add(tokenId);
    }
    if (config.expectedExternalTokens) {
      for (const tokenId of config.expectedExternalTokens) known.add(tokenId);
    }
  }

  private writeDependencyEdges(config: ConfigGraph, known: Set<TokenId>, multi: Set<TokenId>): void {
    const stamp = (info: InjectionInfo) => {
      const edges = this.dependencyAnalyzer.edgesFor(info.definition, known);
      for (const edge of edges) edge.multi = multi.has(edge.tokenId);
      info.definition.dependencyEdges = edges;
    };
    const infos = [...config.localInjections.values(), ...[...(config.multiInjections?.values() ?? [])].flat(), ...config.duplicates];
    this.dependencyAnalyzer.readAhead(infos.map((info) => info.definition));
    for (const info of infos) stamp(info);
  }

  private parseInjection(
    obj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    containerKey: string,
    index: number,
    isPartial: boolean,
  ): InjectionInfo | LocatedError | null {
    let result: ReturnType<InjectionParser['parse']>;
    try {
      result = this.injectionParser.parse(obj, sourceFile, isPartial ? 'definePartialConfig' : 'defineBuilderConfig');
    } catch (error) {
      if (error instanceof NeoTokenError) {
        // The refusal of an unfollowable interface token sits at the token. Every other reason sits at the registration.
        if (error.reason !== undefined) return unfollowedTokenError(error, obj, sourceFile);
        return { type: 'unsupported', code: error.code, message: error.message, node: obj, sourceFile };
      }
      throw error;
    }
    if (result === null) return null;

    // LocatedError has a `message` field; ParsedInjection has __kind: 'parsed'
    if (!('__kind' in result)) return result as LocatedError;

    const parsed = result;
    const definition: ServiceDefinition = {
      tokenId: parsed.tokenId,
      type: parsed.registrationType,
      lifecycle: parsed.lifecycle,
      isInterfaceToken: parsed.isInterfaceToken || undefined,
      isValueToken: parsed.isValueToken || undefined,
      valueSource: parsed.valueSource,
      valueOrigin: parsed.valueOrigin,
      factorySource: parsed.factorySource,
      factoryOrigin: parsed.factoryOrigin,
      factoryBindings: parsed.factoryBindings,
      isScoped: parsed.isScoped,
      isAsync: parsed.isAsync || undefined,
      isDisposable: parsed.isDisposable || undefined,
      isAsyncDisposable: parsed.isAsyncDisposable || undefined,
      symbolDisposer: parsed.symbolDisposer || undefined,
      implementationLocalName: parsed.implementationLocalName,
      tokenLocalName: parsed.tokenLocalName,
      implementationBinding: parsed.implementationBinding,
      tokenBinding: parsed.tokenBinding,
      tokenType: parsed.tokenType,
      aliasTarget: parsed.aliasTarget,
      factoryDependencies: parsed.factoryDependencies,
      factoryParameterless: parsed.factoryParameterless,
      opaque: parsed.opaque,
      ownership: parsed.registrationType === 'value' || parsed.registrationType === 'factory'
        ? parsed.ownership
        : undefined,
      valueCapture: parsed.registrationType === 'value' && !isPartial
        ? valueCaptureFor(containerKey, index)
        : undefined,
    };
    this.table.record(definition, {
      registrationNode: obj,
      implementationSymbol: parsed.implementationSymbol
        ? this.tokenResolverService.resolveSymbol(parsed.implementationSymbol)
        : undefined,
      tokenSymbol: parsed.tokenSymbol
        ? this.tokenResolverService.resolveSymbol(parsed.tokenSymbol)
        : undefined,
    });
    return {
      __kind: 'info',
      definition,
      node: obj,
      tokenText: parsed.tokenText,
      isScoped: parsed.isScoped,
      isMulti: parsed.isMulti,
      warnings: parsed.dependenciesWarning ? [parsed.dependenciesWarning] : undefined,
      contextErrors: parsed.contextErrors,
    };
  }

  /**
   * The tokens of the alias registrations of a builder and of the partials folded into it. An alias builds nothing, so
   * it cannot be an `eager` root: `readOptimization` refuses it and says to list its target.
   */
  private aliasTokensOf(config: ConfigGraph, configs: Map<string, ConfigGraph>): Set<TokenId> {
    const aliases = new Set<TokenId>();
    const seen = new Set<string>();
    const visit = (current: ConfigGraph): void => {
      for (const link of current.extendsLinks ?? []) {
        if (seen.has(link.key)) continue;
        seen.add(link.key);
        const partial = configs.get(link.key);
        if (partial) visit(partial);
      }
      for (const [id, info] of current.localInjections) {
        if (info.definition.type === 'alias') aliases.add(id);
      }
    };
    visit(config);
    return aliases;
  }

  /** A partial useValue reads the expression written in `extends`, once per host. The capture string is metadata on this shared partial, not a per-host copy. */
  private bindExtendsCaptures(configs: Map<string, ConfigGraph>): void {
    for (const config of configs.values()) {
      if (config.type !== 'builder') continue;
      this.bindExtendsOf(config, configs, new Set());
    }
  }

  private bindExtendsOf(config: ConfigGraph, configs: Map<string, ConfigGraph>, seen: Set<string>): void {
    const arg = this.configObjectOf(config.node);
    const elements = arg ? this.arrayElements(arg, 'extends') : undefined;
    if (!elements) return;
    for (const element of elements) {
      const binding = extendsCaptureText(this.syntax, element);
      const call = binding ? this.partialCallFor(element) : undefined;
      const partial = call ? configs.get(containerKeyFor(this.syntax, call, this.context.root)) : undefined;
      if (!binding || !partial?.containerKey || seen.has(partial.containerKey)) continue;
      seen.add(partial.containerKey);
      this.writePartialCaptures(partial, binding);
      this.bindExtendsOf(partial, configs, seen);
    }
  }

  private writePartialCaptures(partial: ConfigGraph, binding: string): void {
    const write = (info: InjectionInfo) => {
      if (info.definition.type !== 'value') return;
      const index = this.injectionIndex(partial, info.node);
      if (index === undefined) return;
      info.definition.valueCapture = valueCaptureFor(partial.containerKey, index, binding);
      info.definition.valueCaptureRead = true;
    };
    for (const info of partial.localInjections.values()) write(info);
    if (partial.multiInjections) {
      for (const infos of partial.multiInjections.values()) infos.forEach(write);
    }
    for (const info of partial.duplicates) write(info);
  }

  private injectionIndex(partial: ConfigGraph, node: ts.Node): number | undefined {
    const arg = this.configObjectOf(partial.node);
    const elements = arg ? this.arrayElements(arg, 'injections') : undefined;
    if (!elements) return undefined;
    const index = elements.findIndex((element) => element === node);
    return index >= 0 ? index : undefined;
  }

  private partialCallFor(element: ts.Expression): ts.CallExpression | undefined {
    if (!this.syntax.is(element, 'Identifier') && !this.syntax.is(element, 'PropertyAccessExpression')) return undefined;
    const located = this.syntax.is(element, 'PropertyAccessExpression') ? child<ts.Node>(this.syntax, element, 'name') : element;
    if (located === undefined) return undefined;
    const symbol = this.semantics.symbolAt(located);
    if (!symbol) return undefined;
    const resolved = this.tokenResolverService.resolveSymbol(symbol);
    const call = this.initializerCallOf(valueDeclarationNode(this.semantics, resolved) ?? declarationNodes(this.semantics, resolved)[0]);
    if (!call) return undefined;
    return resolveNeoMarkerOf(this.syntax, this.semantics, call) === 'definePartialConfig' ? call : undefined;
  }

  private getExtendsRefs(configObj: ts.ObjectLiteralExpression): string[] {
    const refs: string[] = [];

    for (const element of this.arrayElements(configObj, 'extends') ?? []) {
      const name = extendsReferenceName(this.syntax, this.semantics, element);
      if (name) refs.push(name);
    }

    return refs;
  }

  private getUseContainerRef(configObj: ts.ObjectLiteralExpression): string | null {
    const useContainer = this.propertyInitializer(configObj, 'useContainer');

    if (useContainer && this.syntax.is(useContainer, 'Identifier')) {
      return textOfName(this.syntax, useContainer);
    }

    return null;
  }

  private getContainerName(configObj: ts.ObjectLiteralExpression): string | undefined {
    const nameValue = this.propertyInitializer(configObj, 'name');

    if (nameValue && this.syntax.is(nameValue, 'StringLiteral')) {
      return textOfName(this.syntax, nameValue);
    }

    return undefined;
  }

  /**
   * What `useContainer: parent` names. The identifier is resolved through its symbol and its
   * aliases, so an imported or renamed parent is the config it points to, not the first
   * identifier with the same text in the file.
   */
  private resolveUseContainer(
    configObj: ts.ObjectLiteralExpression,
  ): { kind: 'config'; key: string } | { kind: 'declared'; tokens: Set<string> | undefined } | undefined {
    const useContainer = this.propertyInitializer(configObj, 'useContainer');
    if (!useContainer || !this.syntax.is(useContainer, 'Identifier')) return undefined;
    const symbol = this.semantics.symbolAt(useContainer);
    if (!symbol) return undefined;
    const resolved = this.tokenResolverService.resolveSymbol(symbol);
    const call = this.initializerCallOf(valueDeclarationNode(this.semantics, resolved) ?? declarationNodes(this.semantics, resolved)[0]);
    if (!call) return undefined;
    const marker = resolveNeoMarkerOf(this.syntax, this.semantics, call);
    if (marker === 'defineBuilderConfig' || marker === 'definePartialConfig') {
      return { kind: 'config', key: containerKeyFor(this.syntax, call, this.context.root) };
    }
    if (marker === 'declareContainerTokens') {
      return { kind: 'declared', tokens: this.extractDeclaredTokens(call) };
    }
    return undefined;
  }

  /** The partials listed in `extends`, by identity. A list that is not inline, and a spread, are errors. */
  private extendsLinksOf(
    configObj: ts.ObjectLiteralExpression,
    type: ConfigType,
    sourceFile: ts.SourceFile,
  ): { links: ExtendsLink[]; errors: LocatedError[] } {
    const links: ExtendsLink[] = [];
    const errors: LocatedError[] = [];
    const marker = markerOf(type);
    const extendsBinding = this.namedValue(configObj, 'extends');
    if (!extendsBinding) return { links, errors };
    if (!this.syntax.is(extendsBinding.value, 'ArrayLiteralExpression')) {
      errors.push(inlineShapeError(extendsBinding.value, sourceFile, 'extends', marker));
      return { links, errors };
    }
    for (const element of children<ts.Expression>(this.syntax, extendsBinding.value, 'elements')) {
      if (this.syntax.is(element, 'SpreadElement')) {
        errors.push(inlineShapeError(element, sourceFile, 'an extends element', marker));
        continue;
      }
      const binding = extendsCaptureText(this.syntax, element);
      const call = binding ? this.partialCallFor(element) : undefined;
      // A definePartialConfig(...) call written in extends is not read: its registrations would be lost.
      if (
        !binding
        && isKind<ts.CallExpression>(this.syntax, element, 'CallExpression')
        && resolveNeoMarkerOf(this.syntax, this.semantics, element) === 'definePartialConfig'
      ) {
        errors.push({
          type: 'unsupported',
          code: 'NEO_CONFIG_UNSUPPORTED',
          message: `NEO_CONFIG_UNSUPPORTED: a definePartialConfig(...) call inside extends of ${marker} is not read. Declare the partial in a const and list that const in extends.`,
          node: element,
          sourceFile,
          context: { reason: 'inline-shape' },
        });
        continue;
      }
      // pick() and a conditional name no partial, so they are refused here.
      if (!binding || !call) {
        errors.push(inlineShapeError(element, sourceFile, 'an extends element', marker));
        continue;
      }
      links.push({ key: containerKeyFor(this.syntax, call, this.context.root), binding });
    }
    return { links, errors };
  }

  /** A spread, a string key, or a computed key is not a configuration property the build reads. Shorthand stays. */
  private configPropertyErrors(
    configObj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    marker: ConfigMarker,
  ): LocatedError[] {
    const errors: LocatedError[] = [];
    const remedy = 'Write it as `key: value` with an identifier key.';
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, configObj, 'properties')) {
      if (this.isRefusedConfigProperty(prop)) {
        errors.push(inlineShapeError(prop, sourceFile, 'a configuration property', marker, remedy));
      }
    }
    return errors;
  }

  private isRefusedConfigProperty(prop: ts.ObjectLiteralElement): boolean {
    if (this.syntax.is(prop, 'SpreadAssignment')) return true;
    if (!this.syntax.is(prop, 'PropertyAssignment')) return false;
    const name = child(this.syntax, prop, 'name');
    return name !== undefined && (this.syntax.is(name, 'StringLiteral') || this.syntax.is(name, 'ComputedPropertyName'));
  }

  /** A property written `name: value`, or the shorthand `name`. */
  private namedValue(obj: ts.ObjectLiteralExpression, name: string): { value: ts.Expression } | undefined {
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, obj, 'properties')) {
      const propName = child<ts.Identifier>(this.syntax, prop, 'name');
      if (propName === undefined) continue;
      if (this.syntax.is(prop, 'PropertyAssignment') && this.syntax.is(propName, 'Identifier') && this.syntax.literalTextOf(propName) === name) {
        const value = child<ts.Expression>(this.syntax, prop, 'initializer');
        if (value) return { value };
      }
      if (this.syntax.is(prop, 'ShorthandPropertyAssignment') && this.syntax.literalTextOf(propName) === name) {
        return { value: propName };
      }
    }
    return undefined;
  }

  /**
   * Extracts tokens from declareContainerTokens<{ Token: Type }>().
   *
   * @param node - The declareContainerTokens call expression
   * @returns Set of token IDs or undefined if empty
   */
  private extractDeclaredTokens(node: ts.CallExpression): Set<string> | undefined {
    const typeArguments = children<ts.TypeNode>(this.syntax, node, 'typeArguments');
    if (typeArguments.length === 0) {
      return undefined;
    }

    const typeArg = typeArguments[0];
    const type = this.semantics.typeFromTypeNode(typeArg);

    const tokens = new Set<string>();
    const properties = this.semantics.propertiesOf(type);

    for (const prop of properties) {
      const propType = this.semantics.typeOfSymbol(prop);
      if (propType) {
        const tokenId = this.tokenResolverService.getTypeId(propType);
        tokens.add(tokenId);
      }
    }

    return tokens.size > 0 ? tokens : undefined;
  }

  private findProperty(
    obj: ts.ObjectLiteralExpression,
    name: string
  ): ts.PropertyAssignment | undefined {
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, obj, 'properties')) {
      const propName = child(this.syntax, prop, 'name');
      if (
        isKind<ts.PropertyAssignment>(this.syntax, prop, 'PropertyAssignment') &&
        propName !== undefined &&
        this.syntax.is(propName, 'Identifier') &&
        this.syntax.literalTextOf(propName) === name
      ) {
        return prop;
      }
    }
    return undefined;
  }

  /** The value of the property `name` written `name: value`. */
  private propertyInitializer(obj: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
    const prop = this.findProperty(obj, name);
    return prop ? child<ts.Expression>(this.syntax, prop, 'initializer') : undefined;
  }

  /** The elements of the property `name` when its value is an array literal. */
  private arrayElements(obj: ts.ObjectLiteralExpression, name: string): readonly ts.Expression[] | undefined {
    const value = this.propertyInitializer(obj, name);
    return value && this.syntax.is(value, 'ArrayLiteralExpression') ? children<ts.Expression>(this.syntax, value, 'elements') : undefined;
  }

  /** The first argument of a config call, when it is an object literal. */
  private configObjectOf(call: ts.CallExpression): ts.ObjectLiteralExpression | undefined {
    const arg = children<ts.Expression>(this.syntax, call, 'arguments')[0];
    return isKind<ts.ObjectLiteralExpression>(this.syntax, arg, 'ObjectLiteralExpression') ? arg : undefined;
  }

  /** The call a variable declaration is initialized with, `undefined` for any other declaration. */
  private initializerCallOf(declaration: ts.Declaration | undefined): ts.CallExpression | undefined {
    if (!declaration || !this.syntax.is(declaration, 'VariableDeclaration')) return undefined;
    const initializer = child<ts.Expression>(this.syntax, declaration, 'initializer');
    return isKind<ts.CallExpression>(this.syntax, initializer, 'CallExpression') ? initializer : undefined;
  }

  /**
   * Generates a unique container ID from the 'name' field or a hash.
   * Priority 1: Use the 'name' field from the config object
   * Priority 2: Generate a stable hash based on file + position + content
   *
   * @param configObject - The configuration object literal
   * @param sourceFile - Source file containing the config
   * @param position - Position of the config in the file
   * @returns Unique container ID
   */
  private generateContainerId(
    configObject: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    position: number
  ): string {
    // Priority 1: Extract the 'name' field
    const configName = this.extractConfigName(configObject);
    if (configName) {
      return configName;
    }

    // Priority 2: Generate a hash using HashUtils
    const fileName = basename(this.syntax.fileNameOf(sourceFile), '.ts');
    const configText = this.syntax.textOf(configObject);

    return HashUtils.generateContainerId(fileName, position, configText);
  }

  /**
   * Extracts the value of the 'name' field from a config object.
   *
   * @param configObject - The configuration object literal
   * @returns The name string or undefined if not present
   */
  private extractConfigName(configObject: ts.ObjectLiteralExpression): string | undefined {
    const nameValue = this.propertyInitializer(configObject, 'name');

    // The value should be a string literal
    if (nameValue && this.syntax.is(nameValue, 'StringLiteral')) {
      return textOfName(this.syntax, nameValue);
    }

    return undefined;
  }

  /**
   * Extracts the `expects` array from a partial config object and resolves
   * each element to a TokenId using the same strategies as InjectionParser.
   */
  private collectExpectedTokens(
    configObj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile
  ): { tokens: Set<string> | undefined; errors: LocatedError[] } {
    const expects = this.arrayElements(configObj, 'expects');
    if (!expects) {
      return { tokens: undefined, errors: [] };
    }

    const tokenIds = new Set<string>();
    const errors: LocatedError[] = [];

    for (const element of expects) {
      try {
        const tokenId = this.resolveExpectedTokenId(element);
        if (tokenId) tokenIds.add(tokenId);
      } catch (err) {
        if (err instanceof NeoTokenError && err.reason !== undefined) {
          errors.push(unfollowedTokenError(err, element, sourceFile));
          continue;
        }
        errors.push({
          type: 'type-mismatch',
          message: `Invalid token in expects: ${err instanceof Error ? err.message : String(err)}`,
          node: element,
          sourceFile,
        });
      }
    }

    return {
      tokens: tokenIds.size > 0 ? tokenIds : undefined,
      errors,
    };
  }

  /**
   * Reads the literal `runtime.profile` and `scopeInputs` of a builder. A token a registration of the builder, or of
   * a partial folded into it, also provides cannot be an input: `readScopeInputs` reports it at that registration.
   */
  private readRuntimeAndInputs(
    config: ConfigGraph,
    configArg: ts.ObjectLiteralExpression,
    optimization: OptimizationTarget,
    configs: Map<string, ConfigGraph>,
  ): void {
    readRuntimeProfile(this.syntax, configArg, optimization);
    readInitialization(this.syntax, configArg, optimization);
    readScopeInputs(this.syntax, configArg, optimization, {
      classify: (expr) => this.scopeInputTokenId(expr),
      registered: this.registrationSites(config, configs, new Set()),
      table: this.table,
    });
    config.scopeInputs = optimization.scopeInputs;
  }

  /** The registration that provides each token of a builder: its own and those of the partials it extends, the first one wins. */
  private registrationSites(config: ConfigGraph, configs: Map<string, ConfigGraph>, seen: Set<string>): Map<TokenId, ts.Node> {
    const sites = new Map<TokenId, ts.Node>();
    for (const link of config.extendsLinks ?? []) {
      if (seen.has(link.key)) continue;
      seen.add(link.key);
      const partial = configs.get(link.key);
      if (!partial) continue;
      for (const [id, node] of this.registrationSites(partial, configs, seen)) {
        if (!sites.has(id)) sites.set(id, node);
      }
    }
    for (const [id, info] of config.localInjections) {
      if (!sites.has(id)) sites.set(id, info.node);
    }
    for (const [id, infos] of config.multiInjections ?? []) {
      if (!sites.has(id) && infos[0]) sites.set(id, infos[0].node);
    }
    return sites;
  }

  /** `scopeInputs` of a partial. The type refuses it too (`PartialConfig` has no such member). */
  private partialInputErrors(configArg: ts.ObjectLiteralExpression, type: ConfigType, sourceFile: ts.SourceFile): LocatedError[] {
    const property = type === 'partial' ? this.findProperty(configArg, 'scopeInputs') : undefined;
    if (!property) return [];
    return [{ type: 'unsupported', code: 'NEO_CONFIG_UNSUPPORTED', message: PARTIAL_SCOPE_INPUTS_MESSAGE, node: property, sourceFile, context: { reason: 'partial-scope-inputs' } }];
  }

  /** `initialization` of a partial. The type refuses it too (`PartialConfig` has no such member): the bound belongs to the builder. */
  private partialInitializationErrors(configArg: ts.ObjectLiteralExpression, type: ConfigType, sourceFile: ts.SourceFile): LocatedError[] {
    const property = type === 'partial' ? this.findProperty(configArg, 'initialization') : undefined;
    if (!property) return [];
    return [{ type: 'unsupported', code: 'NEO_CONFIG_UNSUPPORTED', message: PARTIAL_INITIALIZATION_MESSAGE, node: property, sourceFile, context: { reason: 'partial-initialization' } }];
  }

  /** The id of an interface or property token expression, `undefined` for anything else (a class, an object, a call). */
  private scopeInputTokenId(expr: ts.Expression): TokenId | undefined {
    try {
      const resolved = this.tokenResolverService.resolveToInitializer(expr) ?? expr;
      if (this.tokenResolverService.isUseInterfaceCall(resolved)) return this.tokenResolverService.extractInterfaceTokenId(resolved);
      if (this.tokenResolverService.isUsePropertyCall(resolved)) return this.tokenResolverService.extractPropertyTokenId(resolved);
    } catch (error) {
      if (!(error instanceof NeoTokenError)) throw error;
    }
    return undefined;
  }

  /**
   * Resolves a single `expects` element to a TokenId.
   * Handles: useInterface<T>(), useProperty<T>(), and class constructor references.
   */
  private resolveExpectedTokenId(element: ts.Expression): string | null {
    const resolved = this.tokenResolverService.resolveToInitializer(element) ?? element;

    if (this.tokenResolverService.isUseInterfaceCall(resolved)) {
      return this.tokenResolverService.extractInterfaceTokenId(resolved);
    }

    if (this.tokenResolverService.isUsePropertyCall(resolved)) {
      return this.tokenResolverService.extractPropertyTokenId(resolved);
    }

    // Class token — the constructor type itself is the token
    const type = this.semantics.typeAt(element);
    return this.tokenResolverService.getTypeIdFromConstructor(type, element);
  }
}

/** The refusal of an interface token the build cannot follow: at the token expression, `fallback` when it has none. */
function unfollowedTokenError(error: NeoTokenError, fallback: ts.Node, sourceFile: ts.SourceFile): LocatedError {
  return {
    type: 'unsupported',
    code: error.code,
    message: error.message,
    node: error.node ?? fallback,
    sourceFile,
    context: { reason: error.reason as DiagnosticReason },
  };
}
