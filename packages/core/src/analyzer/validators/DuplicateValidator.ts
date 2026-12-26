import type { LocatedError, ConfigGraph, InheritedToken, TokenId } from '../types';
import type { IValidator, ValidationContext } from './Validator';
import type { IErrorFormatter } from '../errors/ErrorFormatter';

/**
 * The registrations of a builder that a parent or a partial already makes: each one is reported, at its own token.
 * `scoped: true` marks an intentional override, and is none of them.
 */
export function inheritedDuplicates(config: ConfigGraph, inheritedTokens: Map<TokenId, InheritedToken>) {
  const own = [...config.localInjections.values(), ...[...(config.multiInjections?.values() ?? [])].flat()];
  return own.flatMap((info) => {
    const inherited = inheritedTokens.get(info.definition.tokenId);
    return inherited && !info.isScoped ? [{ info, source: inherited.source }] : [];
  });
}

/**
 * Validates duplicate registrations.
 * - Internal duplicates (same config)
 * - Inherited duplicates (from parent/extends) for builders
 */
export class DuplicateValidator implements IValidator {
  readonly name = 'DuplicateValidator';

  constructor(private errorFormatter: IErrorFormatter) {}

  validate(config: ConfigGraph, context: ValidationContext): LocatedError[] {
    const errors: LocatedError[] = [];

    // 1. Internal duplicates
    errors.push(...this.validateInternalDuplicates(config));

    // 2. Inherited duplicates (builders only)
    if (config.type === 'builder' && context.inheritedTokens) {
      errors.push(...this.validateInheritedDuplicates(config, context.inheritedTokens));
    }

    // 3. Legacy parent duplicates (builders with declareContainerTokens parent)
    if (config.type === 'builder' && config.legacyParentTokens) {
      errors.push(...this.validateLegacyDuplicates(config));
    }

    return errors;
  }

  private validateInternalDuplicates(config: ConfigGraph): LocatedError[] {
    const errors: LocatedError[] = [];

    // Use pre-collected duplicates from ConfigCollector
    for (const duplicate of config.duplicates) {
      errors.push(
        this.errorFormatter.formatDuplicateError(duplicate, {
          name: config.name,
          type: 'internal',
        })
      );
    }

    return errors;
  }

  private validateLegacyDuplicates(config: ConfigGraph): LocatedError[] {
    const errors: LocatedError[] = [];

    for (const [tokenId, info] of config.localInjections) {
      if (info.isScoped) continue;
      if (config.legacyParentTokens!.has(tokenId)) {
        errors.push(
          this.errorFormatter.formatDuplicateError(info, {
            name: config.useContainerRef ?? 'legacy container',
            type: 'parent',
          })
        );
      }
    }

    return errors;
  }

  private validateInheritedDuplicates(
    config: ConfigGraph,
    inheritedTokens: Map<TokenId, InheritedToken>
  ): LocatedError[] {
    return inheritedDuplicates(config, inheritedTokens).map(({ info, source }) => this.errorFormatter.formatDuplicateError(info, source));
  }
}
