import type { SourceOrigin } from './graph';

/** Where a registration error sits: the origin of the node, and the 0-based line and character of its start. */
export interface RegistrationPosition {
  readonly origin: SourceOrigin;
  readonly line: number;
  readonly character: number;
}

/**
 * Error thrown when a duplicate registration is detected.
 * Holds the position of the duplicate registration as plain data, as the analysis stamped it on the error.
 */
export class DuplicateRegistrationError extends Error {
  public readonly origin: SourceOrigin;
  public readonly line: number;
  public readonly character: number;

  constructor(message: string, position: RegistrationPosition) {
    super(message);
    this.name = 'DuplicateRegistrationError';
    this.origin = position.origin;
    this.line = position.line;
    this.character = position.character;
  }
}

/**
 * Error thrown when a provider type is incompatible with the token type.
 * Holds the position of the registration as plain data, as the analysis stamped it on the error.
 */
export class TypeMismatchError extends Error {
  public readonly origin: SourceOrigin;
  public readonly line: number;
  public readonly character: number;

  constructor(message: string, position: RegistrationPosition) {
    super(message);
    this.name = 'TypeMismatchError';
    this.origin = position.origin;
    this.line = position.line;
    this.character = position.character;
  }
}
