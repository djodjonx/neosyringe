import type { Syntax, SourceFileRef } from '../../compiler';
import { containerLabel } from '../collectors/containerIdentity';
import type { ResolutionUsage } from '../collectors/resolutionUsages';
import { typeLabelOfToken } from '../shared/tokenLabel';
import { TokenResolverService } from '../shared/TokenResolverService';
import type { ConfigGraph, LocatedError, TokenId } from '../types';
import { getSimpleName } from '../utils/TokenUtils';
import type { DependencyAnalyzer } from './DependencyAnalyzer';

/** What a message of a missing token reads: the ids of the registrations are computed by the collection, those of a call here. */
export interface MissingReads {
  readonly syntax: Syntax;
  readonly tokens: TokenResolverService;
  readonly dependencies: DependencyAnalyzer;
}

/**
 * What a missing token adds when a token of the same name is registered from another file: both files. Another
 * instantiation of the same interface comes from the same file, and adds nothing.
 */
export function namesake(reads: MissingReads, missing: TokenId, registered: Iterable<TokenId>): string {
  const declaredIn = (tokenId: TokenId): string | undefined =>
    reads.dependencies.declaredIn(tokenId) ?? TokenResolverService.declaredIn(reads.tokens, tokenId);
  const name = getSimpleName(missing);
  const file = declaredIn(missing);
  if (file === undefined || name === 'default') return '';
  const others = new Set<string>();
  for (const tokenId of registered) {
    const other = getSimpleName(tokenId) === name ? declaredIn(tokenId) : undefined;
    if (other !== undefined && other !== file) others.add(other);
  }
  if (others.size === 0) return '';
  return `. Another '${name}' is registered: the missing one is declared in ${file}, the registered one in ${[...others].sort().join(' and ')}`;
}

/** The error of a `resolve` of a token that its container does not have. */
export function unprovidedCallError(
  reads: MissingReads,
  usage: ResolutionUsage & { tokenId: TokenId; containerKey: string },
  call: { config: ConfigGraph; registered: Iterable<TokenId>; sourceFile: SourceFileRef },
): LocatedError {
  const { syntax, tokens } = reads;
  // Read again here: the call was read by another instance, and this one then knows the declaration of the id.
  if (usage.written) tokens.resolveTokenId(usage.written);
  const tokenLabel = usage.written && typeLabelOfToken(syntax, tokens, usage.written);
  return {
    type: 'missing',
    code: 'NEO_MISSING_PROVIDER',
    severity: 'error',
    message: `NEO_MISSING_PROVIDER: '${tokenLabel ?? getSimpleName(usage.tokenId)}' is not in container '${containerLabel(syntax, call.config)}'`
      + namesake(reads, usage.tokenId, call.registered),
    node: usage.at,
    sourceFile: call.sourceFile,
    containerId: usage.containerKey,
    context: { tokenText: usage.tokenId, ...(tokenLabel === undefined ? {} : { tokenLabel }) },
  };
}
