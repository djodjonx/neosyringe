import * as path from 'node:path';
import type * as ts from 'typescript';
import type { Syntax } from '../../compiler';
import { TSContext } from '../../TSContext';
import { NeoTokenError } from '../errors/NeoTokenError';
import { relativeToRoot } from './projectRelative';
import { child, parent, textOfName } from './syntaxReads';
import {
  claimPackageCopy,
  locatePackage,
  publishedNamedParts,
  type ManifestCache,
  type PackageCopies,
  type PublishedTokenRef,
} from './tokensManifest';

/**
 * Version of the canonical token descriptor.
 * It is the first field of every serialized descriptor (`v1|...`), so a later
 * change of identity stays distinct from a hash collision.
 */
export const TOKEN_DESCRIPTOR_SCHEMA = 'v1';

const MAX_DEPTH = 32;

const SKIPPED_SYMBOL_NAMES = new Set(['__type', '__brand', 'InterfaceToken']);

let cachedPrimitiveFlags: ReadonlyArray<readonly [ts.TypeFlags, string]> | undefined;

/** Built on the first call. Loading this module reads nothing from the TypeScript namespace. */
function primitiveFlags(): ReadonlyArray<readonly [ts.TypeFlags, string]> {
  const cached = cachedPrimitiveFlags;
  if (cached !== undefined) return cached;
  const flags: ReadonlyArray<readonly [ts.TypeFlags, string]> = [
    [TSContext.ts.TypeFlags.String, 'string'],
    [TSContext.ts.TypeFlags.Number, 'number'],
    [TSContext.ts.TypeFlags.BigInt, 'bigint'],
    [TSContext.ts.TypeFlags.Boolean, 'boolean'],
    [TSContext.ts.TypeFlags.Void, 'void'],
    [TSContext.ts.TypeFlags.Undefined, 'undefined'],
    [TSContext.ts.TypeFlags.Null, 'null'],
    [TSContext.ts.TypeFlags.Never, 'never'],
    [TSContext.ts.TypeFlags.ESSymbol, 'symbol'],
    [TSContext.ts.TypeFlags.NonPrimitive, 'object'],
  ];
  cachedPrimitiveFlags = flags;
  return flags;
}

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
 * Canonical text for `type`, built before any hash and before any registry write.
 * An unsupported form throws {@link NeoTokenError} here, not a marker string.
 */
export function canonicalDescriptor(checker: ts.TypeChecker, type: ts.Type, root: string): string {
  return canonicalDescriptorWith(TSContext.syntax(), checker, type, root);
}

/** `canonicalDescriptor`, reading the tree through `syntax`. */
export function canonicalDescriptorWith(syntax: Syntax, checker: ts.TypeChecker, type: ts.Type, root: string): string {
  return canonicalPartsWith(syntax, checker, type, { root }).descriptor;
}

/** The options of a walk, and the syntax it reads declarations through. */
interface CanonicalState extends CanonicalOptions {
  syntax: Syntax;
}

/** Declaration name plus the canonical descriptor. */
export function canonicalParts(checker: ts.TypeChecker, type: ts.Type, options: CanonicalOptions): CanonicalParts {
  return canonicalPartsWith(TSContext.syntax(), checker, type, options);
}

/** `canonicalParts`, reading the tree through `syntax`. */
export function canonicalPartsWith(
  syntax: Syntax,
  checker: ts.TypeChecker,
  type: ts.Type,
  options: CanonicalOptions,
): CanonicalParts {
  return describeType(checker, type, 0, options.valueClass === true, { ...options, syntax });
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

function isDefaultLib(fileName: string): boolean {
  const base = path.posix.basename(fileName);
  if (!/^lib\..+\.d\.ts$/i.test(base)) return false;
  const libFile = TSContext.ts.getDefaultLibFilePath({}).replace(/\\/g, '/');
  const libDir = path.posix.dirname(libFile);
  return fileName.startsWith(`${libDir}/`) || fileName.includes('/typescript/lib/');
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

/** Project-relative POSIX origin shared by token identity and container identity. */
export function declarationOrigin(fileName: string, root: string): string {
  const normalized = fileName.replace(/\\/g, '/');
  if (isDefaultLib(normalized)) return `lib/${path.posix.basename(normalized)}`;
  const packaged = packageOrigin(normalized);
  if (packaged) return packaged;
  const normalizedRelative = relativeToRoot(root, fileName).split(path.sep).join('/');
  return normalizedRelative;
}

function resolveAlias(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Symbol {
  let current = symbol;
  for (let hop = 0; hop < MAX_DEPTH; hop += 1) {
    if ((current.flags & TSContext.ts.SymbolFlags.Alias) === 0) return current;
    const next = checker.getAliasedSymbol(current);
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

/** Smallest normalised origin, then source position. Program file order is not identity. */
function canonicalDeclaration(syntax: Syntax, symbol: ts.Symbol, root: string): ts.Declaration {
  const declarations = symbol.declarations ?? [];
  const real = declarations.filter((declaration) => !isImportLike(syntax, declaration));
  const pool = real.length > 0 ? real : declarations.slice();
  if (pool.length === 0) return unsupported('anonymous-object');
  return pool.slice().sort((left, right) => {
    const order = declarationOrigin(syntax.fileNameOf(syntax.sourceFileOf(left)), root)
      .localeCompare(declarationOrigin(syntax.fileNameOf(syntax.sourceFileOf(right)), root));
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
  checker: ts.TypeChecker,
  symbol: ts.Symbol,
  argumentDescriptors: readonly string[],
  state: CanonicalState,
): CanonicalParts {
  const { syntax } = state;
  const resolved = resolveAlias(checker, symbol);
  const declaration = canonicalDeclaration(syntax, resolved, state.root);
  if (isFunctionOrBlockLocal(syntax, declaration)) return unsupported('local-declaration');
  // packages/core/src/analyzer/shared/tokenDescriptor.ts:175 does not walk a ClassExpression.
  if (syntax.is(declaration, 'ClassExpression')) return unsupported('class-expression');
  const fileName = syntax.fileNameOf(syntax.sourceFileOf(declaration));
  const library = isDefaultLib(fileName.replace(/\\/g, '/'));
  if (!library) {
    const published = publishedNamedParts(
      checker,
      declaration,
      resolved,
      argumentDescriptors.length,
      fileName,
      { syntax, root: state.root, cache: state.manifestCache },
    );
    if (published) {
      return {
        name: resolved.getName(),
        descriptor: published.descriptor,
        published: published.published,
      };
    }
  }
  const declName = qualifiedDeclarationName(syntax, declaration, resolved.getName());
  const origin = declarationOrigin(fileName, state.root);
  if (!library) {
    const located = locatePackage(fileName);
    if (located && state.packageCopies) claimPackageCopy(state.packageCopies, located, origin, declName);
  }
  const argBody = argumentDescriptors.length === 0 ? '' : pack(argumentDescriptors);
  const descriptor = `${TOKEN_DESCRIPTOR_SCHEMA}|named|${escapeToken(origin)}|${escapeToken(declName)}|${argBody}`;
  return { name: resolved.getName(), descriptor };
}

function valueClassSymbol(checker: ts.TypeChecker, type: ts.Type): ts.Symbol {
  const signatures = type.getConstructSignatures();
  const instance = signatures.length > 0 ? signatures[0].getReturnType() : type;
  const symbol = instance.getSymbol() ?? instance.aliasSymbol;
  if (!symbol) return unsupported('anonymous-object');
  return resolveAlias(checker, symbol);
}

function referenceArguments(checker: ts.TypeChecker, type: ts.Type): readonly ts.Type[] {
  const reference = type as ts.TypeReference;
  if (reference.target) return checker.getTypeArguments(reference);
  if (type.aliasTypeArguments && type.aliasTypeArguments.length > 0) return type.aliasTypeArguments;
  return [];
}

function primitiveName(type: ts.Type): string | undefined {
  const intrinsic = (type as ts.Type & { intrinsicName?: string }).intrinsicName;
  if (
    intrinsic === 'string' || intrinsic === 'number' || intrinsic === 'bigint'
    || intrinsic === 'boolean' || intrinsic === 'void' || intrinsic === 'undefined'
    || intrinsic === 'null' || intrinsic === 'never' || intrinsic === 'symbol'
    || intrinsic === 'object'
  ) {
    return intrinsic;
  }
  for (const [flag, name] of primitiveFlags()) {
    if ((type.flags & flag) !== 0) return name;
  }
  return undefined;
}

function literalParts(type: ts.Type): CanonicalParts | undefined {
  if (type.isStringLiteral()) {
    return {
      name: 'Literal',
      descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|lit|string|${escapeToken(type.value)}`,
    };
  }
  if (type.isNumberLiteral()) {
    const value = String((type as ts.NumberLiteralType).value);
    return {
      name: 'Literal',
      descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|lit|number|${escapeToken(value)}`,
    };
  }
  if ((type.flags & TSContext.ts.TypeFlags.BigIntLiteral) !== 0) {
    const value = (type as ts.BigIntLiteralType).value;
    const text = `${value.negative ? '-' : ''}${value.base10Value}`;
    return {
      name: 'Literal',
      descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|lit|bigint|${escapeToken(text)}`,
    };
  }
  if ((type.flags & TSContext.ts.TypeFlags.BooleanLiteral) !== 0) {
    const intrinsic = (type as ts.Type & { intrinsicName?: string }).intrinsicName ?? 'true';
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

function tupleMarks(type: ts.Type): { marks: string[]; readonlyForm: boolean } {
  const target = (type as ts.TupleTypeReference).target;
  const required = TSContext.ts.ElementFlags.Required;
  const marks = (target?.elementFlags ?? []).map((flag) => (flag === required ? '' : String(flag)));
  return { marks, readonlyForm: target?.readonly === true };
}

function arrayMarks(type: ts.Type): { marks: string[]; readonlyForm: boolean } {
  const target = (type as ts.TypeReference).target;
  const name = type.getSymbol()?.getName() ?? target?.getSymbol()?.getName();
  return { marks: [], readonlyForm: name === 'ReadonlyArray' };
}

/** TypeScript's own names (`__object`, `__function`, `__class`). `__type` stays skippable so a named alias of a type literal can still be recovered. */
function isStructuralAnonymousSymbol(symbol: ts.Symbol): boolean {
  const name = symbol.getName();
  if (name === TSContext.ts.InternalSymbolName.Type || !name.startsWith('__')) return false;
  return (Object.values(TSContext.ts.InternalSymbolName) as readonly string[]).includes(name);
}

function describeType(
  checker: ts.TypeChecker,
  type: ts.Type,
  depth: number,
  valueClass: boolean,
  state: CanonicalState,
): CanonicalParts {
  if (depth > MAX_DEPTH) return unsupported('alias-cycle');
  if (valueClass) return namedFromSymbol(checker, valueClassSymbol(checker, type), [], state);
  if ((type.flags & TSContext.ts.TypeFlags.Any) !== 0) return unsupported('any');
  if ((type.flags & TSContext.ts.TypeFlags.Unknown) !== 0) return unsupported('unknown');
  if ((type.flags & TSContext.ts.TypeFlags.TypeParameter) !== 0) return unsupported('unbound-type-parameter');
  if ((type.flags & TSContext.ts.TypeFlags.Conditional) !== 0) return unsupported('conditional');
  if ((type.flags & TSContext.ts.TypeFlags.Substitution) !== 0) {
    return describeType(checker, (type as ts.SubstitutionType).baseType, depth + 1, false, state);
  }

  const enumSymbol = type.getSymbol();
  if (enumSymbol && (enumSymbol.flags & (TSContext.ts.SymbolFlags.Enum | TSContext.ts.SymbolFlags.EnumMember)) !== 0) {
    return namedFromSymbol(checker, enumSymbol, [], state);
  }

  const literal = literalParts(type);
  if (literal) return literal;

  const primitive = primitiveName(type);
  if (primitive) {
    return { name: primitive, descriptor: `${TOKEN_DESCRIPTOR_SCHEMA}|prim|${primitive}` };
  }

  if (type.isUnion()) {
    const unionMembers = type.types.map((part) => describeType(checker, part, depth + 1, false, state).descriptor);
    unionMembers.sort();
    return { name: 'Union', descriptor: composite('union', unionMembers) };
  }
  if ((type.flags & TSContext.ts.TypeFlags.Intersection) !== 0) return unsupported('intersection');
  if ((type.flags & (TSContext.ts.TypeFlags.Index | TSContext.ts.TypeFlags.IndexedAccess)) !== 0) {
    return unsupported('indexed-access');
  }
  if ((type.flags & (TSContext.ts.TypeFlags.TemplateLiteral | TSContext.ts.TypeFlags.StringMapping)) !== 0) {
    return unsupported('template-literal');
  }

  if (checker.isTupleType(type)) {
    const parts = checker.getTypeArguments(type as ts.TypeReference)
      .map((part) => describeType(checker, part, depth + 1, false, state).descriptor);
    const shape = tupleMarks(type);
    return { name: 'Tuple', descriptor: sequenceDescriptor('tuple', parts, shape.marks, shape.readonlyForm) };
  }
  if (checker.isArrayType(type)) {
    const inner = checker.getTypeArguments(type as ts.TypeReference)[0];
    if (!inner) return anonymousObject();
    const element = describeType(checker, inner, depth + 1, false, state);
    const shape = arrayMarks(type);
    return { name: 'Array', descriptor: sequenceDescriptor('array', [element.descriptor], shape.marks, shape.readonlyForm) };
  }

  const symbol = type.getSymbol();
  if (symbol && isStructuralAnonymousSymbol(symbol)) return unsupported('anonymous-object');
  if (symbol && !SKIPPED_SYMBOL_NAMES.has(symbol.getName())) {
    const argumentTypes = referenceArguments(checker, type);
    const argumentDescriptors = argumentTypes.map((argument) => describeType(checker, argument, depth + 1, false, state).descriptor);
    return namedFromSymbol(checker, symbol, argumentDescriptors, state);
  }

  if (type.aliasSymbol) {
    const alias = resolveAlias(checker, type.aliasSymbol);
    const declaration = alias.declarations?.find((node): node is ts.TypeAliasDeclaration =>
      state.syntax.is(node, 'TypeAliasDeclaration'));
    const aliased = declaration && child(state.syntax, declaration, 'type');
    if (declaration && aliased && state.syntax.is(aliased, 'TypeLiteral')) {
      const aliasArgumentDescriptors = (type.aliasTypeArguments ?? [])
        .map((argument) => describeType(checker, argument, depth + 1, false, state).descriptor);
      return namedFromSymbol(checker, alias, aliasArgumentDescriptors, state);
    }
  }

  return anonymousObject();
}
