import type { ConfigGraph, TokenId, InheritedToken } from '../types';
import { CycleError } from '../errors/CycleError';

/**
 * Interface for resolving inherited tokens.
 */
export interface ITokenResolver {
  /**
   * Resolve all inherited tokens for a builder config, those of the partials at every depth. `listedOnly`: of the partials
   * each `extends` lists only, what the duplicates of a builder are judged on.
   */
  resolveInheritedTokens(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>,
    reach?: PartialReach
  ): Map<TokenId, InheritedToken>;

  /**
   * The multi tokens a builder reaches through `{ all }`: the ones of its extended partials, of its
   * parents and of their partials. A closed parent only offers the multi roots it exports.
   */
  resolveInheritedMultiTokens(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>
  ): Set<TokenId>;

  /**
   * The multi tokens the parent container (`useContainer`) provides: its own, its partials' and its parents', a closed
   * parent giving only the multi roots it exports. Empty without a parent.
   */
  resolveParentMultiTokens(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>
  ): Set<TokenId>;
}

/** How far the partials of `extends` are read. */
export interface PartialReach {
  listedOnly?: boolean;
}

/** Where configs are found: by identity, and by variable name. */
interface ConfigLookup extends PartialReach {
  allConfigs: Map<string, ConfigGraph>;
  nameIndex: Map<string, ConfigGraph>;
}

/** How the tokens of a config are inherited: through which link, down which chain, which of them, under which name. */
interface TokenOrigin {
  type: 'parent' | 'extends';
  chain: string[];
  only?: ReadonlySet<TokenId>;
  sourceName?: string;
}

/**
 * Resolves inherited tokens from useContainer and extends.
 *
 * Priority order:
 * 1. useContainer (parent) - highest priority, recursive
 * 2. extends (partials) - in array order
 */
export class TokenResolver implements ITokenResolver {
  resolveInheritedTokens(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>,
    reach: PartialReach = {}
  ): Map<TokenId, InheritedToken> {
    // Build name index once for O(1) lookups in findConfigByName
    const lookup: ConfigLookup = { ...this.lookupOf(allConfigs), ...reach };

    const inherited = new Map<TokenId, InheritedToken>();
    const visited = new Set<string>();

    this.resolveRecursive(config, lookup, inherited, visited, []);

    return inherited;
  }

  resolveInheritedMultiTokens(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>
  ): Set<TokenId> {
    const found = new Set<TokenId>();
    this.collectMulti(config, this.lookupOf(allConfigs), found, new Set(), false);
    return found;
  }

  resolveParentMultiTokens(
    config: ConfigGraph,
    allConfigs: Map<string, ConfigGraph>
  ): Set<TokenId> {
    const found = new Set<TokenId>();
    if (!config.useContainerRef) return found;
    const lookup = this.lookupOf(allConfigs);
    const parent = this.parentOf(config, lookup);
    if (parent) this.collectMulti(parent, lookup, found, new Set([config.containerKey ?? config.name]), true);
    return found;
  }

  /**
   * Every token the parent container provides, single and multi: the ones its partials register at any depth, its parents',
   * and the declared tokens of an old container. A closed parent gives its exported roots only.
   */
  resolveParentTokens(config: ConfigGraph, allConfigs: Map<string, ConfigGraph>): Set<TokenId> {
    const found = new Set<TokenId>(config.legacyParentTokens);
    const lookup = this.lookupOf(allConfigs);
    const parent = config.useContainerRef ? this.parentOf(config, lookup) : undefined;
    if (parent) this.collectProvided(parent, lookup, found, new Set([config.containerKey ?? config.name]));
    return found;
  }

  private collectProvided(config: ConfigGraph, lookup: ConfigLookup, found: Set<TokenId>, visited: Set<string>): void {
    const identity = config.containerKey ?? config.name;
    if (visited.has(identity)) return;
    visited.add(identity);

    const closed = config.optimizationMode === 'closed';
    const exported = new Set<TokenId>([...(config.publicRoots ?? []), ...(config.publicMultiRoots ?? [])]);
    for (const source of this.foldedInto(config, lookup, new Set())) {
      for (const tokenId of [...source.localInjections.keys(), ...(source.multiInjections?.keys() ?? [])]) {
        if (!closed || exported.has(tokenId)) found.add(tokenId);
      }
    }
    if (closed) return;
    for (const tokenId of config.legacyParentTokens ?? []) found.add(tokenId);
    const parent = config.useContainerRef ? this.parentOf(config, lookup) : undefined;
    if (parent) this.collectProvided(parent, lookup, found, visited);
  }

  /** A config and every partial folded into it, nested ones included. */
  private foldedInto(config: ConfigGraph, lookup: ConfigLookup, seen: Set<ConfigGraph>): Set<ConfigGraph> {
    if (seen.has(config)) return seen;
    seen.add(config);
    for (const partial of this.partialsOf(config, lookup)) this.foldedInto(partial, lookup, seen);
    return seen;
  }

  /**
   * A closed parent copies its exported roots and nothing else, so its own parent is not followed
   * (ParentContainerResolver.copyClosedParent). An open parent gives every multi token it holds.
   */
  private collectMulti(
    config: ConfigGraph,
    lookup: ConfigLookup,
    found: Set<TokenId>,
    visited: Set<string>,
    asParent: boolean
  ): void {
    const identity = config.containerKey ?? config.name;
    if (visited.has(identity)) return;
    visited.add(identity);

    const closed = asParent && config.optimizationMode === 'closed';
    const exported = new Set<TokenId>([...(config.publicRoots ?? []), ...(config.publicMultiRoots ?? [])]);
    const take = (source: ConfigGraph): void => {
      for (const tokenId of source.multiInjections?.keys() ?? []) {
        if (!closed || exported.has(tokenId)) found.add(tokenId);
      }
    };
    take(config);
    for (const partial of this.inheritedPartials(config, lookup)) take(partial);
    if (closed || !config.useContainerRef) return;
    const parent = this.parentOf(config, lookup);
    if (parent) this.collectMulti(parent, lookup, found, visited, true);
  }

  private resolveRecursive(
    config: ConfigGraph,
    lookup: ConfigLookup,
    inherited: Map<TokenId, InheritedToken>,
    visited: Set<string>,
    chain: string[]
  ): void {
    // Cycle detection, by configuration identity. A config without a key keeps its name.
    const identity = config.containerKey ?? config.name;
    if (visited.has(identity)) {
      throw new CycleError([...chain, config.name]);
    }
    visited.add(identity);

    // 1. useContainer (highest priority) - resolve recursively first
    if (config.useContainerRef) {
      const parent = this.parentOf(config, lookup);
      if (parent && parent.optimizationMode === 'closed') {
        // A closed parent copies its exported roots and nothing else: its own parent is not followed
        // (ParentContainerResolver.copyClosedParent).
        this.addClosedParentTokens(parent, lookup, inherited, chain);
      } else if (parent) {
        // Resolve parent's inheritance chain first
        this.resolveRecursive(
          parent,
          lookup,
          inherited,
          new Set(visited), // Clone to allow different branches
          [...chain, config.name]
        );

        // Then add parent's local tokens
        this.addTokensFromConfig(parent, inherited, { type: 'parent', chain });
      }
    }

    // 2. extends (in array order)
    for (const partial of this.inheritedPartials(config, lookup)) {
      // A partial has no useContainer: its own tokens are all it adds.
      this.addTokensFromConfig(partial, inherited, { type: 'extends', chain });
    }
  }

  /** The partials whose tokens a config inherits: at every depth, unless the reach says the listed ones. */
  private inheritedPartials(config: ConfigGraph, lookup: ConfigLookup): ConfigGraph[] {
    if (lookup.listedOnly) return this.partialsOf(config, lookup);
    // The first one `foldedInto` gives is the config.
    return [...this.foldedInto(config, lookup, new Set())].slice(1);
  }

  /**
   * The parent named by `useContainer`. The collector resolved it to a configuration identity,
   * through aliases and re-exports; only a config that carries no link falls back to its name.
   */
  private parentOf(config: ConfigGraph, lookup: ConfigLookup): ConfigGraph | undefined {
    if (config.useContainerKind === 'config' && config.useContainerKey !== undefined) {
      return lookup.allConfigs.get(config.useContainerKey);
    }
    if (config.useContainerKind === 'declared') return undefined;
    return config.useContainerRef ? this.findConfigByName(lookup.nameIndex, config.useContainerRef) : undefined;
  }

  /** The partials in `extends`, in array order, by identity. Names are only used when no element has a link. */
  private partialsOf(config: ConfigGraph, lookup: ConfigLookup): ConfigGraph[] {
    const partials: ConfigGraph[] = [];
    if (config.extendsLinks) {
      for (const link of config.extendsLinks) {
        const partial = lookup.allConfigs.get(link.key);
        if (partial) partials.push(partial);
      }
      return partials;
    }
    for (const partialName of config.extendsRefs) {
      const partial = this.findConfigByName(lookup.nameIndex, partialName);
      if (partial) partials.push(partial);
    }
    return partials;
  }

  /**
   * Find a config by its variable name using the pre-built name index.
   * This is O(1) instead of O(n) iteration.
   */
  private findConfigByName(
    nameIndex: Map<string, ConfigGraph>,
    variableName: string
  ): ConfigGraph | undefined {
    return nameIndex.get(variableName);
  }

  private lookupOf(allConfigs: Map<string, ConfigGraph>): ConfigLookup {
    return { allConfigs, nameIndex: this.buildNameIndex(allConfigs) };
  }

  /**
   * Build a name index that maps variable names to configs for O(1) lookups.
   */
  private buildNameIndex(allConfigs: Map<string, ConfigGraph>): Map<string, ConfigGraph> {
    const index = new Map<string, ConfigGraph>();
    for (const config of allConfigs.values()) {
      // First occurrence wins — matches the original linear-search behavior.
      // Omitting this guard would silently change to last-wins semantics.
      // Variable names should be unique, but if two files define a config
      // with the same name, the first one in iteration order takes precedence.
      if (!index.has(config.name)) {
        index.set(config.name, config);
      }
    }
    return index;
  }

  /** The exported roots of a closed parent, from its own injections and from its partials. */
  private addClosedParentTokens(
    parent: ConfigGraph,
    lookup: ConfigLookup,
    inherited: Map<TokenId, InheritedToken>,
    chain: string[]
  ): void {
    const exported = new Set<TokenId>([...(parent.publicRoots ?? []), ...(parent.publicMultiRoots ?? [])]);
    this.addTokensFromConfig(parent, inherited, { type: 'parent', chain, only: exported });
    for (const partial of this.inheritedPartials(parent, lookup)) {
      this.addTokensFromConfig(partial, inherited, { type: 'parent', chain, only: exported, sourceName: parent.name });
    }
  }

  private addTokensFromConfig(config: ConfigGraph, inherited: Map<TokenId, InheritedToken>, from: TokenOrigin): void {
    const { type, chain, only, sourceName = config.name } = from;
    for (const [tokenId, info] of config.localInjections) {
      if (only && !only.has(tokenId)) continue;
      // First occurrence wins (priority already established by order)
      if (!inherited.has(tokenId)) {
        inherited.set(tokenId, {
          tokenId,
          tokenText: info.tokenText,
          source: {
            name: sourceName,
            type,
            chain: chain.length > 0 ? [...chain] : undefined,
          },
        });
      }
    }
  }
}
