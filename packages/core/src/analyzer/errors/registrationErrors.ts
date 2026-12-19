import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import type { Syntax } from '../../compiler';

/** Where a registration error sits: the file, the 0-based line and character of the node start, and the end offset of the node. */
function positionOfNode(
  syntax: Syntax,
  node: ts.Node,
  sourceFile: ts.SourceFile
): { fileName: string; line: number; character: number; endOffset: number } {
  const span = syntax.spanOf(node);
  const pos = syntax.positionOf(sourceFile, span.start);
  return { fileName: syntax.fileNameOf(sourceFile), line: pos.line, character: pos.character, endOffset: span.end };
}

/**
 * Error thrown when a duplicate registration is detected.
 * Includes the position of the duplicate registration node.
 */
export class DuplicateRegistrationError extends Error {
  public readonly fileName: string;
  public readonly line: number;
  public readonly character: number;
  /** Byte offset of the end of the offending node (for diagnostic span width). */
  public readonly endOffset: number;

  constructor(
    message: string,
    node: ts.Node,
    sourceFile: ts.SourceFile,
    syntax: Syntax = TSContext.syntax()
  ) {
    super(message);
    this.name = 'DuplicateRegistrationError';
    const position = positionOfNode(syntax, node, sourceFile);
    this.fileName = position.fileName;
    this.line = position.line;
    this.character = position.character;
    this.endOffset = position.endOffset;
  }
}

/**
 * Error thrown when a provider type is incompatible with the token type.
 * Includes the position of the registration node.
 */
export class TypeMismatchError extends Error {
  public readonly fileName: string;
  public readonly line: number;
  public readonly character: number;
  /** Byte offset of the end of the offending node (for diagnostic span width). */
  public readonly endOffset: number;

  constructor(
    message: string,
    node: ts.Node,
    sourceFile: ts.SourceFile,
    syntax: Syntax = TSContext.syntax()
  ) {
    super(message);
    this.name = 'TypeMismatchError';
    const position = positionOfNode(syntax, node, sourceFile);
    this.fileName = position.fileName;
    this.line = position.line;
    this.character = position.character;
    this.endOffset = position.endOffset;
  }
}

/**
 * Error thrown when a `defineBuilderConfig(...)` call site has a shape the
 * plugin cannot statically position for replacement — e.g. a bare
 * `return defineBuilderConfig({...})` with no intermediate variable.
 *
 * Without this check, such a call is silently left untransformed: no error,
 * no generated container, just the literal `defineBuilderConfig(...)` call
 * shipped as-is, which throws (or behaves incorrectly) at runtime with no
 * indication the build plugin ever saw it.
 */
export class UnsupportedContainerShapeError extends Error {
  public readonly fileName: string;
  public readonly line: number;
  public readonly character: number;
  /** Byte offset of the end of the offending node (for diagnostic span width). */
  public readonly endOffset: number;

  constructor(
    message: string,
    node: ts.Node,
    sourceFile: ts.SourceFile,
    syntax: Syntax = TSContext.syntax()
  ) {
    super(message);
    this.name = 'UnsupportedContainerShapeError';
    const position = positionOfNode(syntax, node, sourceFile);
    this.fileName = position.fileName;
    this.line = position.line;
    this.character = position.character;
    this.endOffset = position.endOffset;
  }
}

export const UNSUPPORTED_SHAPE_MESSAGE =
  "defineBuilderConfig() must be assigned to a variable — 'const container = defineBuilderConfig({...})' " +
  "(then `return container;` separately if inside a function) — or used as 'export default defineBuilderConfig({...})'. " +
  "A bare 'return defineBuilderConfig({...})' (or any other shape) cannot be located for replacement and would " +
  "silently ship the untransformed call, which is unsafe at runtime.";

export const SHARED_STATEMENT_MESSAGE =
  'defineBuilderConfig() calls must each have their own variable statement.';
