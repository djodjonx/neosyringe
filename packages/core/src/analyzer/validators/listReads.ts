import type { Syntax } from '../../compiler';
import type { ConfigGraph, DiagnosticReason, LocatedError, TokenId } from '../types';
import type { InjectionInfo } from '../shared/plainFacts';
import type { ResolutionUsage } from '../collectors/resolutionUsages';
import { findTokenAssignment } from '../utils/PropertyFinder';
import { getSimpleName } from '../utils/TokenUtils';

/**
 * A list read (`resolveAll(T)`, `{ all: T }` of a factory) of a token the container reads as registered, and never
 * with `multi: true`. It would answer an empty list, or throw in a closed container: the build refuses it.
 */

/** Where the registrations a container reads are found. */
export interface ListReadReach {
  syntax: Syntax;
  allConfigs: Map<string, ConfigGraph>;
  /** The partials one config extends. */
  partialsOf: (config: ConfigGraph) => ConfigGraph[];
}

interface SingleRegistration {
  /** `only`: an alias or a scope input, which takes no `multi`. `parent`: a closed container reads a list of its parent. */
  kind: 'plain' | 'only' | 'parent';
  /** A closed container, the reading one or the registering one, stands between the read and the registration. */
  closed: boolean;
  /** The read answers an empty list. A closed container that does not export the list throws instead. */
  empty: boolean;
  /** The nearest container that registers the token does it with `useValue`. */
  useValue: boolean;
}

/** A plain registration, and the container that makes it: itself, or through a partial. */
interface Held {
  level: ConfigGraph;
  info: InjectionInfo;
}

/**
 * The plain registrations of `tokenId` that `config` reads, its own and those of its parents, a closed parent giving
 * its exported roots only. `undefined` when the list is read another way: a `multi` registration in reach, an old
 * container that holds the token, or a mixed registration, which is reported alone.
 */
function plainRegistrations(config: ConfigGraph, tokenId: TokenId, reach: ListReadReach): Held[] | undefined {
  const held: Held[] = [];
  const seen = new Set<ConfigGraph>();
  let level: ConfigGraph | undefined = config;
  while (level && !seen.has(level)) {
    seen.add(level);
    if (level.legacyParentTokens?.has(tokenId)) return undefined;
    const exported: Set<TokenId> | undefined = level !== config && level.optimizationMode === 'closed'
      ? new Set([...(level.publicRoots ?? []), ...(level.publicMultiRoots ?? [])])
      : undefined;
    for (const source of sourcesOf(level, reach)) {
      if (source.conflicts?.some((info) => info.definition.tokenId === tokenId)) return undefined;
      if (exported && !exported.has(tokenId)) continue;
      if (source.multiInjections?.has(tokenId)) return undefined;
      const info = source.localInjections.get(tokenId);
      if (info) held.push({ level, info });
    }
    const parent: string | undefined = level.useContainerKind === 'config' ? level.useContainerKey : undefined;
    level = exported || parent === undefined ? undefined : reach.allConfigs.get(parent);
  }
  return held;
}

/** A config and the partials it extends, theirs included. */
function sourcesOf(config: ConfigGraph, reach: ListReadReach): ConfigGraph[] {
  const found = new Set([config]);
  for (const source of found) {
    for (const partial of reach.partialsOf(source)) found.add(partial);
  }
  return [...found];
}

function singleRegistration(config: ConfigGraph, tokenId: TokenId, reach: ListReadReach): SingleRegistration | undefined {
  const held = plainRegistrations(config, tokenId, reach);
  const input = config.scopeInputs?.some((entry) => entry.tokenId === tokenId) === true;
  if (!held || (held.length === 0 && !input)) return undefined;
  const closedItself = config.optimizationMode === 'closed';
  const holder = closedItself ? config : held.find(({ level }) => level.optimizationMode === 'closed')?.level;
  const only = input || held.some(({ info }) => info.definition.type === 'alias');
  const inherited = closedItself && held.every(({ level }) => level !== config);
  return {
    kind: only ? 'only' : inherited ? 'parent' : 'plain',
    closed: holder !== undefined,
    empty: holder === undefined || holder.publicMultiRoots?.includes(tokenId) === true,
    useValue: held.some(({ level, info }) => level === held[0]!.level && info.definition.type === 'value'),
  };
}

function refusal(reason: DiagnosticReason, subject: string, read: SingleRegistration, tokenId: TokenId) {
  return {
    type: 'unsupported' as const,
    code: 'NEO_MULTI_REQUIRES_RESOLVE_ALL' as const,
    severity: 'error' as const,
    message: `NEO_MULTI_REQUIRES_RESOLVE_ALL: ${subject} is registered without multi: true${read.empty ? '; the list is empty' : ''}`,
    context: { tokenText: tokenId, reason, ...(read.useValue ? { useValue: true as const } : {}) },
  };
}

function callReason({ kind, closed }: SingleRegistration): DiagnosticReason {
  if (kind === 'only') return 'single-only';
  if (kind === 'parent') return 'single-parent-list';
  return closed ? 'single-root' : 'single-registration';
}

/** The error of a `resolveAll` call, at the call. */
export function listCallError(
  config: ConfigGraph,
  usage: ResolutionUsage,
  reach: ListReadReach,
): Omit<LocatedError, 'sourceFile'> | undefined {
  const { tokenId } = usage;
  if (usage.kind !== 'resolveAll' || tokenId === undefined) return undefined;
  const read = singleRegistration(config, tokenId, reach);
  if (!read) return undefined;
  return { ...refusal(callReason(read), `'${getSimpleName(tokenId)}'`, read, tokenId), node: usage.at, containerId: usage.containerKey };
}

/**
 * The `{ all: T }` dependencies of the factories a builder builds, its own and those of its partials, judged with the
 * registrations of this builder. One error at the registration of the factory.
 */
export function listDependencyErrors(config: ConfigGraph, reach: ListReadReach): LocatedError[] {
  const errors: LocatedError[] = [];
  for (const source of sourcesOf(config, reach)) {
    const infos = [...source.localInjections.values(), ...[...(source.multiInjections?.values() ?? [])].flat()];
    for (const info of infos) {
      for (const { tokenId, all } of info.definition.factoryDependencies ?? []) {
        const read = all ? singleRegistration(config, tokenId, reach) : undefined;
        if (!read) continue;
        const reason = read.kind === 'only' ? 'single-only-dependency' : read.closed ? 'single-root-dependency' : 'single-dependency';
        const name = getSimpleName(tokenId);
        const factory = getSimpleName(info.definition.tokenId);
        errors.push({
          ...refusal(reason, `factory '${factory}' takes { all: ${name} } in dependencies, and '${name}'`, read, tokenId),
          node: findTokenAssignment(reach.syntax, info.node) ?? info.node,
          sourceFile: source.sourceFile,
        });
      }
    }
  }
  return errors;
}
