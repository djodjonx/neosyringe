import type { LocatedError, ConfigGraph, InjectionInfo, ServiceDefinition, TokenId } from '../types';
import type { IValidator, ValidationContext } from './Validator';
import type { DependencyAnalyzer } from './DependencyAnalyzer';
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

  constructor(private readonly dependencyAnalyzer: DependencyAnalyzer) {}

  validate(config: ConfigGraph, _context: ValidationContext): LocatedError[] {
    const errors: LocatedError[] = [];
    const members: CycleMember[] = [];
    const multiTokens = new Set<string>();
    // Same registrations and same edges as GraphValidator: a multi contribution has its own id.
    const located = new Map<string, { tokenId: TokenId; info: InjectionInfo }>();
    // Collect all registered token IDs so property tokens can be matched
    const allLocalTokens = new Set<TokenId>([
      ...config.localInjections.keys(),
      ...(config.multiInjections ? [...config.multiInjections.keys()] : []),
    ]);
    const add = (id: string, tokenId: TokenId, info: InjectionInfo): void => {
      const dependencies = this.cycleDependencies(info.definition, allLocalTokens);
      members.push({ id, tokenId, dependencies });
      located.set(id, { tokenId, info });
    };
    for (const [tokenId, info] of config.localInjections) add(tokenId, tokenId, info);
    if (config.multiInjections) {
      for (const [tokenId, infos] of config.multiInjections) {
        multiTokens.add(tokenId);
        infos.forEach((info, index) => add(`multi:${tokenId}:${index}`, tokenId, info));
      }
    }

    const edges = cycleEdges(members);
    const { reports } = cycleGroups(edges, (id) => located.get(id)?.tokenId ?? id, multiTokens);
    for (const report of reports) {
      // The anchor is the back-edge source: the last id before the repeated start.
      const anchorId = report.ids[report.ids.length - 2];
      const anchor = anchorId === undefined ? undefined : located.get(anchorId);
      if (!anchor) throw new Error(`NeoSyringe internal error: cycle anchor '${String(anchorId)}' is not a registration`);
      const readableCycle = report.ids.map((id) => {
        const member = located.get(id);
        return member ? this.dependencyAnalyzer.tokenNameOf(member.info.definition, member.info.tokenText) : getSimpleName(id);
      });
      errors.push({
        type: 'cycle',
        code: 'NEO_CYCLE',
        message: `Circular dependency detected: ${readableCycle.join(' -> ')}`,
        node: anchor.info.node,
        sourceFile: config.sourceFile,
        context: { chain: readableCycle },
      });
    }

    return errors;
  }

  private cycleDependencies(definition: ServiceDefinition, known: Set<TokenId>): TokenId[] {
    return this.dependencyAnalyzer.getRequiredDependencies(definition, known);
  }
}
