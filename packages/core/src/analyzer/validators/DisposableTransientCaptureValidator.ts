import type { ts } from '../shared/plainFacts';
import type { NodeRef, Syntax, SourceFileRef } from '../../compiler';
import type { LocatedError, ConfigGraph, AnyGraph, DependencyNode, ServiceDefinition, TokenId } from '../types';
import type { IValidator, ValidationContext } from './Validator';
import type { CompilerTable } from '../compilerTable';
import type { EndRegistrations } from './partialDuplicates';
import { listedPartials } from '../shared/extendedPartials';
import { getSimpleName } from '../utils/TokenUtils';

const MESSAGE =
  "A transient is owned by the caller and is never closed by the container. Register it as a singleton, or construct it inside the singleton and close it from that service's own dispose.";

interface Edge {
  tokenId: TokenId;
}

/** What the walk from one captor carries: the captor, the views by token, the errors found and the captures already reported. */
interface CaptureWalk {
  captor: View;
  registry: Map<TokenId, View[]>;
  /** The tokens the registry lacks, with what the container is given for each. */
  nested: ReadonlyMap<TokenId, View[]>;
  /** What a service of the container, or of a parent, is given: it replaces the two above. A captor of a nested partial starts with it. */
  given?: ReadonlyMap<TokenId, View[]>;
  errors: LocatedError[];
  reported: Set<string>;
}

/** The errors of one config and the captures already reported: the walks of every captor share them. */
type Found = Pick<CaptureWalk, 'errors' | 'reported'>;

interface View {
  tokenId: TokenId;
  name: string;
  lifecycle: 'singleton' | 'transient';
  /** An alias owns nothing and has no lifecycle: it is transparent, the walk goes through it to its target. */
  isAlias: boolean;
  isScoped: boolean;
  isDisposable: boolean;
  isAsyncDisposable: boolean;
  ownership?: 'owned' | 'borrowed';
  edges: Edge[];
  node: ts.Node;
  sourceFile: SourceFileRef;
  fromParent: boolean;
  /** For a registration of a parent: what that parent is given, what its transient is built on. */
  within?: () => ReadonlyMap<TokenId, View[]>;
}

interface CaptureSite {
  containerId?: string;
  label: string;
}

const sites = new WeakMap<AnyGraph, Map<NodeRef, CaptureSite>>();

/** Records the container key and label while this graph still owns them. */
export function rememberCaptureSites(graph: AnyGraph, table: CompilerTable): void {
  const map = sites.get(graph) ?? new Map<NodeRef, CaptureSite>();
  sites.set(graph, map);
  const site: CaptureSite = {
    containerId: graph.containerKey,
    label: graph.containerName ?? graph.containerId,
  };
  const take = (node: DependencyNode) => {
    const registration = table.registrationNode(node.service);
    if (registration && !map.has(registration)) map.set(registration, site);
  };
  for (const node of graph.nodes.values()) take(node);
  if (graph.multiNodes) {
    for (const list of graph.multiNodes.values()) {
      for (const node of list) take(node);
    }
  }
}

function captureSite(graph: AnyGraph, node: ts.Node): CaptureSite {
  return sites.get(graph)?.get(node) ?? {
    containerId: graph.containerKey,
    label: graph.containerName ?? graph.containerId,
  };
}

/** Constructor edges plus factory `dependencies`, simple or `{ all }`. */
export function captureEdgesOf(service: ServiceDefinition): Edge[] {
  const edges: Edge[] = [];
  for (const edge of service.dependencyEdges ?? []) {
    edges.push({ tokenId: edge.tokenId });
  }
  for (const dep of service.factoryDependencies ?? []) {
    edges.push({ tokenId: dep.tokenId });
  }
  return edges;
}

function isCaptor(view: View): boolean {
  if (view.fromParent || view.isAlias) return false;
  return view.lifecycle === 'singleton';
}

function isCapturedTransient(view: View): boolean {
  if (view.lifecycle === 'singleton') return false;
  return view.isDisposable || view.isAsyncDisposable;
}

/**
 * Refuses a disposable transient that a singleton captures.
 * A non-disposable transient stays allowed. The walk stops at a singleton.
 */
export class DisposableTransientCaptureValidator implements IValidator {
  readonly name = 'DisposableTransientCaptureValidator';

  private parentTokens: Set<TokenId> | undefined;
  private loadAncestors: (() => readonly DependencyNode[]) | undefined;
  private ancestorsLoaded = false;
  private siteGraph: AnyGraph | undefined;
  private container: CaptureSite = { label: 'container' };
  /** What each config of one validation ends up with: the replay is made once per config. */
  private ended = new Map<ConfigGraph, ReturnType<EndRegistrations>>();

  constructor(
    private readonly syntax: Syntax,
    private readonly validation: 'strict' | 'compatible',
    private readonly table: CompilerTable,
    private readonly endsUpWith: EndRegistrations = () => [],
  ) {}

  validate(config: ConfigGraph, context: ValidationContext): LocatedError[] {
    this.parentTokens = undefined;
    this.loadAncestors = undefined;
    this.ancestorsLoaded = false;
    this.siteGraph = undefined;
    this.ended = new Map();
    this.container = {
      containerId: config.containerKey,
      label: config.containerName ?? config.name,
    };
    const registry = new Map<TokenId, View[]>();
    const captors: View[] = [];
    // A partial is judged by itself. A container is judged on what it ends up with: `replaced` keeps the tokens of the others.
    const ends = config.type === 'builder' ? this.endsOf(config, context.allConfigs) : [];
    const standing = config.type === 'builder' ? this.registrationsOf(ends) : undefined;
    const replaced = new Set<TokenId>();
    const read = this.readBy(config, context.allConfigs);
    for (const level of [config, ...this.extended(config, context.allConfigs)]) {
      const views = this.viewsOf(level, false);
      const kept = standing && read.has(level) ? this.standingViews(views, standing, replaced) : views;
      this.addViews(kept, registry, captors, false);
    }
    const known = new Map<ConfigGraph, Map<TokenId, View[]>>();
    // What the container registers by itself, a nested partial included, is not taken from a parent.
    const own = new Set(ends.map(({ info }) => info.definition.tokenId));
    this.addParents(config, context.allConfigs, { registry, own, replaced, known });
    const found: Found = { errors: [], reported: new Set() };
    if (config.type !== 'builder') return this.collect(captors, { registry, nested: new Map() }, found);
    const given = this.givenTo(config, context.allConfigs, known);
    const nested = this.nestedOnly(config, context.allConfigs, { registry, given, own, replaced });
    this.collect(captors, { registry, nested }, found);
    // A singleton of a nested partial is judged on what the container ends up with: one `scoped: true` replaces is not there.
    return this.collect(this.nestedCaptors(config, context.allConfigs, ends, replaced), { registry, nested: new Map(), given }, found);
  }

  /**
   * Adds what each parent ends up with, from it and the partials it lists. A token a parent replaced is not taken from a
   * level above that parent: what the container is given answers for it.
   */
  private addParents(
    config: ConfigGraph,
    all: Map<string, ConfigGraph>,
    { registry, own, replaced, known }: {
      registry: Map<TokenId, View[]>;
      own: ReadonlySet<TokenId>;
      replaced: Set<TokenId>;
      known: Map<ConfigGraph, Map<TokenId, View[]>>;
    },
  ): void {
    for (const parent of this.parentsOf(config, all)) {
      const within = () => this.givenTo(parent, all, known);
      const standing = this.registrationsOf(this.endsOf(parent, all));
      const read = this.readBy(parent, all);
      const lost = new Set<TokenId>();
      for (const level of [parent, ...this.extended(parent, all)]) {
        const views = this.viewsOf(level, true).filter(({ tokenId }) => !own.has(tokenId) && !replaced.has(tokenId));
        const kept = read.has(level) ? this.standingViews(views, standing, lost) : views;
        this.addViews(kept.map((view) => ({ ...view, within })), registry, [], true);
      }
      for (const tokenId of lost) replaced.add(tokenId);
    }
  }

  /**
   * A config and the partials it lists, by identity. `extended` looks a partial up by name and may find another of that
   * name: what that one registers is not read from the end of the config, it is judged as before.
   */
  private readBy(config: ConfigGraph, all: Map<string, ConfigGraph>): Set<ConfigGraph> {
    return new Set([config, ...listedPartials(config, all).map(({ partial }) => partial)]);
  }

  private endsOf(config: ConfigGraph, all: Map<string, ConfigGraph>): ReturnType<EndRegistrations> {
    let ends = this.ended.get(config);
    if (!ends) this.ended.set(config, (ends = this.endsUpWith(config, all)));
    return ends;
  }

  private registrationsOf(ends: ReturnType<EndRegistrations>): Set<ts.Node | undefined> {
    return new Set(ends.map(({ info }) => this.table.registrationNode(info.definition)));
  }

  /** The views still registered. A replaced one is neither a captor nor a target: `replaced` keeps its token. */
  private standingViews(views: readonly View[], standing: ReadonlySet<ts.Node | undefined>, replaced: Set<TokenId>): View[] {
    return views.filter((view) => {
      if (standing.has(view.node)) return true;
      replaced.add(view.tokenId);
      return false;
    });
  }

  /**
   * What a service of a config is given for each token: what the config ends up with, else what a parent exports. A closed
   * parent gives its roots only, of what comes from the levels above it too. `known` keeps one answer per config, so a walk
   * meets the same views again.
   */
  private givenTo(
    config: ConfigGraph,
    all: Map<string, ConfigGraph>,
    known = new Map<ConfigGraph, Map<TokenId, View[]>>(),
  ): Map<TokenId, View[]> {
    const found = known.get(config);
    if (found) return found;
    const given = new Map<TokenId, View[]>();
    known.set(config, given);
    const exported: Array<ReadonlySet<TokenId>> = [];
    for (const level of [config, ...this.parentsOf(config, all)]) {
      const parent = level !== config;
      if (parent && level.optimizationMode === 'closed') {
        exported.push(new Set([...(level.publicRoots ?? []), ...(level.publicMultiRoots ?? [])]));
      }
      const within = parent ? () => this.givenTo(level, all, known) : undefined;
      const views = this.endsOf(level, all)
        .map(({ info }): View => ({ ...this.viewFromService(info.definition, parent), within }))
        .filter(({ tokenId }) => exported.every((roots) => roots.has(tokenId)));
      const own = new Map<TokenId, View[]>();
      this.addViews(views, own, [], false);
      for (const [tokenId, list] of own) {
        if (!given.has(tokenId)) given.set(tokenId, list);
      }
    }
    return given;
  }

  /**
   * The registrations the container ends up with that the registry does not hold: those of a partial of one of its partials,
   * and those that replace a registration from a listed partial the name lookup of `extended` misses.
   */
  private nestedCaptors(
    config: ConfigGraph,
    all: Map<string, ConfigGraph>,
    ends: ReturnType<EndRegistrations>,
    replaced: ReadonlySet<TokenId>,
  ): View[] {
    // By identity, as in `nestedOnly`: a listed partial an import renames that replaces nothing stays judged as before.
    const listed = this.readBy(config, all);
    const byName = new Set([config, ...this.extended(config, all)]);
    return ends
      .filter(({ config: from, info }) => !listed.has(from) || (!byName.has(from) && replaced.has(info.definition.tokenId)))
      .map(({ info }) => this.viewFromService(info.definition, false));
  }

  /**
   * The tokens the registry lacks, with what the container is given for each: those nothing provides but a nested partial,
   * those the container registers in place of what a parent gives, and those whose registration was replaced.
   */
  private nestedOnly(
    config: ConfigGraph,
    all: Map<string, ConfigGraph>,
    { registry, given, own, replaced }: {
      registry: ReadonlyMap<TokenId, View[]>;
      given: ReadonlyMap<TokenId, View[]>;
      own: ReadonlySet<TokenId>;
      replaced: ReadonlySet<TokenId>;
    },
  ): Map<TokenId, View[]> {
    const nested = new Map([...given].filter(([tokenId]) => !registry.has(tokenId)));
    let above: Set<TokenId> | undefined;
    // An old container, a scope and a listed partial give their tokens too: they are not judged on a nested one. What the
    // container registers in place of a parent's is, also from a listed partial the registry misses.
    for (const tokenId of [config, ...this.parentsOf(config, all)].flatMap((level) => this.givenBeside(level, all))) {
      if (replaced.has(tokenId)) continue;
      if (!own.has(tokenId) || !(above ??= this.givenAbove(config, all)).has(tokenId)) nested.delete(tokenId);
    }
    return nested;
  }

  /** What the parents give a container, by any way and from any depth of their partials. Its old container is a parent too. */
  private givenAbove(config: ConfigGraph, all: Map<string, ConfigGraph>): Set<TokenId> {
    const theirs = this.parentsOf(config, all).flatMap((parent) => [
      ...this.endsOf(parent, all).map(({ info }) => info.definition.tokenId),
      ...this.givenBeside(parent, all),
    ]);
    return new Set([...(config.legacyParentTokens ?? []), ...theirs]);
  }

  /** What a config gives besides its own registrations: by its old container, its scope inputs and its listed partials. */
  private givenBeside(config: ConfigGraph, all: Map<string, ConfigGraph>): TokenId[] {
    // By identity: the registry looks a partial up by its variable name, which an import may change.
    const partials = listedPartials(config, all).map(({ partial }) => partial);
    return [
      ...(config.legacyParentTokens ?? []),
      ...(config.scopeInputs ?? []).map(({ tokenId }) => tokenId),
      ...partials.flatMap((partial) => [...partial.localInjections.keys(), ...(partial.multiInjections?.keys() ?? [])]),
    ];
  }

  validateGraph(
    graph: AnyGraph,
    loadAncestors?: () => readonly DependencyNode[],
  ): LocatedError[] {
    this.parentTokens = graph.parentProvidedTokens;
    this.loadAncestors = loadAncestors;
    this.ancestorsLoaded = false;
    this.siteGraph = graph;
    this.container = {
      containerId: graph.containerKey,
      label: graph.containerName ?? graph.containerId,
    };
    const registry = new Map<TokenId, View[]>();
    const captors: View[] = [];
    const locals: View[] = [];
    for (const node of graph.nodes.values()) locals.push(this.viewFromNode(node, false));
    if (graph.multiNodes) {
      for (const nodes of graph.multiNodes.values()) {
        for (const node of nodes) locals.push(this.viewFromNode(node, false));
      }
    }
    this.addViews(locals, registry, captors, false);
    // The graph of the build holds every registration: nothing more is looked up.
    return this.collect(captors, { registry, nested: new Map() }, { errors: [], reported: new Set() });
  }

  private viewsOf(config: ConfigGraph, fromParent: boolean): View[] {
    const views: View[] = [];
    for (const info of config.localInjections.values()) views.push(this.viewFromService(info.definition, fromParent));
    if (config.multiInjections) {
      for (const infos of config.multiInjections.values()) {
        for (const info of infos) views.push(this.viewFromService(info.definition, fromParent));
      }
    }
    return views;
  }

  private viewFromNode(node: DependencyNode, fromParent: boolean): View {
    return this.viewFromService(node.service, fromParent);
  }

  private viewFromService(service: ServiceDefinition, fromParent: boolean): View {
    const registration = this.table.registrationNode(service);
    if (!registration) throw new Error(`no registration node is known for '${service.tokenId}'`);
    return {
      tokenId: service.tokenId,
      name: getSimpleName(service.tokenId),
      lifecycle: service.lifecycle,
      isAlias: service.type === 'alias',
      isScoped: service.isScoped === true,
      isDisposable: service.isDisposable === true,
      isAsyncDisposable: service.isAsyncDisposable === true,
      ownership: service.ownership,
      edges: captureEdgesOf(service),
      node: registration,
      sourceFile: this.syntax.sourceFileOf(registration),
      fromParent,
    };
  }

  private addViews(views: readonly View[], registry: Map<TokenId, View[]>, captors: View[], fromParent: boolean): void {
    for (const view of views) {
      if (fromParent && registry.has(view.tokenId)) continue;
      const list = registry.get(view.tokenId) ?? [];
      list.push(view);
      registry.set(view.tokenId, list);
      if (!fromParent) captors.push(view);
    }
  }

  private extended(config: ConfigGraph, all: Map<string, ConfigGraph>): ConfigGraph[] {
    const out: ConfigGraph[] = [];
    for (const name of config.extendsRefs) {
      const partial = this.byName(all, name);
      if (partial) out.push(partial);
    }
    return out;
  }

  private parentsOf(config: ConfigGraph, all: Map<string, ConfigGraph>): ConfigGraph[] {
    const out: ConfigGraph[] = [];
    const seen = new Set<string>();
    let cursor: ConfigGraph | undefined = config;
    while (cursor?.useContainerRef) {
      const name = cursor.useContainerRef;
      if (seen.has(name)) break;
      seen.add(name);
      const parent = this.byName(all, name);
      if (!parent) break;
      out.push(parent);
      cursor = parent;
    }
    return out;
  }

  private byName(all: Map<string, ConfigGraph>, name: string): ConfigGraph | undefined {
    for (const config of all.values()) {
      if (config.name === name) return config;
    }
    return undefined;
  }

  private armParent(captors: readonly View[], registry: Map<TokenId, View[]>): void {
    if (!this.parentTokens || !this.loadAncestors) return;
    for (const captor of captors) {
      if (!isCaptor(captor)) continue;
      for (const edge of captor.edges) {
        if (!this.parentTokens.has(edge.tokenId)) continue;
        this.pullAncestors(registry);
        return;
      }
    }
  }

  private pullAncestors(registry: Map<TokenId, View[]>): void {
    if (this.ancestorsLoaded || !this.loadAncestors) return;
    this.ancestorsLoaded = true;
    const views = this.loadAncestors().map((node) => this.viewFromNode(node, true));
    this.addViews(views, registry, [], true);
  }

  private collect(captors: readonly View[], views: Pick<CaptureWalk, 'registry' | 'nested' | 'given'>, found: Found): LocatedError[] {
    this.armParent(captors, views.registry);
    for (const captor of captors) {
      if (!isCaptor(captor)) continue;
      const seen = new Set<View>([captor]);
      const walk: CaptureWalk = { captor, ...views, ...found };
      for (const edge of captor.edges) this.descend(walk, edge, [captor.name], seen);
    }
    return found.errors;
  }

  /** The registrations an edge reaches. */
  private targetsOf({ registry, nested, given }: CaptureWalk, { tokenId }: Edge): View[] {
    if (given) return given.get(tokenId) ?? [];
    let targets = registry.get(tokenId);
    if ((!targets || targets.length === 0) && this.parentTokens?.has(tokenId)) {
      this.pullAncestors(registry);
      targets = registry.get(tokenId);
    }
    return targets && targets.length > 0 ? targets : nested.get(tokenId) ?? [];
  }

  private descend(walk: CaptureWalk, edge: Edge, names: string[], seen: Set<View>): void {
    const { captor, errors, reported } = walk;
    for (const target of this.targetsOf(walk, edge)) {
      // By registration: a child and its parent may each have one under a token.
      if (seen.has(target)) continue;
      if (target.lifecycle === 'singleton' && !target.isAlias) continue;
      const chain = [...names, target.name];
      if (isCapturedTransient(target)) {
        this.report(captor, target, chain, errors, reported);
        continue;
      }
      const next = new Set(seen);
      next.add(target);
      // A parent builds its own transient: what that parent is given is looked for there.
      const inside = target.within ? { ...walk, given: target.within() } : walk;
      for (const child of target.edges) {
        this.descend(inside, child, chain, next);
      }
    }
  }

  private report(
    captor: View,
    captured: View,
    chain: string[],
    errors: LocatedError[],
    reported: Set<string>,
  ): void {
    const key = `${this.syntax.spanOf(captor.node).start}\0${captured.tokenId}`;
    if (reported.has(key)) return;
    reported.add(key);
    errors.push(this.makeError(captor, captured, chain));
  }

  private makeError(captor: View, captured: View, chain: string[]): LocatedError {
    const site = this.siteGraph ? captureSite(this.siteGraph, captor.node) : this.container;
    return {
      type: 'unsupported',
      code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED',
      severity: this.validation === 'compatible' ? 'warning' : 'error',
      message: `NEO_DISPOSABLE_TRANSIENT_CAPTURED: container '${site.label}' singleton '${captor.name}' captures disposable transient '${captured.name}'. ${MESSAGE}`,
      node: captor.node,
      sourceFile: captor.sourceFile,
      context: { tokenText: captured.tokenId, chain },
      containerId: site.containerId,
    };
  }
}
