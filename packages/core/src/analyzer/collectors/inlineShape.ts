import * as path from 'node:path';
import { declarationNodes, valueDeclarationNode, type ts } from '../shared/plainFacts';
import type { ProgramView, SourceFileRef } from '../../compiler';
import type { TokenResolverService } from '../shared/TokenResolverService';
import { child } from '../shared/syntaxReads';
import { isOfAnotherPackage } from '../shared/tokensManifest';
import type { ConfigType, LocatedError } from '../types';

const LIST_REMEDY = 'Share registrations with definePartialConfig and list the partial in extends.';

export type ConfigMarker = 'defineBuilderConfig' | 'definePartialConfig';

function inlineShapeMessage(what: string, marker: ConfigMarker, remedy: string): string {
  return `NEO_CONFIG_UNSUPPORTED: ${what} must be written inline in ${marker}. ${remedy}`;
}

export function inlineShapeError(
  node: ts.Node,
  sourceFile: SourceFileRef,
  what: string,
  marker: ConfigMarker,
  remedy: string = LIST_REMEDY,
): LocatedError {
  return {
    type: 'unsupported',
    code: 'NEO_CONFIG_UNSUPPORTED',
    message: inlineShapeMessage(what, marker, remedy),
    node,
    sourceFile,
    context: { reason: 'inline-shape' },
  };
}

/** The declaration an `extends` element names, through imports. */
export function declarationOfElement(view: ProgramView, tokens: TokenResolverService, element: ts.Expression): ts.Declaration | undefined {
  const { syntax, semantics } = view;
  if (!syntax.is(element, 'Identifier') && !syntax.is(element, 'PropertyAccessExpression')) return undefined;
  const located = syntax.is(element, 'PropertyAccessExpression') ? child<ts.Node>(syntax, element, 'name') : element;
  if (located === undefined) return undefined;
  const symbol = semantics.symbolAt(located);
  if (!symbol) return undefined;
  const resolved = tokens.resolveSymbol(symbol);
  return valueDeclarationNode(semantics, resolved) ?? declarationNodes(semantics, resolved)[0];
}

/** An `extends` element no partial was read from: its declaration, the file that lists it and the root of the project. */
export interface UnreadElement {
  element: ts.Node;
  declaration: ts.Declaration | undefined;
  sourceFile: SourceFileRef;
  marker: ConfigMarker;
  root: string;
}

/**
 * A partial of the declarations of another package holds no registration to read: it says so. Another package than the
 * project's and than the writing file's: one tsconfig at a monorepo root covers packages that are not its own.
 */
export function extendsElementError(view: ProgramView, unread: UnreadElement): LocatedError {
  const { element, declaration, sourceFile, marker, root } = unread;
  const file = declaration && view.syntax.sourceFileOf(declaration);
  const built = file !== undefined
    && view.syntax.hasFact(file, 'isDeclarationFile')
    && isOfAnotherPackage(view.syntax.fileNameOf(file), root)
    && isOfAnotherPackage(view.syntax.fileNameOf(file), path.dirname(view.syntax.fileNameOf(sourceFile)));
  if (!built) return inlineShapeError(element, sourceFile, 'an extends element', marker);
  return {
    type: 'unsupported',
    code: 'NEO_CONFIG_UNSUPPORTED',
    message:
      `NEO_CONFIG_UNSUPPORTED: an extends element of ${marker} comes from the declarations of another package, and built packages share no partial: register its classes in the application, or export TypeScript source in a workspace.`,
    node: element,
    sourceFile,
    context: { reason: 'inline-shape' },
  };
}

export function markerOf(type: ConfigType): ConfigMarker {
  return type === 'partial' ? 'definePartialConfig' : 'defineBuilderConfig';
}
