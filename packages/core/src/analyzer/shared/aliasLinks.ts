import type { ts } from './plainFacts';
import { declarationNodes, valueDeclarationNode } from './plainFacts';
import type { Syntax } from '../../compiler';
import { child, children, parent } from './syntaxReads';
import type { TokenResolverService } from './TokenResolverService';
import type { Semantics, SymbolRef, TypeRef } from '../../compiler';

export {
  aliasPlanOf,
  linkAliases,
  orderingDependencies,
  type AliasLinks,
  type AliasPlan,
  type Key,
} from '../../model/aliasPlan';

// ---------------------------------------------------------------------------------------------------------------
// The value a token carries
// ---------------------------------------------------------------------------------------------------------------

/**
 * The type a token expression stands for: the `T` of `useInterface<T>()` or `useProperty<T>(...)`, the instance type of
 * a class. `undefined` when the semantics cannot tell (no type argument, an abstract or generic shape without a
 * construct signature): the pair is then not checked.
 */
export function valueTypeOfToken(
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  expression: ts.Expression,
): TypeRef | undefined {
  const resolved = tokens.resolveToInitializer(expression) ?? expression;
  if (tokens.isUseInterfaceCall(resolved) || tokens.isUsePropertyCall(resolved)) {
    const argument = children<ts.TypeNode>(syntax, resolved, 'typeArguments')[0];
    return argument === undefined ? undefined : semantics.typeFromTypeNode(argument);
  }
  const constructor = semantics.typeAt(expression);
  const signature = semantics.signaturesOf(constructor, 'construct')[0];
  return signature === undefined ? undefined : semantics.returnTypeOf(signature);
}

/**
 * True when an instance of a provider class has the type of the token. The compiler hands a class with its type parameters free
 * (`Repo<T>`): such a class provides every form of itself (`Repo<User>`), which `isAssignable` alone refuses.
 */
export function classProvides(semantics: Semantics, instance: TypeRef, expected: TypeRef): boolean {
  if (semantics.isAssignable(instance, expected)) return true;
  const symbol = semantics.symbolOfType(instance);
  const free = semantics.typeArgumentsOf(instance);
  return symbol !== undefined && symbol === semantics.symbolOfType(expected)
    && free.length > 0 && free.every((argument) => semantics.typeIs(argument, 'typeParameter'));
}

/** The two type names of an alias whose target does not have the value of its token, or `undefined` when it does. */
export function aliasTypeMismatch(
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  token: ts.Expression,
  target: ts.Expression,
): { expected: string; actual: string } | undefined {
  const expected = valueTypeOfToken(syntax, semantics, tokens, token);
  const actual = valueTypeOfToken(syntax, semantics, tokens, target);
  if (expected === undefined || actual === undefined) return undefined;
  if (semantics.isAssignable(actual, expected)) return undefined;
  return { expected: semantics.typeText(expected), actual: semantics.typeText(actual) };
}

/**
 * The two type names of a class provider that does not have the shape of its abstract class token. `undefined` when it
 * does, and when the pair is not checked: the token is no abstract class, the provider is no class, or either class has
 * type parameters. A token with a `private`, `protected` or `#` member cannot be matched by a class that does not extend
 * it: only the names of its required public members are asked for, so a pair `tsc` accepts is not refused for those.
 */
export function abstractTokenMismatch(
  syntax: Syntax,
  semantics: Semantics,
  token: ts.Expression,
  provider: ts.Expression,
): { expected: string; actual: string } | undefined {
  const abstract = classOf(syntax, semantics, token);
  if (!abstract || !syntax.hasModifier(abstract.declaration, 'abstract')) return undefined;
  const implementation = classOf(syntax, semantics, provider);
  if (!implementation) return undefined;
  if (isGeneric(syntax, abstract.declaration) || isGeneric(syntax, implementation.declaration)) return undefined;
  const expected = semantics.declaredTypeOf(abstract.symbol);
  const actual = semantics.declaredTypeOf(implementation.symbol);
  if (semantics.isAssignable(actual, expected)) return undefined;
  if (hasPublicNamesOfNominal(syntax, semantics, actual, expected)) return undefined;
  return { expected: semantics.typeText(expected), actual: semantics.typeText(actual) };
}

/** The class a value expression stands for. An instance is not one: its type has no construct signature. */
function classOf(
  syntax: Syntax,
  semantics: Semantics,
  expression: ts.Expression,
): { symbol: SymbolRef; declaration: ts.Declaration } | undefined {
  const type = semantics.typeAt(expression);
  const symbol = semantics.symbolOfType(type);
  const declaration = symbol === undefined ? undefined : valueDeclarationNode(semantics, symbol);
  if (!symbol || !declaration || !(syntax.is(declaration, 'ClassDeclaration') || syntax.is(declaration, 'ClassExpression'))) {
    return undefined;
  }
  return semantics.signaturesOf(type, 'construct').length === 0 ? undefined : { symbol, declaration };
}

/** True when the class, or anything written around it, has type parameters: its declared type may hold a free one. */
function isGeneric(syntax: Syntax, declaration: ts.Declaration): boolean {
  for (let node: ts.Node | undefined = declaration; node; node = parent<ts.Node>(syntax, node)) {
    if (children(syntax, node, 'typeParameters').length > 0) return true;
  }
  return false;
}

/** True when `expected` has a non-public member, own or inherited, and `actual` has each of its required public names. */
function hasPublicNamesOfNominal(syntax: Syntax, semantics: Semantics, actual: TypeRef, expected: TypeRef): boolean {
  let nominal = false;
  const required: string[] = [];
  for (const member of semantics.propertiesOf(expected)) {
    const declarations = declarationNodes(semantics, member);
    if (declarations.some((declaration) => isNonPublic(syntax, declaration))) nominal = true;
    else if (!declarations.some((declaration) => isOptional(syntax, declaration))) required.push(semantics.nameOf(member));
  }
  if (!nominal) return false;
  const names = new Set(semantics.propertiesOf(actual).map((member) => semantics.nameOf(member)));
  return required.every((name) => names.has(name));
}

function isNonPublic(syntax: Syntax, declaration: ts.Declaration): boolean {
  const name = syntax.nameOfDeclaration(declaration);
  if (name !== undefined && syntax.textOf(name).startsWith('#')) return true;
  return children(syntax, declaration, 'modifiers').some((modifier) => ['private', 'protected'].includes(syntax.textOf(modifier)));
}

/** Read as a child: the two compilers keep the `?` of a member under different names. */
function isOptional(syntax: Syntax, declaration: ts.Declaration): boolean {
  let optional = false;
  syntax.forEachChild(declaration, (node) => {
    if (syntax.textOf(node) === '?') optional = true;
  });
  return optional;
}

/** The `useExisting` initializer of an injection object literal. */
export function aliasTargetNode(syntax: Syntax, obj: ts.ObjectLiteralExpression): ts.Expression | undefined {
  for (const prop of children(syntax, obj, 'properties')) {
    if (!syntax.is(prop, 'PropertyAssignment')) continue;
    const name = child(syntax, prop, 'name');
    if (name === undefined || !syntax.is(name, 'Identifier')) continue;
    if (syntax.literalTextOf(name) === 'useExisting') return child<ts.Expression>(syntax, prop, 'initializer');
  }
  return undefined;
}

/** The text of a type-mismatch read by the graph, for an alias or an abstract token: the same as a provider that does not fit its interface token. */
export function aliasMismatchMessage(mismatch: { expected: string; actual: string }): string {
  return `Type mismatch: Provider '${mismatch.actual}' is not assignable to token type '${mismatch.expected}'.`;
}
