import type { NameRefusals } from '../shared/unresolvedImports';
import type { ts } from '../shared/plainFacts';
import type { Syntax, SourceFileRef, SymbolRef } from '../../compiler';
import type { LocatedError, ConfigGraph, TokenId } from '../types';
import { createClassReferences, type DeclaredEntry, type InjectionInfo } from '../shared/plainFacts';
import { propertyExpressionOf, takenExpressionsOf } from '../shared/registrationGraph';
import { FactoryContractReader } from '../parsers/factoryContract';
import type { OtherSpellings } from '../collectors/otherSpellings';
import { ClassImports } from '../shared/classImports';
import { TokenResolverService } from '../shared/TokenResolverService';
import type { ServiceDefinition } from '../../model/graph';
import type { AnalysisContext } from '../../model/analysisContext';
import type { IValidator, ValidationContext } from './Validator';
import { containerLabel } from '../collectors/containerIdentity';
import {
  buildContainerTokenView,
  collectResolutionUsagesWith,
  genericSpellingOf,
  readToken,
  type ContainerTokenView,
  type ResolutionUsage,
  type TokenSpelling,
} from '../collectors/resolutionUsages';
import { INTERFACE_TOKEN_UNFOLLOWED, UNNAMED_TYPE } from '../errors/NeoTokenError';
import { DependencyAnalyzer } from './DependencyAnalyzer';
import { refusedDuplicates } from './partialDuplicates';
import { everyPartial, listedPartials, type ExtendedPartial } from '../shared/extendedPartials';
import { listCallError, listDependencyErrors, type ListReadReach } from './listReads';
import { findTokenAssignment } from '../utils/PropertyFinder';
import { getSimpleName } from '../utils/TokenUtils';
import { namesake, unprovidedCallError, type MissingReads } from './missingToken';
import {
  MULTI_ONLY_CODE,
  MULTI_ONLY_REASON,
  consumerNameOf,
  multiOnlyParameterMessage,
  classEdges,
} from '../shared/multiOnlyParameter';
import type { Semantics } from '../../compiler';

/** A class a parent registers as a token, and the file of the registration. */
interface ParentClass {
  symbol: SymbolRef;
  sourceFile: SourceFileRef;
}

/** Why a token of a parent cannot be taken: the name of the class, the rest of the message and the fields of the error. */
interface TakeRefusal {
  name: string;
  why: string;
  context: NonNullable<LocatedError['context']>;
}

function infosOf(config: ConfigGraph): InjectionInfo[] {
  return [...config.localInjections.values(), ...[...(config.multiInjections?.values() ?? [])].flat()];
}

/** A config and the partials it lists: what the two spelling rules read. A partial of a partial is not judged. */
function listedSources(config: ConfigGraph, allConfigs: Map<string, ConfigGraph>): ConfigGraph[] {
  return [config, ...listedPartials(config, allConfigs).map(({ partial }) => partial)];
}

/** How the registrations `view` reads write `tokenId`. `undefined` for a token of no registration. */
function spellingsOf({ spellings: { single, multi } }: ContainerTokenView, tokenId: TokenId): ReadonlySet<TokenSpelling> | undefined {
  if (!single.has(tokenId) && !multi.has(tokenId)) return undefined;
  return new Set([...(single.get(tokenId) ?? []), ...(multi.get(tokenId) ?? [])]);
}

/**
 * Validates that all required dependencies are available in the container.
 * - For partialConfig: checks only local injections
 * - For defineBuilder: checks local + parent + extends (recursive)
 */
export class MissingDependencyValidator implements IValidator {
  readonly name = 'MissingDependencyValidator';
  private readonly classImports: ClassImports;
  private readonly tokens: TokenResolverService;
  private readonly factories: FactoryContractReader;

  constructor(
    private readonly syntax: Syntax,
    private dependencyAnalyzer: DependencyAnalyzer,
    private semantics: Semantics,
    private context: AnalysisContext,
    private spellings: Pick<OtherSpellings, 'answers'> & { readonly names?: NameRefusals },
  ) {
    const tokens = TokenResolverService.of(semantics, context.root, undefined, { syntax });
    this.tokens = tokens;
    this.factories = new FactoryContractReader(syntax, semantics, tokens, context);
    this.classImports = new ClassImports(syntax, semantics, createClassReferences(syntax, semantics, context.root), (symbol) => tokens.resolveSymbol(symbol));
  }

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
      const named = this.nameError(usage, sourceFile);
      if (named) {
        errors.push(named);
        continue;
      }
      if (usage.kind === 'override') {
        errors.push(...this.overrideErrors(usage, sourceFile, allConfigs, views));
        continue;
      }
      if (!usage.containerKey) {
        errors.push(this.unknownContainer(usage.at, sourceFile, usage.dynamicList === true));
        continue;
      }
      const config = allConfigs.get(usage.containerKey);
      const view = config && this.viewFor(allConfigs, config, usage.containerKey, views);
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
          node: usage.refused.node ?? usage.refused.causedAt ?? usage.at,
          sourceFile,
          containerId: usage.containerKey,
          context: { reason: usage.refused.reason === UNNAMED_TYPE ? UNNAMED_TYPE : INTERFACE_TOKEN_UNFOLLOWED },
        });
        continue;
      }
      if (!usage.tokenId) continue;
      const single = listCallError(config, usage, this.listReach(allConfigs));
      if (single) {
        errors.push({ ...single, sourceFile });
        continue;
      }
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
        const spellings = usage.kind === 'resolveAll' ? view.spellings.multi : view.spellings.single;
        const refused = usage.written && this.spellingError(usage.tokenId, usage.written, spellings.get(usage.tokenId), { config, allConfigs });
        if (refused) {
          errors.push(refused(usage.at, sourceFile, usage.containerKey));
          continue;
        }
        // The token exists. A closed container still refuses it outside its roots.
        // ADR006 lines 29-31. Factory context is not this path.
        const denied = this.privateRoot(config, usage, usage.tokenId, sourceFile);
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
      // resolveAll of a token registered nowhere returns [] and is not a miss.
      if (usage.kind === 'resolveAll') continue;
      errors.push(unprovidedCallError(this.reads(), { ...usage, tokenId: usage.tokenId, containerKey: usage.containerKey }, {
        config,
        registered: [...view.single, ...view.multi],
        sourceFile,
      }));
    }
    return errors;
  }

  /** #637: the argument of a read or of an override that holds no value at run time, at the call or at its token. */
  private nameError({ containerKey, tokenId, refused, written, at }: ResolutionUsage, sourceFile: SourceFileRef): LocatedError | undefined {
    if (containerKey === undefined || written === undefined) return undefined;
    // A name that holds a token id is declared: the compiler typed it.
    const absent = tokenId === undefined && refused === undefined ? this.spellings.names?.absent(written) : undefined;
    const found = absent ?? this.spellings.names?.typeOnly(written, at, sourceFile);
    return found && { ...found, severity: 'error', node: at, sourceFile, containerId: containerKey };
  }

  /**
   * An override is refused, past its name, for one thing only: a class the built container cannot map to a token it registers by
   * `useInterface<T>()`. What else `resolve` refuses, an override accepts or refuses at run time.
   */
  private overrideErrors(
    { containerKey, tokenId, written, at }: ResolutionUsage,
    sourceFile: SourceFileRef,
    allConfigs: Map<string, ConfigGraph>,
    views: Map<string, ContainerTokenView>,
  ): LocatedError[] {
    const config = containerKey === undefined ? undefined : allConfigs.get(containerKey);
    const view = config && this.viewFor(allConfigs, config, containerKey!, views);
    if (!view || tokenId === undefined || written === undefined) return [];
    if (this.tokens.isUseInterfaceCall(this.tokens.resolveToInitializer(written) ?? written)) return [];
    const refused = this.spellingError(tokenId, written, spellingsOf(view, tokenId), { config, allConfigs });
    return refused ? [refused(at, sourceFile, containerKey)] : [];
  }

  /**
   * The error of a read that writes a token in a spelling the built container of `config` does not answer, or `undefined`.
   * A token held by its interface key answers its class only when the container reads it and can name it. A class of a
   * declared parent that no file can import as a value answers its class only.
   */
  private spellingError(
    tokenId: TokenId,
    expression: ts.Expression,
    registered: ReadonlySet<TokenSpelling> | undefined,
    { config, allConfigs }: { config: ConfigGraph; allConfigs: Map<string, ConfigGraph> },
  ): ((node: ts.Node, sourceFile: SourceFileRef, containerId: string | undefined) => LocatedError) | undefined {
    if (registered?.has('class')) return undefined;
    const value = this.tokens.resolveToInitializer(expression) ?? expression;
    if (this.tokens.isUseInterfaceCall(value)) {
      if (registered !== undefined) return undefined;
      const declaring = this.declaringContainer(tokenId, config, allConfigs);
      const entry = declaring?.legacyParentEntries?.get(tokenId);
      if (!declaring || !entry?.symbol || this.spellings.answers(tokenId, declaring, allConfigs)) return undefined;
      return (node, sourceFile, containerId) => this.unansweredDeclaredError(tokenId, entry.name, node, sourceFile, containerId);
    }
    // An old container is asked with the class itself.
    if (registered === undefined) return undefined;
    const [construct] = this.semantics.signaturesOf(this.semantics.typeAt(expression), 'construct');
    if (construct === undefined || this.spellings.answers(tokenId, config, allConfigs)) return undefined;
    return (node, sourceFile, containerId) => this.unnamedClassError(tokenId, node, sourceFile, containerId);
  }

  /** The container, `config` or a NeoSyringe parent above it, whose declared parent is the first to hold `tokenId`. */
  private declaringContainer(tokenId: TokenId, config: ConfigGraph, allConfigs: Map<string, ConfigGraph>): ConfigGraph | undefined {
    const seen = new Set<ConfigGraph>();
    let current: ConfigGraph | undefined = config;
    while (current && !seen.has(current)) {
      seen.add(current);
      if (current !== config && this.registeredTokens(current, allConfigs).has(tokenId)) return undefined;
      if (current.useContainerKind === 'declared') return current.legacyParentEntries?.has(tokenId) ? current : undefined;
      current = current.useContainerKind === 'config' && current.useContainerKey !== undefined ? allConfigs.get(current.useContainerKey) : undefined;
    }
    return undefined;
  }

  private unansweredDeclaredError(
    tokenId: TokenId,
    name: string,
    node: ts.Node,
    sourceFile: SourceFileRef,
    containerId: string | undefined,
  ): LocatedError {
    return {
      type: 'missing',
      code: 'NEO_MISSING_PROVIDER',
      severity: 'error',
      message: `NEO_MISSING_PROVIDER: '${name}' is a class of the old container that generated code cannot import, and useInterface<${name}>() is written here`,
      node,
      sourceFile,
      containerId,
      context: { tokenText: tokenId, reason: 'other-spelling', className: name },
    };
  }

  private unnamedClassError(
    tokenId: TokenId,
    node: ts.Node,
    sourceFile: SourceFileRef,
    containerId: string | undefined,
  ): LocatedError {
    const name = getSimpleName(tokenId);
    return {
      type: 'missing',
      code: 'NEO_MISSING_PROVIDER',
      severity: 'error',
      message: `NEO_MISSING_PROVIDER: '${name}' is registered by useInterface<${name}>(), and the class ${name} is written here`,
      node,
      sourceFile,
      containerId,
      context: { tokenText: tokenId, reason: 'other-spelling' },
    };
  }

  /**
   * The factories of a builder and of the partials it lists: a class none of its keys answers, written in
   * `dependencies` or read on the factory context. The file of the container says it, not the one of the factory.
   */
  private factorySpellingErrors(config: ConfigGraph, allConfigs: Map<string, ConfigGraph>): LocatedError[] {
    const errors: LocatedError[] = [];
    let view: ContainerTokenView | undefined;
    const unnamed = (tokenId: TokenId, expression: ts.Expression) => {
      view ??= buildContainerTokenView(this.syntax, config, allConfigs, { semantics: this.semantics, root: this.context.root });
      return this.spellingError(tokenId, expression, spellingsOf(view, tokenId), { config, allConfigs });
    };
    for (const source of listedSources(config, allConfigs)) {
      for (const info of infosOf(source)) {
        if (info.definition.type !== 'factory') continue;
        for (const expression of takenExpressionsOf(this.syntax, info.node)) {
          // A dependency of a declared class written by its interface key is refused by `parentTakeErrors`.
          if (this.tokens.isUseInterfaceCall(this.tokens.resolveToInitializer(expression) ?? expression)) continue;
          const { tokenId } = readToken(expression, this.tokens);
          const refused = tokenId === undefined ? undefined : unnamed(tokenId, expression);
          if (refused) errors.push(refused(expression, source.sourceFile, config.containerKey));
        }
        errors.push(...this.contextSpellingErrors(info, source.sourceFile, unnamed));
      }
    }
    return errors;
  }

  /**
   * The reads of the factory context that write such a class. A token the factory does not declare, or writes by the class
   * in `dependencies` too, is reported there. Strict validation only, as every check of the context calls.
   */
  private contextSpellingErrors(
    info: InjectionInfo,
    sourceFile: SourceFileRef,
    unnamed: (tokenId: TokenId, expression: ts.Expression) => unknown,
  ): LocatedError[] {
    const provider = propertyExpressionOf(this.syntax, info.node, 'provider');
    if (this.context.validation !== 'strict' || !provider) return [];
    const errors: LocatedError[] = [];
    for (const { token, node, method } of this.factories.contextReads(provider)) {
      const { tokenId } = readToken(token, this.tokens);
      if (tokenId === undefined) continue;
      const declared = info.definition.factoryDependencies?.some((dep) => dep.tokenId === tokenId && (method === 'resolve' || dep.all));
      if (!declared || !unnamed(tokenId, token)) continue;
      const listedByClass = takenExpressionsOf(this.syntax, info.node)
        .some((entry) => readToken(entry, this.tokens).tokenId === tokenId && !this.tokens.isUseInterfaceCall(this.tokens.resolveToInitializer(entry) ?? entry));
      if (listedByClass) continue;
      errors.push({
        type: 'unsupported',
        code: 'NEO_UNDECLARED_FACTORY_DEP',
        message: `NEO_UNDECLARED_FACTORY_DEP: factory '${info.tokenText}' resolves '${this.syntax.textOf(token)}', which dependencies lists as useInterface<${getSimpleName(tokenId)}>().`,
        node,
        sourceFile,
        context: { reason: 'other-spelling', tokenText: tokenId },
      });
    }
    return errors;
  }

  /**
   * Every registration a builder lists for a class with type parameters, its own, its partials' and its parents', writes the
   * token one way: the built container has one key for it, and a second spelling is read by none of them or by some only.
   */
  private mixedSpellingErrors(config: ConfigGraph, { allConfigs }: ValidationContext): LocatedError[] {
    // The one rule for a token that is already reported: `DuplicateValidator` says these, so they are not said twice.
    const duplicates = refusedDuplicates(this.syntax, config, { allConfigs });
    const reported = new Set<TokenId>(duplicates.map(({ info }) => info.definition.tokenId));
    const sources = listedSources(config, allConfigs);
    // No partial of a partial: the build reads one key for both spellings there.
    const lookup = { semantics: this.semantics, root: this.context.root, listedOnly: true };
    const view = buildContainerTokenView(this.syntax, config, allConfigs, lookup);
    const reads = { syntax: this.syntax, semantics: this.semantics, tokens: this.tokens };
    const errors: LocatedError[] = [];
    for (const source of sources) {
      for (const info of infosOf(source)) {
        const { tokenId } = info.definition;
        const { single, multi } = view.spellings;
        const spellings = new Set([...(single.get(tokenId) ?? []), ...(multi.get(tokenId) ?? [])]);
        if (spellings.size < 2 || reported.has(tokenId)) continue;
        const written = propertyExpressionOf(this.syntax, info.node, 'token');
        if (!written || genericSpellingOf(reads, written) === undefined) continue;
        reported.add(tokenId);
        const name = getSimpleName(tokenId);
        errors.push({
          type: 'duplicate',
          code: 'NEO_DUPLICATE_PROVIDER',
          severity: 'error',
          message: `NEO_DUPLICATE_PROVIDER: '${name}' is registered by the class ${name} and by useInterface<${name}>(): write one token one way`,
          node: info.node,
          sourceFile: source.sourceFile,
          containerId: config.containerKey,
          context: { tokenText: tokenId, reason: 'other-spelling' },
        });
      }
    }
    return errors;
  }

  private listReach(allConfigs: Map<string, ConfigGraph>): ListReadReach {
    const partialsOf = (config: ConfigGraph) => this.extendedPartials(config, allConfigs).map(({ partial }) => partial);
    return { syntax: this.syntax, allConfigs, partialsOf };
  }

  private viewFor(
    allConfigs: Map<string, ConfigGraph>,
    config: ConfigGraph,
    key: string,
    cache: Map<string, ContainerTokenView>,
  ): ContainerTokenView {
    const cached = cache.get(key);
    if (cached) return cached;
    const view = buildContainerTokenView(this.syntax, config, allConfigs, { semantics: this.semantics, root: this.context.root });
    cache.set(key, view);
    return view;
  }

  /** resolve of a retained private token. ADR006 lines 29-31. */
  private privateRoot(
    config: ConfigGraph,
    usage: ResolutionUsage,
    tokenId: TokenId,
    sourceFile: SourceFileRef,
  ): LocatedError | undefined {
    const { kind, at: node, containerKey: containerId } = usage;
    if (config.optimizationMode !== 'closed') return undefined;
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
    errors.push(...this.parentTakeErrors(config, context.allConfigs, declared, availableTokens));

    const checkInfo = (info: import('../types').InjectionInfo) => {
      for (const diagnostic of this.dependencyAnalyzer.constructorDiagnostics(info.definition, availableTokens)) {
        errors.push({
          type: 'unsupported',
          code: diagnostic.code,
          message: diagnostic.message,
          node: diagnostic.node ?? info.node,
          sourceFile: config.sourceFile,
          causedAt: diagnostic.causedAt,
          ...(diagnostic.reason === undefined
            ? {}
            : { context: { reason: diagnostic.reason, paramName: diagnostic.paramName, className: diagnostic.className } }),
        });
      }
      const requiredDeps = this.dependencyAnalyzer.getRequiredDependencies(
        info.definition,
        availableTokens  // pass so property tokens are matched correctly
      );
      if (info.definition.type === 'alias') {
        const multi = info.definition.dependencyEdges?.some((edge) => edge.multi) === true;
        if (multi) {
          errors.push(this.aliasOfMultiError(info, requiredDeps[0] ?? '', config.sourceFile));
          return;
        }
      }
      errors.push(...this.missingErrors(info, config, availableTokens));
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
        for (const info of [...partial.localInjections.values(), ...[...(partial.multiInjections?.values() ?? [])].flat()]) {
          errors.push(...this.multiOnlyErrors(info, multiOnly, partial.sourceFile, declared, ownMultiOnly));
        }
      }
    }

    // Phase 2: verify builder satisfies all partial expects
    if (config.type === 'builder') {
      errors.push(...this.factorySpellingErrors(config, context.allConfigs));
      errors.push(...listDependencyErrors(config, this.listReach(context.allConfigs)));
      errors.push(...this.mixedSpellingErrors(config, context));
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

  /** The class registrations of the NeoSyringe parents above a builder, the nearest parent first. */
  private parentClasses(config: ConfigGraph, allConfigs: Map<string, ConfigGraph>, seen: Set<string>): Map<TokenId, ParentClass> {
    const key = config.useContainerKind === 'config' ? config.useContainerKey : undefined;
    const parent = key === undefined ? undefined : allConfigs.get(key);
    if (key === undefined || !parent || seen.has(key)) return new Map();
    seen.add(key);
    const classes = parent.optimizationMode === 'closed' ? new Map<TokenId, ParentClass>() : this.parentClasses(parent, allConfigs, seen);
    for (const source of [parent, ...this.extendedPartials(parent, allConfigs).map(({ partial }) => partial)]) {
      for (const { definition } of infosOf(source)) {
        const symbol = this.dependencyAnalyzer.classTokenOf(definition);
        if (symbol) classes.set(definition.tokenId, { symbol, sourceFile: source.sourceFile });
      }
    }
    return classes;
  }

  /** Why the generated code of `file` cannot ask the parent for this class, or `undefined` when it can. */
  private parentClassRefusal(tokenId: TokenId, parentClass: ParentClass, file: string): TakeRefusal | undefined {
    if (this.classImports.reachableFrom(parentClass.symbol, parentClass.sourceFile, file)) return undefined;
    const name = this.semantics.nameOf(parentClass.symbol);
    return {
      name,
      why: 'a class of the parent container that generated code cannot import: its module does not export it as a value. '
        + `Export '${name}' from its module, or register it in the parent under useInterface<T>().`,
      context: { tokenText: tokenId },
    };
  }

  /** Why the generated code of `file` cannot ask the old container for this entry, or `undefined` when it can. */
  private declaredRefusal(tokenId: TokenId, entry: DeclaredEntry, file: string): TakeRefusal | undefined {
    const why = declaredRefusalOf(entry, file);
    if (why === undefined) return undefined;
    return {
      name: entry.name,
      why: `${why} Take '${entry.name}' out of declareContainerTokens and register it with a factory (useFactory: true) that reads the old container.`,
      context: { tokenText: tokenId, reason: 'declared-entry' },
    };
  }

  /**
   * One error per take of a class or a declared entry the parent cannot be asked for: a constructor parameter, a factory
   * dependency or an alias target, of the builder or of a partial it extends. A token only resolved is not taken.
   */
  private parentTakeErrors(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>,
    declared: ReadonlyMap<TokenId, DeclaredEntry>,
    available: Set<TokenId>,
  ): LocatedError[] {
    const parents = this.parentClasses(config, allConfigs, new Set());
    if (declared.size === 0 && parents.size === 0) return [];
    const errors: LocatedError[] = [];
    // The generated code of the partials goes in the file of the builder too.
    const file = this.syntax.fileNameOf(config.sourceFile);
    // A parameter of a token the builder only registers as multi is refused by `multiOnlyErrors`.
    const own = this.registeredTokens(config, allConfigs);
    for (const input of config.scopeInputs ?? []) own.add(input.tokenId);
    const sources = [config, ...this.extendedPartials(config, allConfigs).map(({ partial }) => partial)];
    for (const source of sources) {
      for (const info of infosOf(source)) {
        for (const take of this.takesOf(info.definition, available)) {
          if (own.has(take.tokenId)) continue;
          const parentClass = parents.get(take.tokenId);
          const entry = declared.get(take.tokenId);
          const refused = parentClass
            ? this.parentClassRefusal(take.tokenId, parentClass, file)
            : entry && this.declaredRefusal(take.tokenId, entry, file);
          if (!refused) continue;
          errors.push({
            type: 'unsupported',
            code: 'NEO_TOKEN_UNSUPPORTED',
            message: `NEO_TOKEN_UNSUPPORTED: ${take.by} '${refused.name}', ${refused.why}`,
            node: findTokenAssignment(this.syntax, info.node) ?? info.node,
            sourceFile: source.sourceFile,
            context: refused.context,
          });
        }
      }
    }
    return errors;
  }

  /** The tokens a registration takes, each with the words that name who takes it. */
  private takesOf(definition: ServiceDefinition, available: Set<TokenId>): { tokenId: TokenId; by: string }[] {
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
    return this.dependencyAnalyzer
      .edgesFor(definition, available)
      .map((edge) => ({ tokenId: edge.tokenId, by: `constructor parameter '${edge.paramName}' of '${consumer}' takes` }));
  }

  /**
   * One error per parameter of the registration whose token is multi-only. At the `token` property. An optional one is
   * accepted, unless its token is declared: the generated read of a multi token throws then. `reported`: the tokens
   * whose required parameters the partial reports itself; it does not see the declaration.
   */
  private multiOnlyErrors(
    info: import('../types').InjectionInfo,
    multiOnly: Set<TokenId>,
    sourceFile: SourceFileRef,
    declared: ReadonlyMap<TokenId, DeclaredEntry>,
    reported: ReadonlySet<TokenId> = new Set(),
  ): LocatedError[] {
    const errors: LocatedError[] = [];
    for (const edge of classEdges(info.definition)) {
      if (!multiOnly.has(edge.tokenId)) continue;
      if (edge.optional ? !declared.has(edge.tokenId) : reported.has(edge.tokenId)) continue;
      const consumer = consumerNameOf(info.definition, this.dependencyAnalyzer.implementationNameOf(info.definition, info.tokenText));
      const typeName = getSimpleName(edge.tokenId) === 'default' && edge.paramName !== undefined
        ? this.dependencyAnalyzer.parameterFacts(info.definition, edge.paramName).typeName
        : undefined;
      const token = this.dependencyNameOf(edge.tokenId, typeName);
      errors.push({
        type: 'unsupported',
        code: MULTI_ONLY_CODE,
        message: multiOnlyParameterMessage(consumer, edge.paramName, getSimpleName(edge.tokenId) === 'default' ? token : edge.tokenId) + (declared.has(edge.tokenId)
          // A single provider of a declared token is a duplicate of the old container's.
          ? ` The old container is not read for it: take '${token}' out of declareContainerTokens before you register a single provider.`
          : ''),
        node: findTokenAssignment(this.syntax, info.node) ?? info.node,
        sourceFile,
        context: {
          tokenText: edge.tokenId,
          chain: [consumer, token],
          reason: MULTI_ONLY_REASON,
        },
      });
    }
    return errors;
  }

  /** One error per required dependency of the registration that nothing provides. */
  private missingErrors(info: import('../types').InjectionInfo, config: ConfigGraph, available: Set<TokenId>): LocatedError[] {
    const { definition } = info;
    const requiredDeps = this.dependencyAnalyzer.getRequiredDependencies(definition, available);
    const optionalDeps = this.dependencyAnalyzer.getOptionalDependencyIds(definition, available);
    // The edges of a class are its required dependencies, in the same order: each one names its parameter.
    const edges = definition.type === 'factory' || definition.type === 'alias'
      ? []
      : this.dependencyAnalyzer.edgesFor(definition, available);
    const errors: LocatedError[] = [];
    for (const [index, depTokenId] of requiredDeps.entries()) {
      if (available.has(depTokenId) || optionalDeps.has(depTokenId)) continue;
      const paramName = edges[index]?.paramName;
      const facts = paramName === undefined ? undefined : this.dependencyAnalyzer.parameterFacts(definition, paramName);
      const consumer = this.dependencyAnalyzer.tokenNameOf(definition, info.tokenText);
      const name = this.dependencyNameOf(depTokenId, facts ? facts.typeName : this.takenName(info, depTokenId));
      // The class is registered, and the parameter asks for it with type arguments: to say it is not registered misleads.
      const classType = facts ? facts.classType : this.dependencyAnalyzer.takenClassOf(info.node, depTokenId);
      const otherArguments = classType !== undefined && available.has(classType.token);
      // A class keeps its name: its type arguments are no part of its token.
      const tokenLabel = facts ? facts.typeLabel : classType ? undefined : this.dependencyAnalyzer.takenLabelOf(definition, depTokenId);
      const dependency = otherArguments ? classType.text : tokenLabel ?? name;
      const writtenBy = getSimpleName(definition.tokenId) === 'default' ? consumer : info.tokenText;
      errors.push({
        type: 'missing',
        code: 'NEO_MISSING_PROVIDER',
        message: `Missing injection: '${dependency}' required by '${writtenBy}' is not registered in this ${config.type === 'builder' ? 'builder nor its parents/extends' : 'partial config'}`
          + (otherArguments
            ? `. '${name}' is registered, and a class token stands for the class with no type argument: '${dependency}' is another token`
            : namesake(this.reads(), depTokenId, available)),
        node: findTokenAssignment(this.syntax, info.node) ?? info.node,
        sourceFile: config.sourceFile,
        context: {
          tokenText: depTokenId,
          chain: [consumer, dependency],
          ...(tokenLabel === undefined ? {} : { tokenLabel }),
          ...(otherArguments ? { reason: 'type-arguments' as const } : {}),
          ...(facts?.kind === undefined ? {} : { reason: facts.kind, paramName, className: facts.className }),
        },
      });
    }
    return errors;
  }

  private aliasOfMultiError(info: import('../types').InjectionInfo, target: TokenId, sourceFile: SourceFileRef): LocatedError {
    const name = this.dependencyNameOf(target, this.takenName(info, target));
    // The id of a default export says `default`: the chain carries its name to the fix.
    const chain = name === getSimpleName(target) ? undefined : [this.dependencyAnalyzer.tokenNameOf(info.definition, info.tokenText), name];
    return {
      type: 'unsupported',
      code: 'NEO_MULTI_REQUIRES_RESOLVE_ALL',
      message: `NEO_MULTI_REQUIRES_RESOLVE_ALL: alias '${info.tokenText}' targets the multi token '${name}'; an alias answers one object, use resolveAll on the target.`,
      node: findTokenAssignment(this.syntax, info.node) ?? info.node,
      sourceFile,
      context: { tokenText: target, ...(chain ? { chain } : {}) },
    };
  }

  /** What a factory or an alias writes of a default export: only such a token id needs the expression read again. */
  private takenName(info: import('../types').InjectionInfo, tokenId: TokenId): string | undefined {
    return getSimpleName(tokenId) === 'default'
      ? this.dependencyAnalyzer.takenNameOf(info.node, info.definition, tokenId)
      : undefined;
  }

  private reads(): MissingReads {
    return { syntax: this.syntax, tokens: this.tokens, dependencies: this.dependencyAnalyzer };
  }

  /** `typeName`: what the parameter says of a default export, whose token id only says `default`. */
  private dependencyNameOf(tokenId: TokenId, typeName: string | undefined): string {
    const name = getSimpleName(tokenId);
    return name === 'default' ? typeName ?? name : name;
  }

  /**
   * The tokens a required constructor parameter would leave `undefined`: multi registrations of this container or of a
   * partial it extends, and no single provider anywhere in its reach. A container reads its partials at every depth; a
   * partial, the ones it lists. A token in a rejected mixed registration is not
   * multi-only: the mixed error stays alone. A multi token of a parent container is not listed here.
   */
  private multiOnlyTokens(config: ConfigGraph, context: ValidationContext): Set<TokenId> {
    const partials = config.type === 'builder'
      ? this.extendedPartials(config, context.allConfigs)
      : listedPartials(config, context.allConfigs);
    const sources = [config, ...partials.map(({ partial }) => partial)];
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

  /** The partials a builder reads, at every depth. */
  private extendedPartials(config: ConfigGraph, allConfigs: Map<string, ConfigGraph>): ExtendedPartial[] {
    return everyPartial(config, (from) => listedPartials(from, allConfigs));
  }
}

/** Why generated code of `file` cannot hand the old container this entry, or `undefined` when it can. */
function declaredRefusalOf(entry: DeclaredEntry, file: string): string | undefined {
  if (entry.refusal === 'not-a-class') return 'an interface or a type, not a class: the old container gets no key for it.';
  if (entry.refusal === 'generic') return 'an instance of a generic class: the old container has one class for every instance.';
  if (entry.importedBy || entry.localFile === file) return undefined;
  return 'a class that generated code cannot import: no module exports it as a value (an export from its module keeps the entry).';
}
