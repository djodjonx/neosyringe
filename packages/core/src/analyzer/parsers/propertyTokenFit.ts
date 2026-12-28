import type { NodeRef, Semantics, SignatureRef, Syntax, TypeRef } from '../../compiler';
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
  if (!token || !declared || !isCompared(syntax, semantics, provider.node, found, slot)) return undefined;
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
function isCompared(syntax: Syntax, semantics: Semantics, owner: NodeRef, found: ClassConstructor, slot: ParameterSlot): boolean {
  const { declaration, type: declared } = slot;
  if (!declared || (declaration && syntax.childOf(declaration, 'dotDotDotToken'))) return false;
  const constructor = declaration && syntax.parentOf(declaration);
  const declaring = constructor && syntax.parentOf(constructor);
  const walk: TypeWalk = { syntax, semantics, classes: declaring ? [owner, declaring] : [owner], own: new Set(), seen: new Set(), open: [] };
  if (holdsTypeParameter(walk, declared)) return false;
  if (!declaration) return true;
  const written = syntax.childOf(declaration, 'type') ?? syntax.childOf(declaration, 'initializer');
  if (!written) return false;
  if (!namesTypeParameter(syntax, semantics, written)) return true;
  return found.heritage !== undefined && !namesTypeParameter(syntax, semantics, found.heritage);
}

/** One search of a type for a type parameter. */
interface TypeWalk {
  readonly syntax: Syntax;
  readonly semantics: Semantics;
  /** The class of the token and the class that writes the constructor. */
  readonly classes: readonly NodeRef[];
  /** The type parameters that the signatures on the way declare themselves. */
  readonly own: Set<NodeRef>;
  readonly seen: Set<TypeRef>;
  /** The declarations of the shapes being read. */
  readonly open: NodeRef[];
}

/** A type parameter read from the type itself, at any depth: an inferred one is written nowhere. */
function holdsTypeParameter(walk: TypeWalk, type: TypeRef): boolean {
  const { semantics } = walk;
  if (semantics.typeIs(type, 'typeParameter')) return !isOwnParameter(walk, type);
  if (walk.seen.has(type)) return false;
  walk.seen.add(type);
  const inner = [...semantics.partsOf(type), ...semantics.typeArgumentsOf(type)];
  return inner.some((part) => holdsTypeParameter(walk, part)) || shapeHoldsTypeParameter(walk, type);
}

function isOwnParameter(walk: TypeWalk, type: TypeRef): boolean {
  const symbol = walk.semantics.symbolOfType(type);
  return symbol !== undefined && walk.semantics.declarationsOf(symbol).some((declaration) => walk.own.has(declaration.node));
}

/** The declarations of an object type with no name: a named one holds a type parameter in its arguments only. */
const SHAPES = [
  'ArrowFunction', 'ConstructorType', 'FunctionExpression', 'FunctionType', 'MappedType',
  'MethodDeclaration', 'MethodSignature', 'ObjectLiteralExpression', 'TypeLiteral',
] as const;

/** `{ x: one }`, `() => one`: the properties, then the parameters and the result of each signature. */
function shapeHoldsTypeParameter(walk: TypeWalk, type: TypeRef): boolean {
  const { syntax, semantics, open } = walk;
  const symbol = semantics.symbolOfType(type);
  const node = symbol && semantics.declarationsOf(symbol)[0]?.node;
  if (!node || !SHAPES.some((kind) => syntax.is(node, kind))) return false;
  // A shape that expands itself (`next: Nest<T[]>`) is a new type at each level: a few levels of one declaration are read.
  if (open.filter((other) => other === node).length >= 5) return false;
  open.push(node);
  const properties = semantics.propertiesOf(type);
  const signatures = [...semantics.signaturesOf(type, 'call'), ...semantics.signaturesOf(type, 'construct')];
  const held = properties.some((property) => holdsTypeParameter(walk, semantics.typeOfSymbol(property)))
    || signatures.some((signature) => signatureHoldsTypeParameter(walk, signature))
    || (properties.length === 0 && signatures.length === 0 && textNamesTypeParameter(walk, type, node));
  open.pop();
  return held;
}

function signatureHoldsTypeParameter(walk: TypeWalk, signature: SignatureRef): boolean {
  const { syntax, semantics } = walk;
  const declaration = semantics.declarationOfSignature(signature)?.node;
  for (const own of declaration ? syntax.childrenOf(declaration, 'typeParameters') : []) walk.own.add(own);
  const types = [...semantics.parametersOf(signature).map((parameter) => semantics.typeOfSymbol(parameter)), semantics.returnTypeOf(signature)];
  return types.some((type) => holdsTypeParameter(walk, type));
}

/** The port reads no index signature: a shape with nothing else is searched by its text for a parameter of the classes. */
function textNamesTypeParameter(walk: TypeWalk, type: TypeRef, at: NodeRef): boolean {
  const { syntax, semantics, classes } = walk;
  const names = classes.flatMap((node) => syntax.childrenOf(node, 'typeParameters')).map((parameter) => {
    const name = syntax.childOf(parameter, 'name');
    return name && syntax.textOf(name);
  });
  return semantics.typeTextAt(type, at).split(/[^\p{ID_Continue}$]+/u).some((word) => names.includes(word));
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
