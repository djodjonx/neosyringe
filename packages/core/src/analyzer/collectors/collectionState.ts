import type { SourceFileRef } from '../../compiler';
import type { ConfigGraph, InjectionInfo, LocatedError, RejectedBuilder, TokenId } from '../types';

/** What the walk of one source file fills: every config, the configs of this file, the refusals and the discovery order. */
export interface ConfigWalk {
  configs: Map<string, ConfigGraph>;
  fileConfigs: Map<string, ConfigGraph> | undefined;
  rejected: RejectedBuilder[];
  discovery: Array<ConfigGraph | RejectedBuilder>;
}

/** What the `injections` list of one config yields. `multiInjections` exists once a multi registration is placed. */
export interface CollectedInjections {
  injections: Map<TokenId, InjectionInfo>;
  duplicates: InjectionInfo[];
  valueErrors: LocatedError[];
  rejected: LocatedError[];
  conflicts: InjectionInfo[];
  multiInjections?: Map<TokenId, InjectionInfo[]>;
}

/** The config the elements of an `injections` list belong to. */
export interface InjectionSite {
  sourceFile: SourceFileRef;
  containerKey: string;
  isPartial: boolean;
}

/** A refused element or key is both a value error and a rejected registration. */
export function refuseInjection(collected: CollectedInjections, error: LocatedError): void {
  collected.valueErrors.push(error);
  collected.rejected.push(error);
}

/** Puts a parsed registration in its list: single, multi, duplicate, or a conflict of the two kinds. */
export function placeInjection(collected: CollectedInjections, info: InjectionInfo, sourceFile: SourceFileRef): void {
  const tokenId = info.definition.tokenId;
  const mixed = info.isMulti ? collected.injections.has(tokenId) : collected.multiInjections?.has(tokenId);
  if (mixed) {
    const plain = info.isMulti ? collected.injections.get(tokenId)! : info;
    collected.valueErrors.push({
      type: 'duplicate',
      context: {
        tokenText: tokenId,
        reason: plain.definition.type === 'alias' ? 'mixed-multi-alias' : 'mixed-multi',
        ...(plain.definition.type === 'value' ? { useValue: true as const } : {}),
      },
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
export interface OpaqueNames {
  single: string[];
  multi: string[];
}
