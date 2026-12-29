import type { LocatedError, ConfigGraph, ServiceDefinition, TokenId } from '../types';
import type { IValidator, ValidationContext } from './Validator';
import type { DependencyAnalyzer } from './DependencyAnalyzer';
import type { EndRegistration, EndRegistrations } from './partialDuplicates';
import { getSimpleName } from '../utils/TokenUtils';
import { cycleEdges, cycleGroups } from '../../model/cycleSearch';
import type { CycleMember } from '../../model/cycleSearch';

/**
 * Validates a ConfigGraph for circular dependencies using DFS.
 *
 * This validator is part of the modular validation pipeline used by the LSP.
 * It replaces the legacy double-traversal (extract() + GraphValidator) in the LSP plugin.
 *
 * @example
 * ```typescript
 * const cycleValidator = new CycleValidator(dependencyAnalyzer);
 * const errors = cycleValidator.validate(config, context);
 * ```
 */
export class CycleValidator implements IValidator {
  readonly name = 'CycleValidator';

  /** `endsUpWith`: a builder is judged on what it ends up with, its partials included. */
  constructor(
    private readonly dependencyAnalyzer: DependencyAnalyzer,
    private readonly endsUpWith: EndRegistrations = ownRegistrations,
  ) {}

  validate(config: ConfigGraph, { allConfigs }: ValidationContext): LocatedError[] {
    const errors: LocatedError[] = [];
    const members: CycleMember[] = [];
    const multiTokens = new Set<string>();
    // Same registrations and same edges as GraphValidator: a multi contribution has its own id.
    const located = new Map<string, EndRegistration>();
    const registrations = config.type === 'builder' ? this.endsUpWith(config, allConfigs) : ownRegistrations(config);
    // Collect all registered token IDs so property tokens can be matched
    const allTokens = new Set<TokenId>(registrations.map(({ info }) => info.definition.tokenId));
    for (const registration of registrations) {
      const { definition, isMulti } = registration.info;
      const { tokenId } = definition;
      if (isMulti) multiTokens.add(tokenId);
      const id = isMulti ? `multi:${tokenId}:${members.length}` : tokenId;
      members.push({ id, tokenId, dependencies: this.cycleDependencies(definition, allTokens) });
      located.set(id, registration);
    }

    const edges = cycleEdges(members);
    const { reports } = cycleGroups(edges, (id) => located.get(id)?.info.definition.tokenId ?? id, multiTokens);
    for (const report of reports) {
      // The anchor is the back-edge source: the last id before the repeated start.
      const anchorId = report.ids[report.ids.length - 2];
      const anchor = anchorId === undefined ? undefined : located.get(anchorId);
      if (!anchor) throw new Error(`NeoSyringe internal error: cycle anchor '${String(anchorId)}' is not a registration`);
      // A cycle inside one partial is reported by that partial, not again by each builder.
      const writers = new Set(report.ids.map((id) => located.get(id)?.config));
      if (writers.size === 1 && !writers.has(config)) continue;
      const readableCycle = report.ids.map((id) => {
        const member = located.get(id);
        return member ? this.dependencyAnalyzer.tokenNameOf(member.info.definition, member.info.tokenText) : getSimpleName(id);
      });
      errors.push({
        type: 'cycle',
        code: 'NEO_CYCLE',
        message: `Circular dependency detected: ${readableCycle.join(' -> ')}`,
        node: anchor.info.node,
        sourceFile: anchor.config.sourceFile,
        context: { chain: readableCycle },
        ...(anchor.neededBy ? { neededBy: anchor.neededBy } : {}),
      });
    }

    return errors;
  }

  private cycleDependencies(definition: ServiceDefinition, known: Set<TokenId>): TokenId[] {
    return this.dependencyAnalyzer.getRequiredDependencies(definition, known);
  }
}

/** The registrations a config writes itself. */
function ownRegistrations(config: ConfigGraph): EndRegistration[] {
  return [...config.localInjections.values(), ...[...(config.multiInjections?.values() ?? [])].flat()].map((info) => ({ info, config }));
}
