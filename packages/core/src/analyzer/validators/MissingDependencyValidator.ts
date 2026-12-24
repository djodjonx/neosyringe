import type { ts } from '../shared/plainFacts';
import type { Syntax, SourceFileRef } from '../../compiler';
import type { LocatedError, ConfigGraph, TokenId } from '../types';
import type { DeclaredEntry } from '../shared/plainFacts';
import type { ServiceDefinition } from '../../model/graph';
import type { AnalysisContext } from '../../model/analysisContext';
import type { IValidator, ValidationContext } from './Validator';
import type { IErrorFormatter } from '../errors/ErrorFormatter';
import { buildContainerTokenView, collectResolutionUsagesWith, type ContainerTokenView, type ResolutionUsage } from '../collectors/resolutionUsages';
import { DependencyAnalyzer } from './DependencyAnalyzer';
import { INTERFACE_TOKEN_UNFOLLOWED } from '../errors/NeoTokenError';
import { findTokenAssignment } from '../utils/PropertyFinder';
import { getSimpleName } from '../utils/TokenUtils';
import {
  MULTI_ONLY_CODE,
  MULTI_ONLY_REASON,
  consumerNameOf,
  multiOnlyParameterMessage,
  requiredClassEdges,
} from '../shared/multiOnlyParameter';
import type { Semantics } from '../../compiler';

/**
 * Validates that all required dependencies are available in the container.
 * - For partialConfig: checks only local injections
 * - For defineBuilder: checks local + parent + extends (recursive)
 */
export class MissingDependencyValidator implements IValidator {
  readonly name = 'MissingDependencyValidator';

  constructor(
    private readonly syntax: Syntax,
    private errorFormatter: IErrorFormatter,
    private dependencyAnalyzer: DependencyAnalyzer,
    private semantics: Semantics,
    private context: AnalysisContext,
  ) {}

  /**
   * Checks each resolve / resolveAll, and each token of a resolveMany list, in this file against that call's container.
   * A diagnostic points at `usage.at`: the call, or the element of a resolveMany list.
   * Constructor checks stay on {@link validate} and still union single and multi.
   */
  validateResolutionUsages(sourceFile: SourceFileRef, allConfigs: Map<string, ConfigGraph>): LocatedError[] {
    const errors: LocatedError[] = [];
    const usages = collectResolutionUsagesWith(sourceFile, this.semantics, this.context, this.syntax);
    const views = new Map<string, ContainerTokenView>();
    for (const usage of usages) {
      if (!usage.containerKey) {
        errors.push(this.unknownContainer(usage.at, sourceFile, usage.dynamicList === true));
        continue;
      }
      const view = this.viewFor(allConfigs, usage.containerKey, views);
      if (!view) {
        errors.push(this.unknownContainer(usage.at, sourceFile));
        continue;
      }
      if (usage.refused) {
        errors.push({
          type: 'unsupported',
          code: 'NEO_TOKEN_UNSUPPORTED',
          severity: 'error',
          message: usage.refused.message,
          node: usage.refused.node ?? usage.at,
          sourceFile,
          containerId: usage.containerKey,
          context: { reason: INTERFACE_TOKEN_UNFOLLOWED },
        });
        continue;
      }
      if (!usage.tokenId) continue;
      const allowed = usage.kind === 'resolveAll' ? view.multi : view.single;
      const other = usage.kind === 'resolveAll' ? view.single : view.multi;
      if (view.closedPrivate.has(usage.tokenId) && !allowed.has(usage.tokenId)) {
        errors.push({
          type: 'unsupported',
          code: 'NEO_ROOT_NOT_EXPORTED',
          severity: 'error',
          message: `NEO_ROOT_NOT_EXPORTED: '${getSimpleName(usage.tokenId)}' is not an exported root of this closed container.`,
          node: usage.at,
          sourceFile,
          containerId: usage.containerKey,
        });
        continue;
      }
      if (allowed.has(usage.tokenId)) {
        // The token exists. A closed container still refuses it outside its roots.
        // ADR006 lines 29-31. Factory context is not this path.
        const denied = this.privateRoot(allConfigs.get(usage.containerKey), usage, usage.tokenId, sourceFile);
        if (denied) errors.push(denied);
        continue;
      }
      if (usage.kind === 'resolve' && other.has(usage.tokenId)) {
        errors.push({
          type: 'unsupported',
          code: 'NEO_MULTI_REQUIRES_RESOLVE_ALL',
          severity: 'error',
          message: `NEO_MULTI_REQUIRES_RESOLVE_ALL: '${getSimpleName(usage.tokenId)}' is multi; use resolveAll`,
          node: usage.at,
          sourceFile,
          containerId: usage.containerKey,
          context: { tokenText: usage.tokenId },
        });
        continue;
      }
      // Open mode: resolveAll of a single or absent token returns [] and is not a miss.
      if (usage.kind === 'resolveAll') continue;
      errors.push({
        type: 'missing',
        code: 'NEO_MISSING_PROVIDER',
        severity: 'error',
        message: `NEO_MISSING_PROVIDER: '${getSimpleName(usage.tokenId)}' is not in container '${usage.containerKey}'`,
        node: usage.at,
        sourceFile,
        containerId: usage.containerKey,
        context: { tokenText: usage.tokenId },
      });
    }
    return errors;
  }

  private viewFor(
    allConfigs: Map<string, ConfigGraph>,
    key: string,
    cache: Map<string, ContainerTokenView>,
  ): ContainerTokenView | undefined {
    const cached = cache.get(key);
    if (cached) return cached;
    const config = allConfigs.get(key);
    if (!config) return undefined;
    const view = buildContainerTokenView(this.syntax, config, allConfigs, { semantics: this.semantics, root: this.context.root });
    cache.set(key, view);
    return view;
  }

  /** resolve of a retained private token. ADR006 lines 29-31. */
  private privateRoot(
    config: ConfigGraph | undefined,
    usage: ResolutionUsage,
    tokenId: TokenId,
    sourceFile: SourceFileRef,
  ): LocatedError | undefined {
    const { kind, at: node, containerKey: containerId } = usage;
    if (!config || config.optimizationMode !== 'closed') return undefined;
    const roots = kind === 'resolveAll' ? config.publicMultiRoots : config.publicRoots;
    if (roots?.includes(tokenId)) return undefined;
    return {
      type: 'unsupported',
      code: 'NEO_ROOT_NOT_EXPORTED',
      severity: 'error',
      message: `NEO_ROOT_NOT_EXPORTED: '${getSimpleName(tokenId)}' is not an exported root of this closed container.`,
      node,
      sourceFile,
      containerId,
    };
  }

  /** `dynamicList`: a resolveMany list the analyzer cannot read, on a container it knows. Same rule, same severity. */
  private unknownContainer(node: ts.Node, sourceFile: SourceFileRef, dynamicList = false): LocatedError {
    return {
      type: 'unsupported',
      code: 'NEO_UNKNOWN_CONTAINER',
      severity: this.context.validation === 'compatible' ? 'warning' : 'error',
      message: dynamicList
        ? 'NEO_UNKNOWN_CONTAINER: resolveMany tokens are not a literal list'
        : 'NEO_UNKNOWN_CONTAINER: resolve receiver is not a known container',
      node,
      sourceFile,
      context: { reason: dynamicList ? 'dynamic-list' : 'unknown-receiver' },
    };
  }

  validate(config: ConfigGraph, context: ValidationContext): LocatedError[] {
    const errors: LocatedError[] = [];

    const declared = this.declaredEntries(config, context.allConfigs, new Set());
    const availableTokens = this.collectAvailableTokens(config, context);
    // A declared entry is provided through a NeoSyringe parent too.
    for (const tokenId of declared.keys()) availableTokens.add(tokenId);
    const multiOnly = this.multiOnlyTokens(config, context);
    errors.push(...this.declaredEntryErrors(config, context.allConfigs, declared, availableTokens, multiOnly));

    const checkInfo = (info: import('../types').InjectionInfo) => {
      for (const diagnostic of this.dependencyAnalyzer.constructorDiagnostics(info.definition, availableTokens)) {
        errors.push({
          type: 'unsupported',
          code: diagnostic.code,
          message: diagnostic.message,
          node: diagnostic.node ?? info.node,
          sourceFile: config.sourceFile,
        });
      }
      const requiredDeps = this.dependencyAnalyzer.getRequiredDependencies(
        info.definition,
        availableTokens  // pass so property tokens are matched correctly
      );
      const optionalDeps = this.dependencyAnalyzer.getOptionalDependencyIds(
        info.definition,
        availableTokens,
      );
      if (info.definition.type === 'alias') {
        const multi = info.definition.dependencyEdges?.some((edge) => edge.multi) === true;
        if (multi) {
          errors.push({
            type: 'unsupported',
            code: 'NEO_MULTI_REQUIRES_RESOLVE_ALL',
            message: `NEO_MULTI_REQUIRES_RESOLVE_ALL: alias '${info.tokenText}' targets the multi token '${getSimpleName(requiredDeps[0] ?? '')}'; an alias answers one object, use resolveAll on the target.`,
            node: findTokenAssignment(this.syntax, info.node) ?? info.node,
            sourceFile: config.sourceFile,
            context: { tokenText: requiredDeps[0] },
          });
          return;
        }
      }
      for (const depTokenId of requiredDeps) {
        if (!availableTokens.has(depTokenId) && !optionalDeps.has(depTokenId)) {
          const tokenNode = findTokenAssignment(this.syntax, info.node);
          const errorNode = tokenNode || info.node;
          errors.push({
            type: 'missing',
            code: 'NEO_MISSING_PROVIDER',
            message: `Missing injection: '${getSimpleName(depTokenId)}' required by '${info.tokenText}' is not registered in this ${config.type === 'builder' ? 'builder nor its parents/extends' : 'partial config'}`,
            node: errorNode,
            sourceFile: config.sourceFile,
            context: {
              tokenText: depTokenId,
              chain: [getSimpleName(info.definition.tokenId), getSimpleName(depTokenId)],
            },
          });
        }
      }
      errors.push(...this.multiOnlyErrors(info, multiOnly, config.sourceFile, declared));
    };

    for (const [_tokenId, info] of config.localInjections) {
      checkInfo(info);
    }

    if (config.multiInjections) {
      for (const [_tokenId, infos] of config.multiInjections) {
        for (const info of infos) {
          checkInfo(info);
        }
      }
    }

    // A consumer in an extended partial is built with the registrations of this builder: a token the builder only gives
    // as multi leaves it `undefined`, which the partial alone cannot see. The partial reports its own multi tokens.
    if (config.type === 'builder') {
      for (const { partial } of this.extendedPartials(config, context.allConfigs)) {
        const ownMultiOnly = this.multiOnlyTokens(partial, { allConfigs: context.allConfigs });
        const fromBuilder = new Set([...multiOnly].filter((tokenId) => !ownMultiOnly.has(tokenId)));
        if (fromBuilder.size === 0) continue;
        for (const info of [...partial.localInjections.values(), ...[...(partial.multiInjections?.values() ?? [])].flat()]) {
          errors.push(...this.multiOnlyErrors(info, fromBuilder, partial.sourceFile, declared));
        }
      }
    }

    // Phase 2: verify builder satisfies all partial expects
    if (config.type === 'builder') {
      errors.push(...this.checkPartialExpectsSatisfied(config, context, availableTokens));
    }

    return errors;
  }

  /**
   * The `declareContainerTokens` entries a builder reads from the old container: its own, or those of the NeoSyringe
   * parents above it. A token one of them registers is read from that parent. A closed parent gives its roots only.
   */
  private declaredEntries(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>,
    seen: Set<string>,
  ): Map<TokenId, DeclaredEntry> {
    if (config.type !== 'builder') return new Map();
    if (config.useContainerKind === 'declared') return new Map(config.legacyParentEntries);
    const key = config.useContainerKind === 'config' ? config.useContainerKey : undefined;
    const parent = key === undefined ? undefined : allConfigs.get(key);
    if (key === undefined || !parent || parent.optimizationMode === 'closed' || seen.has(key)) return new Map();
    seen.add(key);
    const entries = this.declaredEntries(parent, allConfigs, seen);
    for (const tokenId of this.registeredTokens(parent, allConfigs)) entries.delete(tokenId);
    return entries;
  }

  /** What a builder registers itself, in its own lists and in those of the partials it extends. */
  private registeredTokens(config: ConfigGraph, allConfigs: Map<string, ConfigGraph>): Set<TokenId> {
    const sources = [config, ...this.extendedPartials(config, allConfigs).map(({ partial }) => partial)];
    return new Set(sources.flatMap((source) => [...source.localInjections.keys(), ...(source.multiInjections?.keys() ?? [])]));
  }

  /**
   * One error per take of a declared entry the old container cannot be asked for: a constructor parameter, a factory
   * dependency or an alias target, of the builder or of a partial it extends. An entry only resolved is not taken.
   */
  private declaredEntryErrors(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>,
    declared: ReadonlyMap<TokenId, DeclaredEntry>,
    available: Set<TokenId>,
    multiOnly: ReadonlySet<TokenId>,
  ): LocatedError[] {
    if (declared.size === 0) return [];
    const errors: LocatedError[] = [];
    // The generated code of the partials goes in the file of the builder too.
    const file = this.syntax.fileNameOf(config.sourceFile);
    const own = this.registeredTokens(config, allConfigs);
    const sources = [config, ...this.extendedPartials(config, allConfigs).map(({ partial }) => partial)];
    const single = new Set(sources.flatMap((source) => [...source.localInjections.keys()]));
    for (const input of config.scopeInputs ?? []) {
      own.add(input.tokenId);
      single.add(input.tokenId);
    }
    for (const source of sources) {
      for (const info of [...source.localInjections.values(), ...[...(source.multiInjections?.values() ?? [])].flat()]) {
        for (const take of this.takesOf(info.definition, available)) {
          // `multiOnlyErrors` refuses this one.
          if (take.parameter === 'required' && multiOnly.has(take.tokenId)) continue;
          // A multi registration answers resolveAll: a parameter of one object still reads the old container.
          const registered = (take.parameter === undefined ? own : single).has(take.tokenId);
          const entry = registered ? undefined : declared.get(take.tokenId);
          const why = entry && declaredRefusalOf(entry, file);
          if (!entry || why === undefined) continue;
          errors.push({
            type: 'unsupported',
            code: 'NEO_TOKEN_UNSUPPORTED',
            message:
              `NEO_TOKEN_UNSUPPORTED: ${take.by} '${entry.name}', ${why} ` +
              `Take '${entry.name}' out of declareContainerTokens and register it with a factory (useFactory: true) ` +
              `that reads the old container.`,
            node: findTokenAssignment(this.syntax, info.node) ?? info.node,
            sourceFile: source.sourceFile,
            context: { tokenText: take.tokenId, reason: 'declared-entry' },
          });
        }
      }
    }
    return errors;
  }

  /** The tokens a registration takes, each with the words that name who takes it. */
  private takesOf(
    definition: ServiceDefinition,
    available: Set<TokenId>,
  ): { tokenId: TokenId; by: string; parameter?: 'required' | 'optional' }[] {
    const name = getSimpleName(definition.tokenId);
    if (definition.type === 'alias') {
      const target = definition.aliasTarget?.tokenId;
      return target === undefined ? [] : [{ tokenId: target, by: `alias '${name}' (useExisting) targets` }];
    }
    if (definition.type === 'factory') {
      return this.dependencyAnalyzer
        .getRequiredDependencies(definition)
        .map((tokenId) => ({ tokenId, by: `the dependencies of the factory of '${name}' take` }));
    }
    // An optional parameter is read from the old container too.
    const consumer = consumerNameOf(definition, this.dependencyAnalyzer.implementationNameOf(definition));
    const required = new Set(requiredClassEdges(definition).map((edge) => edge.tokenId));
    return this.dependencyAnalyzer.edgesFor(definition, available).map((edge) => ({
      tokenId: edge.tokenId,
      by: `constructor parameter '${edge.paramName}' of '${consumer}' takes`,
      parameter: required.has(edge.tokenId) ? 'required' : 'optional',
    }));
  }

  /** One error per required parameter of the registration whose token is multi-only. At the `token` property. */
  private multiOnlyErrors(
    info: import('../types').InjectionInfo,
    multiOnly: Set<TokenId>,
    sourceFile: SourceFileRef,
    declared: ReadonlyMap<TokenId, DeclaredEntry>,
  ): LocatedError[] {
    const errors: LocatedError[] = [];
    for (const edge of requiredClassEdges(info.definition)) {
      if (!multiOnly.has(edge.tokenId)) continue;
      const consumer = consumerNameOf(info.definition, this.dependencyAnalyzer.implementationNameOf(info.definition));
      errors.push({
        type: 'unsupported',
        code: MULTI_ONLY_CODE,
        message: multiOnlyParameterMessage(consumer, edge.paramName, edge.tokenId) + (declared.has(edge.tokenId)
          // A single provider of a declared token is a duplicate of the old container's.
          ? ` The old container is not read for it: take '${getSimpleName(edge.tokenId)}' out of declareContainerTokens before you register a single provider.`
          : ''),
        node: findTokenAssignment(this.syntax, info.node) ?? info.node,
        sourceFile,
        context: {
          tokenText: edge.tokenId,
          chain: [consumer, getSimpleName(edge.tokenId)],
          reason: MULTI_ONLY_REASON,
        },
      });
    }
    return errors;
  }

  /**
   * The tokens a required constructor parameter would leave `undefined`: multi registrations of this container or of a
   * partial it extends, and no single provider anywhere in its reach. A token in a rejected mixed registration is not
   * multi-only: the mixed error stays alone. A multi token of a parent container is not listed here.
   */
  private multiOnlyTokens(config: ConfigGraph, context: ValidationContext): Set<TokenId> {
    const sources = [config, ...this.extendedPartials(config, context.allConfigs).map(({ partial }) => partial)];
    const multi = new Set<TokenId>();
    const single = new Set<TokenId>();
    for (const source of sources) {
      for (const tokenId of source.multiInjections?.keys() ?? []) multi.add(tokenId);
      for (const tokenId of source.localInjections.keys()) single.add(tokenId);
      for (const info of source.conflicts ?? []) single.add(info.definition.tokenId);
    }
    for (const input of config.scopeInputs ?? []) single.add(input.tokenId);
    for (const tokenId of context.inheritedTokens?.keys() ?? []) single.add(tokenId);
    // A token the parent container provides too is read from the parent: the build does not refuse it.
    for (const tokenId of context.parentMultiTokens ?? []) single.add(tokenId);
    return new Set([...multi].filter((tokenId) => !single.has(tokenId)));
  }

  /**
   * Collects all available tokens in the current context.
   * - partialConfig: only local tokens
   * - defineBuilder: local + inherited from parent/extends + legacy parent tokens
   */
  private collectAvailableTokens(
    config: ConfigGraph,
    context: ValidationContext
  ): Set<TokenId> {
    const available = new Set<TokenId>();

    // Add local tokens
    for (const tokenId of config.localInjections.keys()) {
      available.add(tokenId);
    }

    // A scope input is provided by every scope: a consumer of it is satisfied.
    for (const input of config.scopeInputs ?? []) {
      available.add(input.tokenId);
    }

    // Add local multi-registration tokens — a consumer of a multi-registered
    // token is valid; the token IS provided, just via resolveAll().
    if (config.multiInjections) {
      for (const tokenId of config.multiInjections.keys()) {
        available.add(tokenId);
      }
    }

    // For partials: add tokens declared in `expects` — they will be provided
    // by the host BuilderConfig at assembly time, not by the partial itself.
    if (config.type === 'partial' && config.expectedExternalTokens) {
      for (const tokenId of config.expectedExternalTokens) {
        available.add(tokenId);
      }
    }

    // For builders, add inherited tokens
    if (config.type === 'builder' && context.inheritedTokens) {
      for (const tokenId of context.inheritedTokens.keys()) {
        available.add(tokenId);
      }
    }

    // A multi token of a parent or of an extended partial is provided, read with `{ all }`.
    if (config.type === 'builder' && context.inheritedMultiTokens) {
      for (const tokenId of context.inheritedMultiTokens) {
        available.add(tokenId);
      }
    }

    // For builders with legacy parent, add legacy parent tokens
    if (config.type === 'builder' && config.legacyParentTokens) {
      for (const tokenId of config.legacyParentTokens) {
        available.add(tokenId);
      }
    }

    return available;
  }

  /**
   * Phase 2: verifies that for each partial extended by this builder, all tokens
   * declared in the partial's `expects` are actually provided by the builder's
   * available token set (own injections + inherited + legacy parent).
   */
  private checkPartialExpectsSatisfied(
    config: ConfigGraph,
    context: ValidationContext,
    availableTokens: Set<TokenId>
  ): LocatedError[] {
    const errors: LocatedError[] = [];

    // Strict tokenId comparison: when the same interface is imported from the same
    // declaration file in both the partial and the builder, their tokenIds are identical
    // (the hash is derived from the symbol's declaration location, not the call site).
    // Using strict comparison preserves the hash-based collision protection.
    for (const { partial, label } of this.extendedPartials(config, context.allConfigs)) {
      if (!partial.expectedExternalTokens) continue;

      for (const tokenId of partial.expectedExternalTokens) {
        if (!availableTokens.has(tokenId)) {
          errors.push({
            type: 'missing',
            message: `Missing token: '${getSimpleName(tokenId)}' is declared in '${label}.expects' but is not provided by this builder or its parent container.`,
            node: config.node,
            sourceFile: config.sourceFile,
            context: { tokenText: tokenId },
          });
        }
      }
    }

    return errors;
  }

  /**
   * The partials a builder extends, by configuration identity. The label is the text the user wrote in
   * `extends` (`shared`, `B.basePart`), the one they can search for. A builder without links keeps the names it wrote.
   */
  private extendedPartials(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>,
  ): { partial: ConfigGraph; label: string }[] {
    const found: { partial: ConfigGraph; label: string }[] = [];
    if (config.extendsLinks) {
      for (const link of config.extendsLinks) {
        const partial = allConfigs.get(link.key);
        if (partial) found.push({ partial, label: link.binding });
      }
      return found;
    }
    for (const name of config.extendsRefs) {
      const partial = this.findPartialConfigByName(name, allConfigs);
      if (partial) found.push({ partial, label: name });
    }
    return found;
  }

  /** Finds a partial ConfigGraph by its variable name across all collected configs. */
  private findPartialConfigByName(
    name: string,
    allConfigs: Map<string, ConfigGraph>
  ): ConfigGraph | undefined {
    for (const cfg of allConfigs.values()) {
      if (cfg.name === name && cfg.type === 'partial') return cfg;
    }
    return undefined;
  }
}

/** Why generated code of `file` cannot hand the old container this entry, or `undefined` when it can. */
function declaredRefusalOf(entry: DeclaredEntry, file: string): string | undefined {
  if (entry.refusal === 'not-a-class') return 'an interface or a type, not a class: the old container gets no key for it.';
  if (entry.refusal === 'generic') return 'an instance of a generic class: the old container has one class for every instance.';
  if (entry.importedBy || entry.localFile === file) return undefined;
  return 'a class that generated code cannot import: no module exports it as a value (an export from its module keeps the entry).';
}
