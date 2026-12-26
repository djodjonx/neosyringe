import * as path from 'node:path';
import type { ts } from './plainFacts';
import { declarationNodes } from './plainFacts';
import type { Syntax } from '../../compiler';
import { NeoTokenError } from '../errors/NeoTokenError';
import { plainClassOf } from './plainClass';
import { linkedSource, relativeToRoot } from './projectRelative';
import { child, children, parent, textOfName } from './syntaxReads';
import {
  claimPackageCopy,
  locatePackage,
  publishedNamedParts,
  type ManifestCache,
  type PackageCopies,
  type PublishedTokenRef,
} from './tokensManifest';
import type { Semantics, SymbolRef, TypeRef } from '../../compiler';

/**
 * Version of the canonical token descriptor.
 * It is the first field of every serialized descriptor (`v1|...`), so a later
 * change of identity stays distinct from a hash collision.
 */
export const TOKEN_DESCRIPTOR_SCHEMA = 'v1';

const MAX_DEPTH = 32;

const SKIPPED_SYMBOL_NAMES = new Set(['__type', '__brand', 'InterfaceToken']);

/** The primitive facts of a type, in the order the descriptor tests them, and the name each one gives. */
const PRIMITIVE_FACTS = [
  ['string', 'string'],
  ['number', 'number'],
  ['bigint', 'bigint'],
  ['boolean', 'boolean'],
  ['void', 'void'],
  ['undefined', 'undefined'],
  ['null', 'null'],
  ['never', 'never'],
  ['esSymbol', 'symbol'],
  ['nonPrimitive', 'object'],
] as const;

/** TypeScript's own names for a symbol it makes (`__object`, `__function`, `__class`); `__type` stays out, so an alias of a type literal can still be named. */
const STRUCTURAL_SYMBOL_NAMES: ReadonlySet<string> = new Set([
  '__call',
  '__constructor',
  '__new',
  '__index',
  '__export',
  '__global',
  '__missing',
  '__object',
  '__jsxAttributes',
  '__class',
  '__function',
  '__computed',
  '__resolving__',
  '__instantiationExpression',
  '__importAttributes',
]);

/** The mark the version 1 descriptor writes for each element of a tuple: the number its first compiler gave the element, and no mark for a required one. */
const TUPLE_ELEMENT_MARKS = { required: '', optional: '2', rest: '4', variadic: '8' } as const;

export interface CanonicalParts {
  name: string;
  descriptor: string;
  /** Present when the declaration is a published package type. */
  published?: PublishedTokenRef;
}

export interface CanonicalOptions {
  /** The project root the origin of a declaration is measured from. */
  root: string;
  /** Class value token: declaration only, type arguments dropped. */
  valueClass?: boolean;
  /** Owned by one TokenResolverService. Absent means each lookup reads the disk. */
  manifestCache?: ManifestCache;
  /** Owned by one TokenResolverService. Absent skips the installed-copy check. */
  packageCopies?: PackageCopies;
}

/**
 * Canonical text for `type`, built before any hash and before any registry write. The tree is read through `syntax`.
 * An unsupported form throws {@link NeoTokenError} here, not a marker string.
 */
export function canonicalDescriptorWith(syntax: Syntax, semantics: Semantics, type: TypeRef, root: string): string {
  return canonicalPartsWith(syntax, semantics, type, { root }).descriptor;
}

/** The options of a walk, and the syntax it reads declarations through. */
interface CanonicalState extends CanonicalOptions {
  syntax: Syntax;
  /** What each type parameter stands for, while a default that may name an earlier one is described. */
  bound?: ReadonlyMap<SymbolRef, string>;
}

/** Declaration name plus the canonical descriptor. The tree is read through `syntax`. */
export function canonicalPartsWith(
  syntax: Syntax,
  semantics: Semantics,
  type: TypeRef,
  options: CanonicalOptions,
): CanonicalParts {
  return describeType(semantics, type, 0, options.valueClass === true, { ...options, syntax });
}

function unsupported(reason: string): never {
  throw new NeoTokenError('NEO_TOKEN_UNSUPPORTED', `NEO_TOKEN_UNSUPPORTED: ${reason}`);
}

function anonymousObject(): CanonicalParts {
  return unsupported('anonymous-object');
}

/**
 * Length-prefixed parts. The count and each part's length make the text injective:
 * `Repo<[Pair<A, [B, C]>]>` and `Repo<[Pair<A, [B]>, C]>` cannot share a string.
 * A named type with no arguments stays `v1|named|origin|Name|` (empty tail).
 */
function pack(parts: readonly string[]): string {
  return `<${parts.length}>[${parts.map((part) => `${part.length}:${part}`).join('')}]`;
}

function composite(kind: string, parts: readonly string[]): string {
  return `${TOKEN_DESCRIPTOR_SCHEMA}|${kind}|${pack(parts)}`;
}

function escapeToken(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/;/g, '\\;')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

function packageOrigin(fileName: string): string | undefined {
  const marker = '/node_modules/';
  const index = fileName.lastIndexOf(marker);
  if (index < 0) return undefined;
  const parts = fileName.slice(index + marker.length).split('/');
  const scopeName = parts[0];
  if (scopeName === undefined || scopeName === '') return undefined;
  if (scopeName.startsWith('@')) {
    const packageName = parts[1];
    if (packageName === undefined || packageName === '' || parts.length < 3) return undefined;
    return `pkg/${scopeName}/${packageName}/${parts.slice(2).join('/')}`;
  }
  if (parts.length < 2) return undefined;
  return `pkg/${scopeName}/${parts.slice(1).join('/')}`;
}

/**
 * Project-relative POSIX origin of a file of the program, shared by token identity and container identity. A file of the default
 * library is labelled by `originOfDeclaration`: a container is never written in one. The source of a linked package has the origin
 * of its real path, the one every tool that follows the link reads it by.
 */
export function declarationOrigin(file: string, root: string): string {
  const fileName = linkedSource(file) ?? file;
  const normalized = fileName.replace(/\\/g, '/');
  const packaged = packageOrigin(normalized);
  if (packaged) return packaged;
  const normalizedRelative = relativeToRoot(root, fileName).split(path.sep).join('/');
  return normalizedRelative;
}

function resolveAlias(semantics: Semantics, symbol: SymbolRef): SymbolRef {
  let current = symbol;
  for (let hop = 0; hop < MAX_DEPTH; hop += 1) {
    if (!semantics.symbolIs(current, 'alias')) return current;
    const next = semantics.aliasedSymbol(current);
    if (next === current) return current;
    current = next;
  }
  return unsupported('alias-cycle');
}

function isImportLike(syntax: Syntax, node: ts.Node): boolean {
  return syntax.is(node, 'ImportSpecifier')
    || syntax.is(node, 'ExportSpecifier')
    || syntax.is(node, 'ImportClause')
    || syntax.is(node, 'NamespaceImport')
    || syntax.is(node, 'ImportEqualsDeclaration');
}

/** The origin a token descriptor writes: `lib/<file name>` for a file of the default library, else `declarationOrigin`. */
function originOfDeclaration(syntax: Syntax, semantics: Semantics, declaration: ts.Declaration, root: string): string {
  const fileName = syntax.fileNameOf(syntax.sourceFileOf(declaration));
  if (semantics.isDefaultLibFile(declaration)) return `lib/${path.posix.basename(fileName.replace(/\\/g, '/'))}`;
  return declarationOrigin(fileName, root);
}

/** Smallest normalised origin, then source position. Program file order is not identity. */
function canonicalDeclaration(syntax: Syntax, semantics: Semantics, symbol: SymbolRef, root: string): ts.Declaration {
  const declarations = declarationNodes(semantics, symbol);
  const real = declarations.filter((declaration) => !isImportLike(syntax, declaration));
  const pool = real.length > 0 ? real : declarations.slice();
  if (pool.length === 0) return unsupported('anonymous-object');
  return pool.slice().sort((left, right) => {
    const order = originOfDeclaration(syntax, semantics, left, root)
      .localeCompare(originOfDeclaration(syntax, semantics, right, root));
    if (order !== 0) return order;
    return syntax.spanOf(left).start - syntax.spanOf(right).start;
  })[0];
}

/**
 * A function body, a static block and a bare block are `SyntaxKind.Block`.
 * A namespace body is `ModuleBlock`, so it stays a real container.
 */
function isFunctionOrBlockLocal(syntax: Syntax, declaration: ts.Declaration): boolean {
  let current: ts.Node | undefined = parent<ts.Node>(syntax, declaration);
  while (current) {
    if (syntax.is(current, 'Block')) return true;
    current = parent<ts.Node>(syntax, current);
  }
  return false;
}

function qualifiedDeclarationName(syntax: Syntax, declaration: ts.Declaration, leaf: string): string {
  const containers: string[] = [];
  let current: ts.Node | undefined = parent<ts.Node>(syntax, declaration);
  while (current) {
    const owner = syntax.is(current, 'ModuleBlock') ? parent<ts.Node>(syntax, current) : undefined;
    if (owner !== undefined && syntax.is(owner, 'ModuleDeclaration')) {
      containers.push(textOfName(syntax, child(syntax, owner, 'name')));
      current = parent<ts.Node>(syntax, owner);
      continue;
    }
    if (syntax.is(current, 'EnumDeclaration')) containers.push(textOfName(syntax, child(syntax, current, 'name')));
    current = parent<ts.Node>(syntax, current);
  }
  containers.reverse();
  return containers.length === 0 ? leaf : `${containers.join('.')}.${leaf}`;
}

function namedFromSymbol(
  semantics: Semantics,
  symbol: SymbolRef,
  argumentDescriptors: readonly string[],
  state: CanonicalState,
): CanonicalParts {
  const { syntax } = state;
  const resolved = resolveAlias(semantics, symbol);
  const declaration = canonicalDeclaration(syntax, semantics, resolved, state.root);
  if (isFunctionOrBlockLocal(syntax, declaration)) return unsupported('local-declaration');
  // packages/core/src/analyzer/shared/tokenDescriptor.ts:175 does not walk a ClassExpression.
  if (syntax.is(declaration, 'ClassExpression')) return unsupported('class-expression');
  const fileName = syntax.fileNameOf(syntax.sourceFileOf(declaration));
  const library = semantics.isDefaultLibFile(declaration);
  if (!library) {
    const published = publishedNamedParts(
      semantics,
      { declaration, resolved, argumentCount: argumentDescriptors.length, fileName },
      { syntax, root: state.root, cache: state.manifestCache },
    );
    if (published) {
      return {
        name: semantics.nameOf(resolved),
        descriptor: published.descriptor,
        published: published.published,
      };
    }
  }
  const declName = qualifiedDeclarationName(syntax, declaration, semantics.nameOf(resolved));
  const origin = originOfDeclaration(syntax, semantics, declaration, state.root);
  if (!library) {
    const located = locatePackage(fileName);
    if (located && state.packageCopies) claimPackageCopy(state.packageCopies, located, origin, declName);
  }
  const argBody = argumentDescriptors.length === 0 ? '' : pack(argumentDescriptors);
  const descriptor = `${TOKEN_DESCRIPTOR_SCHEMA}|named|${escapeToken(origin)}|${escapeToken(declName)}|${argBody}`;
  return { name: semantics.nameOf(resolved), descriptor };
}

function valueClassSymbol(syntax: Syntax, semantics: Semantics, type: TypeRef): SymbolRef {
  const plain = plainClassOf(syntax, semantics, type);
  if (plain) return plain.symbol;
  const signatures = semantics.signaturesOf(type, 'construct');
  const instance = signatures[0] !== undefined ? semantics.returnTypeOf(signatures[0]) : type;
  const symbol = semantics.symbolOfType(instance) ?? semantics.aliasOf(instance)?.symbol;
  if (!symbol) return unsupported('anonymous-object');
  return resolveAlias(semantics, symbol);
}

function referenceArguments(semantics: Semantics, type: TypeRef): readonly TypeRef[] {
  if (semantics.targetOf(type)) return semantics.typeArgumentsOf(type);
  const aliasArguments = semantics.aliasOf(type)?.typeArguments ?? [];
  return aliasArguments;
}

/**
 * True when each argument of a class reference is the default of its type parameter: the class as it is written with no type
 * argument, which is what the class itself stands for as a token. An interface has no such value: its identity keeps its arguments.
 */
function hasOnlyDefaults(semantics: Semantics, symbol: SymbolRef, given: readonly TypeRef[], state: CanonicalState): boolean {
  if (given.length === 0 || !semantics.symbolIs(symbol, 'class')) return false;
  const { syntax } = state;
  const declaration = declarationNodes(semantics, symbol).find((node) => syntax.is(node, 'ClassDeclaration'));
  const parameters = declaration === undefined ? [] : children<ts.TypeParameterDeclaration>(syntax, declaration, 'typeParameters');
  if (parameters.length !== given.length) return false;
  const bound = new Map<SymbolRef, string>();
  return parameters.every((parameter, index) => {
    const written = child<ts.TypeNode>(syntax, parameter, 'defaultType');
    const argument = given[index];
    if (written === undefined || argument === undefined) return false;
    const byDefault = semantics.typeFromTypeNode(written);
    const text = textOf(semantics, argument, state);
    const same = byDefault === argument || bothAre(semantics, byDefault, argument)
      || (text !== undefined && text === textOf(semantics, byDefault, { ...state, bound }));
    const name = child<ts.Node>(syntax, parameter, 'name');
    const own = name === undefined ? undefined : semantics.symbolAt(name);
    if (own !== undefined && text !== undefined) bound.set(own, text);
    return same;
  });
}

/** `any` and `unknown` have no descriptor, and are one type each. */
function bothAre(semantics: Semantics, left: TypeRef, right: TypeRef): boolean {
  return (['any', 'unknown'] as const).some((fact) => semantics.typeIs(left, fact) && semantics.typeIs(right, fact));
}

/** The descriptor of a type argument, `undefined` for a form that has none. */
function textOf(semantics: Semantics, type: TypeRef, state: CanonicalState): string | undefined {
  try {
    return describeType(semantics, type, 1, false, state).descriptor;
  } catch (error) {
    if (error instanceof NeoTokenError) return undefined;
    throw error;
  }
}

function primitiveName(semantics: Semantics, type: TypeRef): string | undefined {
  const intrinsic = (type as TypeRef & { intrinsicName?: string }).intrinsicName;
  if (
    intrinsic === 'string' || intrinsic === 'number' || intrinsic === 'bigint'
    || intrinsic === 'boolean' || intrinsic === 'void' || intrinsic === 'undefined'
    || intrinsic === 'null' || intrinsic === 'never' || intrinsic === 'symbol'
    || intrinsic === 'object'
  ) {
    return intrinsic;
  }
  for (const [fact, name] of PRIMITIVE_FACTS) {
    if (semantics.typeIs(type, fact)) return name;
  }
  return undefined;
}

function literalParts(semantics: Semantics, type: TypeRef): CanonicalParts | undefined {
  const value = semantics.literalValueOf(type);
  if (semantics.typeIs(type, 'stringLiteral')) {
    return {
      name: 'Literal',
      descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|lit|string|${escapeToken(String(value))}`,
    };
  }
  if (semantics.typeIs(type, 'numberLiteral')) {
    return {
      name: 'Literal',
      descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|lit|number|${escapeToken(String(value))}`,
    };
  }
  if (semantics.typeIs(type, 'bigintLiteral') && typeof value === 'object') {
    const text = `${value.negative ? '-' : ''}${value.base10Value}`;
    return {
      name: 'Literal',
      descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|lit|bigint|${escapeToken(text)}`,
    };
  }
  if (semantics.typeIs(type, 'booleanLiteral')) {
    const intrinsic = (type as TypeRef & { intrinsicName?: string }).intrinsicName ?? 'true';
    return {
      name: 'Literal',
      descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|lit|boolean|${escapeToken(intrinsic)}`,
    };
  }
  return undefined;
}

/**
 * Empty marks on a mutable form keep the plain text (`v1|tuple|...`, `v1|array|...`).
 * A rest, optional or readonly form changes the text, so the two cannot share an id.
 */
function sequenceDescriptor(
  kind: string,
  parts: readonly string[],
  marks: readonly string[],
  readonlyForm: boolean,
): string {
  const tagged = marks.every((mark) => mark === '')
    ? parts
    : parts.map((part, index) => `${marks[index] ?? ''}${part}`);
  if (!readonlyForm && tagged === parts) return composite(kind, parts);
  return composite(readonlyForm ? `${kind}-ro` : kind, tagged);
}

function tupleMarks(semantics: Semantics, type: TypeRef): { marks: string[]; readonlyForm: boolean } {
  const tuple = semantics.tupleOf(type);
  const marks = (tuple?.elements ?? []).map((element) => TUPLE_ELEMENT_MARKS[element]);
  return { marks, readonlyForm: tuple?.readonly === true };
}

function arrayMarks(semantics: Semantics, type: TypeRef): { marks: string[]; readonlyForm: boolean } {
  const target = semantics.targetOf(type);
  const own = semantics.symbolOfType(type);
  const targetSymbol = target === undefined ? undefined : semantics.symbolOfType(target);
  const owner = own ?? targetSymbol;
  const name = owner === undefined ? undefined : semantics.nameOf(owner);
  return { marks: [], readonlyForm: name === 'ReadonlyArray' };
}

/** TypeScript's own names (`__object`, `__function`, `__class`). `__type` stays skippable so a named alias of a type literal can still be recovered. */
function isStructuralAnonymousSymbol(semantics: Semantics, symbol: SymbolRef): boolean {
  return STRUCTURAL_SYMBOL_NAMES.has(semantics.nameOf(symbol));
}

function describeType(
  semantics: Semantics,
  type: TypeRef,
  depth: number,
  valueClass: boolean,
  state: CanonicalState,
): CanonicalParts {
  if (depth > MAX_DEPTH) return unsupported('alias-cycle');
  if (valueClass) return namedFromSymbol(semantics, valueClassSymbol(state.syntax, semantics, type), [], state);
  if (semantics.typeIs(type, 'any')) return unsupported('any');
  if (semantics.typeIs(type, 'unknown')) return unsupported('unknown');
  if (semantics.typeIs(type, 'typeParameter')) {
    const parameter = semantics.symbolOfType(type);
    const bound = parameter === undefined ? undefined : state.bound?.get(parameter);
    return bound === undefined ? unsupported('unbound-type-parameter') : { name: 'Parameter', descriptor: bound };
  }
  if (semantics.typeIs(type, 'conditional')) return unsupported('conditional');
  if (semantics.typeIs(type, 'substitution')) {
    return describeType(semantics, semantics.substitutionBaseOf(type) ?? type, depth + 1, false, state);
  }

  const enumSymbol = semantics.symbolOfType(type);
  if (enumSymbol && (semantics.symbolIs(enumSymbol, 'enum') || semantics.symbolIs(enumSymbol, 'enumMember'))) {
    return namedFromSymbol(semantics, enumSymbol, [], state);
  }

  const literal = literalParts(semantics, type);
  if (literal) return literal;

  const primitive = primitiveName(semantics, type);
  if (primitive) {
    return { name: primitive, descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|prim|${primitive}` };
  }

  if (semantics.typeIs(type, 'union')) {
    const unionMembers = semantics.partsOf(type).map((part) => describeType(semantics, part, depth + 1, false, state).descriptor);
    unionMembers.sort();
    return { name: 'Union', descriptor: composite('union', unionMembers) };
  }
  if (semantics.typeIs(type, 'intersection')) return unsupported('intersection');
  if (semantics.typeIs(type, 'index') || semantics.typeIs(type, 'indexedAccess')) {
    return unsupported('indexed-access');
  }
  if (semantics.typeIs(type, 'templateLiteral') || semantics.typeIs(type, 'stringMapping')) {
    return unsupported('template-literal');
  }

  if (semantics.typeIs(type, 'tuple')) {
    const parts = semantics.typeArgumentsOf(type)
      .map((part) => describeType(semantics, part, depth + 1, false, state).descriptor);
    const shape = tupleMarks(semantics, type);
    return { name: 'Tuple', descriptor: sequenceDescriptor('tuple', parts, shape.marks, shape.readonlyForm) };
  }
  if (semantics.typeIs(type, 'array')) {
    const inner = semantics.typeArgumentsOf(type)[0];
    if (!inner) return anonymousObject();
    const element = describeType(semantics, inner, depth + 1, false, state);
    const shape = arrayMarks(semantics, type);
    return { name: 'Array', descriptor: sequenceDescriptor('array', [element.descriptor], shape.marks, shape.readonlyForm) };
  }

  const symbol = semantics.symbolOfType(type);
  if (symbol && isStructuralAnonymousSymbol(semantics, symbol)) return unsupported('anonymous-object');
  if (symbol && !SKIPPED_SYMBOL_NAMES.has(semantics.nameOf(symbol))) {
    const argumentTypes = referenceArguments(semantics, type);
    if (depth === 0 && hasOnlyDefaults(semantics, symbol, argumentTypes, state)) return namedFromSymbol(semantics, symbol, [], state);
    const argumentDescriptors = argumentTypes.map((argument) => describeType(semantics, argument, depth + 1, false, state).descriptor);
    return namedFromSymbol(semantics, symbol, argumentDescriptors, state);
  }

  const aliasSymbol = semantics.aliasOf(type)?.symbol;
  if (aliasSymbol) {
    const alias = resolveAlias(semantics, aliasSymbol);
    const declaration = declarationNodes(semantics, alias).find((node): node is ts.TypeAliasDeclaration =>
      state.syntax.is(node, 'TypeAliasDeclaration'));
    const aliased = declaration && child(state.syntax, declaration, 'type');
    if (declaration && aliased && state.syntax.is(aliased, 'TypeLiteral')) {
      const aliasArgumentDescriptors = (semantics.aliasOf(type)?.typeArguments ?? [])
        .map((argument) => describeType(semantics, argument, depth + 1, false, state).descriptor);
      return namedFromSymbol(semantics, alias, aliasArgumentDescriptors, state);
    }
  }

  return anonymousObject();
}
