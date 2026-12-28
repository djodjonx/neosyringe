import type { LocatedError, ConfigGraph } from '../types';
import type { IValidator, ValidationContext } from './Validator';
import type { IErrorFormatter } from '../errors/ErrorFormatter';
import type { Syntax } from '../../compiler';
import { originOf } from '../shared/plainFacts';
import { refusedDuplicates, type Duplicate } from './partialDuplicates';

/**
 * Validates duplicate registrations.
 * - Internal duplicates (same config)
 * - For builders, the duplicates across its partials, its parent and itself
 */
export class DuplicateValidator implements IValidator {
  readonly name = 'DuplicateValidator';

  constructor(
    private errorFormatter: IErrorFormatter,
    private syntax: Syntax,
  ) {}

  validate(config: ConfigGraph, context: ValidationContext): LocatedError[] {
    const errors: LocatedError[] = [];

    // 1. Internal duplicates
    errors.push(...this.validateInternalDuplicates(config));

    // 2. Duplicates between configs (builders only)
    if (config.type === 'builder') {
      errors.push(...refusedDuplicates(this.syntax, config, context).map((duplicate) => this.report(duplicate)));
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

  /** The error at the refused registration. One of a partial also names the element of `extends` that brings it. */
  private report({ info, source, element, mixed }: Duplicate): LocatedError {
    const error = this.errorFormatter.formatDuplicateError(info, source, mixed);
    return element ? { ...error, neededBy: originOf(this.syntax, element) } : error;
  }
}
