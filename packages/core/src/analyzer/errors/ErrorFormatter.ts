import type { ts } from '../shared/plainFacts';
import type { Syntax, SourceFileRef } from '../../compiler';
import type { LocatedError, InjectionInfo, TokenSource } from '../types';
import { findTokenAssignment } from '../utils/PropertyFinder';

/**
 * Interface for error formatting.
 * Allows customization of error messages.
 */
export interface IErrorFormatter {
  formatDuplicateError(
    injection: InjectionInfo,
    source: TokenSource | { name: string; type: 'internal' }
  ): LocatedError;

  formatTypeMismatchError(
    injection: InjectionInfo,
    expectedType: string,
    actualType: string
  ): LocatedError;

  formatAbstractProviderError(injection: InjectionInfo, className: string): LocatedError;

  formatCycleError(
    chain: string[],
    node: ts.Node,
    sourceFile: SourceFileRef
  ): LocatedError;
}

/**
 * Default error formatter with descriptive messages.
 */
export class ErrorFormatter implements IErrorFormatter {
  constructor(private readonly syntax: Syntax) {}

  formatDuplicateError(
    injection: InjectionInfo,
    source: TokenSource | { name: string; type: 'internal' }
  ): LocatedError {
    let message: string;

    if (source.type === 'internal') {
      message = `Duplicate registration: '${injection.tokenText}' is already registered.`;
    } else if (source.type === 'parent') {
      message = `Duplicate registration: '${injection.tokenText}' is already registered in parent container '${source.name}'.`;
    } else {
      message = `Duplicate registration: '${injection.tokenText}' is already registered in partial '${source.name}'.`;
    }

    // Use the token node for precise error positioning
    const errorNode = findTokenAssignment(this.syntax, injection.node) ?? injection.node;

    // A partial only gives single tokens here: a multi registration over one is the mixed registration.
    const mixed = injection.isMulti && source.type === 'extends'
      ? ('alias' in source && source.alias ? 'mixed-multi-alias' as const : 'mixed-multi' as const)
      : undefined;

    return {
      type: 'duplicate',
      code: 'NEO_DUPLICATE_PROVIDER',
      message,
      node: errorNode,
      sourceFile: this.syntax.sourceFileOf(errorNode),
      context: {
        tokenText: injection.tokenText,
        conflictSource: source.name,
        ...(source.type === 'parent' ? { reason: 'parent-override' as const } : {}),
        ...(mixed ? { reason: mixed } : {}),
      },
    };
  }

  formatTypeMismatchError(
    injection: InjectionInfo,
    expectedType: string,
    actualType: string
  ): LocatedError {
    // Use the full registration object so the error spans both token and provider,
    // making it clear which combination is incompatible.
    const errorNode = injection.node;

    return {
      type: 'type-mismatch',
      message: `Type mismatch: Provider '${actualType}' is not assignable to token type '${expectedType}'.`,
      node: errorNode,
      sourceFile: this.syntax.sourceFileOf(errorNode),
      context: {
        tokenText: injection.tokenText,
        reason: 'provider-type',
      },
    };
  }

  formatAbstractProviderError(injection: InjectionInfo, className: string): LocatedError {
    const errorNode = injection.node;

    return {
      type: 'type-mismatch',
      message: `Type mismatch: '${className}' is abstract and cannot be instantiated. Add a concrete provider, or a factory.`,
      node: errorNode,
      sourceFile: this.syntax.sourceFileOf(errorNode),
      context: {
        tokenText: injection.tokenText,
      },
    };
  }

  formatCycleError(
    chain: string[],
    node: ts.Node,
    sourceFile: SourceFileRef
  ): LocatedError {
    return {
      type: 'cycle',
      message: `Circular dependency detected: ${chain.join(' -> ')}`,
      node,
      sourceFile,
      context: { chain },
    };
  }
}
