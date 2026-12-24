import type { DependencyEdge, ServiceDefinition } from './graph';
import { getSimpleName } from './tokenName';

/** The code and the cause of a required constructor parameter whose token only has `multi: true` registrations. */
export const MULTI_ONLY_CODE = 'NEO_MULTI_REQUIRES_RESOLVE_ALL' as const;
export const MULTI_ONLY_REASON = 'multi-only-parameter' as const;

/** The required parameters of a class registration: the edges a multi-only token would leave `undefined`. */
export function requiredClassEdges(service: ServiceDefinition): DependencyEdge[] {
  return classEdges(service).filter((edge) => !edge.optional);
}

/** The constructor parameters of a class registration, the optional ones included. */
export function classEdges(service: ServiceDefinition): DependencyEdge[] {
  if (service.type === 'factory' || service.type === 'value' || service.type === 'alias') return [];
  return service.dependencyEdges ?? [];
}

/**
 * The class the registration builds: its implementation, else the name of its token. `implementation` is the name the
 * caller already read from the symbol of a definition that holds no class reference yet (the analyzer's collection).
 */
export function consumerNameOf(service: ServiceDefinition, implementation?: string): string {
  return implementation ?? service.implementationClass?.declaredName ?? service.implementationClass?.name ?? getSimpleName(service.tokenId);
}

/** One message for both paths: the class, the parameter, the token and both fixes. */
export function multiOnlyParameterMessage(consumer: string, param: string | undefined, tokenId: string): string {
  const token = getSimpleName(tokenId);
  const which = param === undefined ? 'A required constructor parameter' : `Constructor parameter '${param}'`;
  return (
    `${which} of '${consumer}' takes '${token}', which only has multi: true registrations, ` +
    `so it would receive undefined. Register '${token}' once without multi: true (a single provider), ` +
    `or read every contribution with resolveAll('${token}').`
  );
}
