import type { NodeRef, Semantics, Syntax, TypeRef } from '../../compiler';
import { classConstructorOf, classNameOf, providerClassOf, type ClassConstructor, type ParameterSlot } from '../shared/registrationGraph';
import { closestName } from '../shared/registrationKeys';

/**
 * `useProperty<T>(Class, 'name')` fits its class when `name` is a parameter of the constructor the container calls and
 * `T` is assignable to the type of that parameter. A constructor the build cannot read is compared with nothing.
 */

/** The type of the type argument of `useProperty<T>(...)`, or null when it is not written or cannot be read. */
export function writtenType(semantics: Semantics, typeArgument: NodeRef | undefined): TypeRef | null {
  if (!typeArgument) return null;
  try {
    return semantics.typeFromTypeNode(typeArgument);
  } catch {
    return null;
  }
}

/**
 * Why the token `call` does not fit its class, or `undefined` when it does. `call` is a `useProperty` call whose id was
 * read: a class and a literal name. A call with no argument (`useInterface<T>()`, as a scope input) names no parameter.
 */
export function propertyTokenMisfit(syntax: Syntax, semantics: Semantics, call: NodeRef): string | undefined {
  const [classArg, nameArg] = syntax.childrenOf(call, 'arguments');
  if (!classArg || !nameArg) return undefined;
  // The class the token id is keyed on: the type of the argument, so a const that holds a class is that class.
  const symbol = semantics.symbolOfType(semantics.typeAt(classArg));
  const provider = symbol && providerClassOf(syntax, semantics, symbol);
  if (provider?.kind !== 'class') return undefined;
  const found = classConstructorOf(syntax, semantics, provider.node);
  if (!found) return undefined;
  const owner = classNameOf(syntax, provider.node);
  const name = syntax.literalTextOf(nameArg) ?? '';
  const slot = found.slots.find((candidate) => candidate.name === name);
  if (!slot) return unknownName(owner, name, found.slots.map((candidate) => candidate.name));

  const token = writtenType(semantics, syntax.childrenOf(call, 'typeArguments')[0]);
  const declared = slot.type;
  if (!token || !declared || !isCompared(syntax, semantics, found, slot, declared)) return undefined;
  if (fits(syntax, semantics, token, slot, declared)) return undefined;
  const written = syntax.textOf(classArg);
  const tokenName = semantics.typeText(token);
  const declaredName = semantics.typeText(declared);
  return `Type mismatch: useProperty<${tokenName}>(${written}, '${name}') does not fit parameter '${name}' of '${owner}', which is '${declaredName}'. `
    + `Write useProperty<${declaredName}>(${written}, '${name}'), or give the parameter a type that accepts '${tokenName}'.`;
}

function unknownName(owner: string, name: string, names: readonly string[]): string {
  const start = `Type mismatch: '${owner}' has no constructor parameter '${name}'`;
  if (names.length === 0) return `${start}: its constructor takes no parameter.`;
  const close = closestName(name, names);
  return `${start}. ${close === undefined ? `Use one of its parameters: ${names.join(', ')}.` : `Did you mean '${close}'?`}`;
}

/** `undefined` means "not given" to an optional or defaulted parameter: it takes it whatever its own type. */
function fits(syntax: Syntax, semantics: Semantics, token: TypeRef, slot: ParameterSlot, declared: TypeRef): boolean {
  if (semantics.isAssignable(token, declared)) return true;
  const declaration = slot.declaration;
  if (!declaration || !(syntax.childOf(declaration, 'questionToken') || syntax.childOf(declaration, 'initializer'))) return false;
  const given = semantics.typeIs(token, 'union') ? semantics.partsOf(token) : [token];
  return given.every((part) => semantics.typeIs(part, 'undefined') || semantics.isAssignable(part, declared));
}

/**
 * False for a rest parameter, for one with neither annotation nor default (`any`), and for a type that holds a type
 * parameter nothing resolves. A class that inherits the constructor resolves it when its `extends` passes none.
 */
function isCompared(syntax: Syntax, semantics: Semantics, found: ClassConstructor, slot: ParameterSlot, declared: TypeRef): boolean {
  const declaration = slot.declaration;
  if (declaration && syntax.childOf(declaration, 'dotDotDotToken')) return false;
  if (holdsTypeParameter(semantics, declared, new Set())) return false;
  if (!declaration) return true;
  const written = syntax.childOf(declaration, 'type') ?? syntax.childOf(declaration, 'initializer');
  if (!written) return false;
  if (!namesTypeParameter(syntax, semantics, written)) return true;
  return found.heritage !== undefined && !namesTypeParameter(syntax, semantics, found.heritage);
}

/** A type parameter read from the type itself: an inferred one is written nowhere. */
function holdsTypeParameter(semantics: Semantics, type: TypeRef, seen: Set<TypeRef>): boolean {
  if (semantics.typeIs(type, 'typeParameter')) return true;
  if (seen.has(type)) return false;
  seen.add(type);
  return [...semantics.partsOf(type), ...semantics.typeArgumentsOf(type)].some((part) => holdsTypeParameter(semantics, part, seen));
}

/** True when `root` names a type parameter declared outside it, at any depth: `V`, `Record<string, V>`, `(x: V) => void`. */
function namesTypeParameter(syntax: Syntax, semantics: Semantics, root: NodeRef): boolean {
  let named = false;
  const visit = (node: NodeRef): void => {
    if (named) return;
    if (syntax.is(node, 'TypeReference')) {
      const typeName = syntax.childOf(node, 'typeName');
      const symbol = typeName && syntax.is(typeName, 'Identifier') ? semantics.symbolAt(typeName) : undefined;
      if (symbol && semantics.typeIs(semantics.declaredTypeOf(symbol), 'typeParameter')) {
        named = !semantics.declarationsOf(symbol).some((declaration) => isWithin(syntax, declaration.node, root));
      }
    }
    syntax.forEachChild(node, visit);
  };
  visit(root);
  return named;
}

function isWithin(syntax: Syntax, node: NodeRef, root: NodeRef): boolean {
  for (let current: NodeRef | undefined = node; current; current = syntax.parentOf(current)) {
    if (current === root) return true;
  }
  return false;
}
