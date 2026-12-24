import type { ts } from '../shared/plainFacts';
import { declarationNodes, type DeclaredEntry } from '../shared/plainFacts';
import type { Semantics, Syntax } from '../../compiler';
import type { TokenResolverService } from '../shared';
import { DeclaredEntryReader } from './declaredEntries';
import { child, children } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';

/** A property written `name: value`, or the shorthand `name`. */
export function namedValue(syntax: Syntax, obj: ts.ObjectLiteralExpression, name: string): { value: ts.Expression } | undefined {
  for (const prop of children<ts.ObjectLiteralElementLike>(syntax, obj, 'properties')) {
    const propName = child<ts.Identifier>(syntax, prop, 'name');
    if (propName === undefined) continue;
    if (syntax.is(prop, 'PropertyAssignment') && syntax.is(propName, 'Identifier') && syntax.literalTextOf(propName) === name) {
      const value = child<ts.Expression>(syntax, prop, 'initializer');
      if (value) return { value };
    }
    if (syntax.is(prop, 'ShorthandPropertyAssignment') && syntax.literalTextOf(propName) === name) {
      return { value: propName };
    }
  }
  return undefined;
}

/**
 * Extracts tokens from declareContainerTokens<{ Token: Type }>().
 *
 * @param node - The declareContainerTokens call expression
 * @param container - The configuration that names it in `useContainer`: its imports are read too
 * @returns Each token ID with what can be handed to the old container for it, or undefined if empty
 */
export function extractDeclaredTokens(
  syntax: Syntax,
  semantics: Semantics,
  tokenResolverService: TokenResolverService,
  node: ts.CallExpression,
  container: ts.Node,
): Map<string, DeclaredEntry> | undefined {
  const typeArguments = children<ts.TypeNode>(syntax, node, 'typeArguments');
  if (typeArguments.length === 0) {
    return undefined;
  }

  const typeArg = typeArguments[0];
  const type = semantics.typeFromTypeNode(typeArg);

  const tokens = new Map<string, DeclaredEntry>();
  const properties = semantics.propertiesOf(type);
  const reader = new DeclaredEntryReader(syntax, semantics, tokenResolverService);
  const written = [syntax.sourceFileOf(node), syntax.sourceFileOf(container)];

  for (const prop of properties) {
    const propType = semantics.typeOfSymbol(prop);
    if (propType) {
      const tokenId = tokenResolverService.getTypeId(propType);
      const declared = declarationNodes(semantics, prop).map((declaration) => syntax.sourceFileOf(declaration));
      tokens.set(tokenId, reader.read(propType, [...written, ...declared]));
    }
  }

  return tokens.size > 0 ? tokens : undefined;
}

export function findProperty(
  syntax: Syntax,
  obj: ts.ObjectLiteralExpression,
  name: string
): ts.PropertyAssignment | undefined {
  for (const prop of children<ts.ObjectLiteralElementLike>(syntax, obj, 'properties')) {
    const propName = child(syntax, prop, 'name');
    if (
      isKind(syntax, prop, 'PropertyAssignment') &&
      propName !== undefined &&
      syntax.is(propName, 'Identifier') &&
      syntax.literalTextOf(propName) === name
    ) {
      return prop;
    }
  }
  return undefined;
}

/** The value of the property `name` written `name: value`. */
export function propertyInitializer(syntax: Syntax, obj: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  const prop = findProperty(syntax, obj, name);
  return prop ? child<ts.Expression>(syntax, prop, 'initializer') : undefined;
}

/** The elements of the property `name` when its value is an array literal. */
export function arrayElements(syntax: Syntax, obj: ts.ObjectLiteralExpression, name: string): readonly ts.Expression[] | undefined {
  const value = propertyInitializer(syntax, obj, name);
  return value && syntax.is(value, 'ArrayLiteralExpression') ? children<ts.Expression>(syntax, value, 'elements') : undefined;
}

/** The first argument of a config call, when it is an object literal. */
export function configObjectOf(syntax: Syntax, call: ts.CallExpression): ts.ObjectLiteralExpression | undefined {
  const arg = children<ts.Expression>(syntax, call, 'arguments')[0];
  return isKind(syntax, arg, 'ObjectLiteralExpression') ? arg : undefined;
}

/** The call a variable declaration is initialized with, `undefined` for any other declaration. */
export function initializerCallOf(syntax: Syntax, declaration: ts.Declaration | undefined): ts.CallExpression | undefined {
  if (!declaration || !syntax.is(declaration, 'VariableDeclaration')) return undefined;
  const initializer = child<ts.Expression>(syntax, declaration, 'initializer');
  return isKind(syntax, initializer, 'CallExpression') ? initializer : undefined;
}
