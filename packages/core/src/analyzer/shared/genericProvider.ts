import { declarationNodes, valueDeclarationNode } from './plainFacts';
import type { NodeRef, Semantics, SymbolRef, Syntax, TypeRef } from '../../compiler';
import { child, children } from './syntaxReads';

// A generic class as the provider of an interface token (#589): `class Memory<T> implements Repo<T>` for `Repo<User>`.
// The port instantiates no type. The shape is read on the class with `any` for each parameter (the type of its static
// `prototype`), then what the class writes in `implements` and `extends` binds its parameters, to check what `any` hides.

/** Why a class does not provide a token. `member` follows the sentence of the mismatch; '' when no member is at fault. */
export interface Refusal {
  member: string;
}

/** A type as a name and its arguments: `Repo<User>` of an interface, of a class or of a type alias. */
interface Applied {
  symbol: SymbolRef | undefined;
  typeArguments: readonly TypeRef[];
}

/**
 * `undefined` when an instance of a provider class has the type of the token. The compiler hands a class with its type
 * parameters free (`Repo<T>`): such a class provides every form of itself (`Repo<User>`) and of an interface it has the shape
 * of. A class with no type parameter, or with arguments already fixed (`Memory<Order>`), is what `isAssignable` says.
 */
export function providerRefusal(syntax: Syntax, semantics: Semantics, instance: TypeRef, expected: TypeRef): Refusal | undefined {
  if (semantics.isAssignable(instance, expected)) return undefined;
  const symbol = semantics.symbolOfType(instance);
  const free = semantics.typeArgumentsOf(instance);
  if (symbol === undefined || free.length === 0 || !free.every((argument) => semantics.typeIs(argument, 'typeParameter'))) {
    return { member: '' };
  }
  if (symbol === semantics.symbolOfType(expected)) return undefined;
  const shape = isOwnClass(semantics, symbol, free) ? erasedShape(semantics, symbol) : undefined;
  if (shape === undefined) return { member: '' };
  if (!semantics.isAssignable(shape, expected)) return { member: faultyMember(syntax, semantics, shape, expected) };
  return bindingsHold(syntax, semantics, symbol, free, appliedOf(semantics, expected)) ? undefined : { member: '' };
}

/** True when `free` are the parameters of the class itself, not of something written around it. */
function isOwnClass(semantics: Semantics, symbol: SymbolRef, free: readonly TypeRef[]): boolean {
  if (!semantics.symbolIs(symbol, 'class')) return false;
  const own = semantics.typeArgumentsOf(semantics.declaredTypeOf(symbol));
  return own.length === free.length && own.every((parameter, index) => parameter === free[index]);
}

/** The instance of the class with `any` for each type parameter. */
function erasedShape(semantics: Semantics, symbol: SymbolRef): TypeRef | undefined {
  const prototype = semantics.propertyOf(semantics.typeOfSymbol(symbol), 'prototype');
  return prototype === undefined ? undefined : semantics.typeOfSymbol(prototype);
}

/** The first member of the token the shape lacks, or holds with another type. '' when the fault is no member's. */
function faultyMember(syntax: Syntax, semantics: Semantics, shape: TypeRef, expected: TypeRef): string {
  for (const wanted of semantics.propertiesOf(expected)) {
    const name = semantics.nameOf(wanted);
    const found = semantics.propertyOf(shape, name);
    if (found === undefined) {
      if (declarationNodes(semantics, wanted).some((declaration) => isOptional(syntax, declaration))) continue;
      return ` Missing member: '${name}'.`;
    }
    if (!semantics.isAssignable(semantics.typeOfSymbol(found), semantics.typeOfSymbol(wanted))) return ` Incompatible member: '${name}'.`;
  }
  return '';
}

/** Read as a child: the two compilers keep the `?` of a member under different names. */
export function isOptional(syntax: Syntax, declaration: NodeRef): boolean {
  let optional = false;
  syntax.forEachChild(declaration, (node) => {
    if (syntax.textOf(node) === '?') optional = true;
  });
  return optional;
}

function appliedOf(semantics: Semantics, type: TypeRef): Applied {
  return semantics.aliasOf(type) ?? { symbol: semantics.symbolOfType(type), typeArguments: semantics.typeArgumentsOf(type) };
}

/**
 * True when each parameter the class hands to the interface it names takes arguments that agree, inside its constraint. A
 * parameter written inside another type (`Repo<T[]>`) is not bound, and a class that does not name the interface binds none.
 */
function bindingsHold(syntax: Syntax, semantics: Semantics, symbol: SymbolRef, free: readonly TypeRef[], expected: Applied): boolean {
  if (expected.symbol === undefined) return true;
  const bound = free.map((): TypeRef[] => []);
  for (const written of namedArguments(syntax, semantics, symbol, expected.symbol, new Set())) {
    for (const [position, argument] of written.entries()) {
      const actual = expected.typeArguments[position];
      if (actual !== undefined) bound[free.indexOf(argument)]?.push(actual);
    }
  }
  const agree = (left: TypeRef, right: TypeRef): boolean => semantics.isAssignable(left, right) || semantics.isAssignable(right, left);
  return bound.every((actuals, position) => actuals.every((actual) => actuals.every((other) => agree(actual, other))
    && insideConstraint(syntax, semantics, symbol, position, actual)));
}

/**
 * The arguments `symbol` gives to `target`, through `implements` and `extends`, inherited ones too: one list for each place
 * that names it, written with the parameters of `symbol`.
 */
function namedArguments(
  syntax: Syntax,
  semantics: Semantics,
  symbol: SymbolRef,
  target: SymbolRef,
  seen: Set<SymbolRef>,
): (readonly TypeRef[])[] {
  seen.add(symbol);
  const found: (readonly TypeRef[])[] = [];
  for (const heritage of heritageOf(syntax, semantics, symbol)) {
    const base = appliedOf(semantics, semantics.typeFromTypeNode(heritage));
    if (base.symbol === target) found.push(base.typeArguments);
    else if (base.symbol !== undefined && !seen.has(base.symbol)) {
      const inherited = namedArguments(syntax, semantics, base.symbol, target, seen);
      if (inherited.length === 0) continue;
      const parameters = semantics.typeArgumentsOf(semantics.declaredTypeOf(base.symbol));
      for (const written of inherited) found.push(written.map((argument) => base.typeArguments[parameters.indexOf(argument)] ?? argument));
    }
  }
  return found;
}

/** The types written after `implements` and `extends` on the declarations of a class or an interface. */
function heritageOf(syntax: Syntax, semantics: Semantics, symbol: SymbolRef): NodeRef[] {
  return declarationNodes(semantics, symbol)
    .flatMap((declaration) => children(syntax, declaration, 'heritageClauses'))
    .flatMap((clause) => children(syntax, clause, 'types'));
}

/** True when `actual` is inside the constraint of the parameter. A constraint that names a type parameter is not checked. */
function insideConstraint(syntax: Syntax, semantics: Semantics, symbol: SymbolRef, position: number, actual: TypeRef): boolean {
  const declaration = valueDeclarationNode(semantics, symbol);
  const parameter = declaration && children(syntax, declaration, 'typeParameters')[position];
  const constraint = parameter && constraintOf(syntax, parameter);
  if (!constraint || namesParameter(syntax, semantics, constraint)) return true;
  return semantics.isAssignable(actual, semantics.typeFromTypeNode(constraint));
}

/** The type after `extends` in a type parameter: the child between its name and its default. The port has no role for it. */
function constraintOf(syntax: Syntax, parameter: NodeRef): NodeRef | undefined {
  const name = child(syntax, parameter, 'name');
  if (!name) return undefined;
  const fallback = child(syntax, parameter, 'defaultType');
  const after = syntax.spanOf(name).end;
  const until = fallback ? syntax.spanOf(fallback).start : Number.POSITIVE_INFINITY;
  let constraint: NodeRef | undefined;
  syntax.forEachChild(parameter, (node) => {
    const { start } = syntax.spanOf(node);
    if (start >= after && start < until) constraint = node;
  });
  return constraint;
}

function namesParameter(syntax: Syntax, semantics: Semantics, node: NodeRef): boolean {
  if (syntax.is(node, 'TypeReference') && semantics.typeIs(semantics.typeFromTypeNode(node), 'typeParameter')) return true;
  let names = false;
  syntax.forEachChild(node, (inner) => {
    names ||= namesParameter(syntax, semantics, inner);
  });
  return names;
}
