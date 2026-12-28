import type { Syntax } from '../../compiler';
import { arrayElements, configObjectOf } from '../collectors/objectReaders';
import { TokenResolver } from '../resolvers';
import type { ConfigGraph, ErrorContext, InheritedToken, InjectionInfo, LocatedError, TokenId, TokenSource } from '../types';
import type { ValidationContext } from './Validator';

/** A registration the build reads for a builder, the config that writes it, and what brings it into the builder. */
interface Replayed {
  info: InjectionInfo;
  config: ConfigGraph;
  /** The element of the builder's `extends` it comes through, by index. Absent for a registration of the builder itself. */
  through?: number;
}

/** The cause of a token registered with and without `multi: true`, as the context of its diagnostic holds it. */
export type MixedMulti = Pick<ErrorContext, 'reason' | 'useValue'>;

/** A registration the build refuses, and what already provides its token. */
export interface Duplicate {
  info: InjectionInfo;
  source: TokenSource;
  /** The element of the builder's `extends` that brings a registration of a partial: the editor shows the error there. */
  element?: LocatedError['node'];
  /** The builder reads the token both with and without `multi: true`: what the fix of the duplicate has to say. */
  mixed?: MixedMulti;
}

/**
 * The registrations of a builder that a parent or a direct partial already makes.
 * `scoped: true` marks an intentional override, and is none of them.
 */
function inheritedDuplicates(config: ConfigGraph, inheritedTokens: Map<TokenId, InheritedToken>): Duplicate[] {
  const own = [...config.localInjections.values(), ...[...(config.multiInjections?.values() ?? [])].flat()];
  const found: Duplicate[] = own.flatMap((info) => {
    const inherited = inheritedTokens.get(info.definition.tokenId);
    return inherited && !info.isScoped ? [{ info, source: inherited.source }] : [];
  });
  // A `declareContainerTokens` parent is in no inherited token.
  for (const info of config.localInjections.values()) {
    if (info.isScoped || !config.legacyParentTokens?.has(info.definition.tokenId)) continue;
    found.push({ info, source: parentSource(config) });
  }
  return found;
}

function parentSource(config: ConfigGraph): TokenSource {
  return { name: config.useContainerRef ?? 'legacy container', type: 'parent' };
}

/** The registrations in the order the build reads them: the partials of `extends`, each after its own, then the config's. */
function buildOrder(syntax: Syntax, config: ConfigGraph, allConfigs: Map<string, ConfigGraph>, active: Set<string>): Replayed[] {
  const folded = (config.extendsLinks ?? []).flatMap((link) => {
    const partial = allConfigs.get(link.key);
    if (!partial || active.has(link.key)) return [];
    // Only the partials being folded are skipped: one reached twice is read twice, as the build reads it.
    active.add(link.key);
    const found = buildOrder(syntax, partial, allConfigs, active);
    active.delete(link.key);
    return found.map((registration) => ({ ...registration, through: link.index }));
  });
  const own = [
    ...config.localInjections.values(),
    ...[...(config.multiInjections?.values() ?? [])].flat(),
    ...config.duplicates,
    ...(config.conflicts ?? []),
  ].sort((a, b) => syntax.spanOf(a.node).start - syntax.spanOf(b.node).start);
  return [...folded, ...own.map((info) => ({ info, config }))];
}

/**
 * The rule of the graph the build makes (`GraphAdapter`): a token is multi or single, never both, and a second single
 * registration needs `scoped: true`, a `useValue` excepted. `single` is what the container ends up with for each token.
 */
function replay(registrations: readonly Replayed[]): { single: Map<TokenId, Replayed>; refused: Array<[Replayed, ConfigGraph]> } {
  const single = new Map<TokenId, Replayed>();
  const multi = new Map<TokenId, Replayed>();
  const refused: Array<[Replayed, ConfigGraph]> = [];
  for (const registration of registrations) {
    const { isMulti, isScoped, definition: { tokenId, type } } = registration.info;
    const first = isMulti
      ? single.get(tokenId)
      : multi.get(tokenId) ?? (isScoped || type === 'value' ? undefined : single.get(tokenId));
    if (first) refused.push([registration, first.config]);
    else (isMulti ? multi : single).set(tokenId, registration);
  }
  return { single, refused };
}

/** A registration the validation of its own config already reports. */
function reportedByItsConfig({ info, config }: Replayed): boolean {
  return config.duplicates.includes(info) || (config.conflicts?.includes(info) ?? false);
}

/** The mix of one token among the registrations a builder reads, whichever comes first. An alias cannot take `multi: true`. */
function mixedMultiOf(registrations: readonly Replayed[], token: TokenId): Duplicate['mixed'] {
  const own = registrations.filter(({ info }) => info.definition.tokenId === token);
  const plain = own.filter(({ info }) => !info.isMulti);
  if (plain.length === 0 || plain.length === own.length) return undefined;
  const is = (type: 'alias' | 'value'): boolean => plain.some(({ info }) => info.definition.type === type);
  return { reason: is('alias') ? 'mixed-multi-alias' : 'mixed-multi', ...(is('value') ? { useValue: true as const } : {}) };
}

/**
 * Every registration the build refuses a builder as a duplicate, its own and those of its partials: each one once, with
 * what provides its token first. A token of the parent is the parent's, whatever else registers it.
 */
export function refusedDuplicates(syntax: Syntax, config: ConfigGraph, { allConfigs, inheritedTokens }: ValidationContext): Duplicate[] {
  const found = new Map<InjectionInfo, Duplicate>();
  for (const duplicate of inheritedDuplicates(config, inheritedTokens ?? new Map())) found.set(duplicate.info, duplicate);

  const argument = configObjectOf(syntax, config.node);
  const elements = argument ? arrayElements(syntax, argument, 'extends') : undefined;
  const add = ({ info, through }: Replayed, source: TokenSource): void => {
    found.set(info, { info, source, element: through === undefined ? undefined : elements?.[through] });
  };

  const registrations = buildOrder(syntax, config, allConfigs, new Set([config.containerKey ?? '']));
  const { single, refused } = replay(registrations);
  for (const [registration, first] of refused) {
    if (reportedByItsConfig(registration) || found.has(registration.info)) continue;
    add(registration, { name: first.name, type: 'extends' });
  }

  const provided = new TokenResolver().resolveParentTokens(config, allConfigs);
  for (const [tokenId, registration] of single) {
    if (registration.info.isScoped || !provided.has(tokenId)) continue;
    if (found.get(registration.info)?.source.type !== 'parent') add(registration, parentSource(config));
  }
  // A token of the parent is refused for the parent, whatever the builder mixes.
  return [...found.values()].map((duplicate) =>
    duplicate.source.type === 'parent'
      ? duplicate
      : { ...duplicate, mixed: mixedMultiOf(registrations, duplicate.info.definition.tokenId) });
}
