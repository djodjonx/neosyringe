import type { NodeRef, Syntax } from '../../compiler';
import { child, children } from './syntaxReads';

/**
 * The names a `useInterface<T>()` or a `useProperty` call writes: the ones its token is made of. Only the tree is read here;
 * `unresolvedImports.ts` follows them to their imports.
 */

export type TokenMarker = 'useInterface' | 'useProperty';

/** A type of members: what they name is no part of the identity of the type that holds them. */
const MEMBER_TYPES = ['TypeLiteral', 'FunctionType', 'ConstructorType', 'MappedType'] as const;

/** `A.B` in a type, `A.B` in a value. */
const isDotted = (syntax: Syntax, node: NodeRef): boolean => syntax.is(node, 'QualifiedName') || syntax.is(node, 'PropertyAccessExpression');

/** What `A.B` is read from: `A`. */
const leftOf = (syntax: Syntax, dotted: NodeRef): NodeRef | undefined =>
  child(syntax, dotted, syntax.is(dotted, 'QualifiedName') ? 'left' : 'expression');

/** What `A.B` asks for: `B`. */
const rightOf = (syntax: Syntax, dotted: NodeRef): NodeRef | undefined =>
  child(syntax, dotted, syntax.is(dotted, 'QualifiedName') ? 'right' : 'name');

/** The name that is looked up: `B` of `A.B`, an identifier itself, nothing for any other expression. */
function lastName(syntax: Syntax, node: NodeRef | undefined): NodeRef | undefined {
  if (node === undefined) return undefined;
  if (isDotted(syntax, node)) return rightOf(syntax, node);
  return syntax.is(node, 'Identifier') ? node : undefined;
}

/** The role of the name a type writes, for the types that write one. */
function nameRoleOf(syntax: Syntax, type: NodeRef): 'typeName' | 'qualifier' | 'exprName' | undefined {
  if (syntax.is(type, 'TypeReference')) return 'typeName';
  if (syntax.is(type, 'ImportType')) return 'qualifier';
  return syntax.is(type, 'TypeQuery') ? 'exprName' : undefined;
}

/** The names a type is written with, its type arguments included. */
export function typeNames(syntax: Syntax, type: NodeRef, into: NodeRef[]): void {
  if (MEMBER_TYPES.some((kind) => syntax.is(type, kind))) return;
  const role = nameRoleOf(syntax, type);
  if (role === undefined) {
    syntax.forEachChild(type, (next) => typeNames(syntax, next, into));
    return;
  }
  const name = lastName(syntax, child(syntax, type, role));
  if (name !== undefined) into.push(name);
  for (const argument of children(syntax, type, 'typeArguments')) typeNames(syntax, argument, into);
}

/** The names of one token call: of the type of `useInterface<T>()`, of the class of `useProperty(Class, 'name')`. */
export function tokenNames(syntax: Syntax, call: NodeRef, marker: TokenMarker): NodeRef[] {
  const names: NodeRef[] = [];
  if (marker === 'useInterface') {
    const [type] = children(syntax, call, 'typeArguments');
    if (type !== undefined) typeNames(syntax, type, names);
    return names;
  }
  const name = lastName(syntax, children(syntax, call, 'arguments')[0]);
  return name === undefined ? [] : [name];
}

/** Where a name after a dot is looked up: in what stands before the dot, or in the module of an `import('...')` type. */
export function ownerOf(syntax: Syntax, name: NodeRef): { readonly left: NodeRef } | { readonly module: NodeRef } | undefined {
  const parent = syntax.parentOf(name);
  if (parent === undefined) return undefined;
  if (syntax.is(parent, 'ImportType')) {
    const argument = child(syntax, parent, 'argument');
    const literal = argument === undefined ? undefined : child(syntax, argument, 'literal');
    return literal === undefined ? undefined : { module: literal };
  }
  if (!isDotted(syntax, parent) || rightOf(syntax, parent) !== name) return undefined;
  const left = lastName(syntax, leftOf(syntax, parent));
  return left === undefined ? undefined : { left };
}

/** The local names the imports of a file bind. */
function importedNames(syntax: Syntax, root: NodeRef): Set<string> {
  const names = new Set<string>();
  const collect = (node: NodeRef): void => {
    const binds = syntax.is(node, 'ImportClause') || syntax.is(node, 'NamespaceImport') || syntax.is(node, 'ImportSpecifier')
      || syntax.is(node, 'ImportEqualsDeclaration');
    const name = binds ? child(syntax, node, 'name') : undefined;
    if (name !== undefined) names.add(syntax.textOf(name));
    syntax.forEachChild(node, collect);
  };
  for (const statement of children(syntax, root, 'statements')) {
    if (syntax.is(statement, 'ImportDeclaration') || syntax.is(statement, 'ImportEqualsDeclaration')) collect(statement);
  }
  return names;
}

/** Whether a name is read from an import: its first part is one, or it is asked of an `import('...')` type. */
function isImported(syntax: Syntax, name: NodeRef, imported: ReadonlySet<string>): boolean {
  let top: NodeRef = name;
  for (let next = syntax.parentOf(top); next !== undefined && isDotted(syntax, next); next = syntax.parentOf(top)) top = next;
  const above = syntax.parentOf(top);
  if (above !== undefined && syntax.is(above, 'ImportType')) return true;
  let head: NodeRef | undefined = top;
  while (head !== undefined && isDotted(syntax, head)) head = leftOf(syntax, head);
  return head !== undefined && imported.has(syntax.textOf(head));
}

/** The names a node writes where a token can be made of them: type arguments, a type alias, the class of a property. */
function writtenNames(syntax: Syntax, node: NodeRef, into: NodeRef[]): void {
  if (syntax.is(node, 'TypeAliasDeclaration')) {
    const type = child(syntax, node, 'type');
    if (type !== undefined) typeNames(syntax, type, into);
  }
  if (!syntax.is(node, 'CallExpression')) return;
  for (const type of children(syntax, node, 'typeArguments')) typeNames(syntax, type, into);
  const [owner, property, ...more] = children(syntax, node, 'arguments');
  if (property === undefined || more.length > 0 || !syntax.is(property, 'StringLiteral')) return;
  const name = lastName(syntax, owner);
  if (name !== undefined) into.push(name);
}

/**
 * The names of a file whose type says whether a token call of the program can be over a broken import: a name read from an
 * import that stands for no type is typed `any`. They are told from the tree alone, so that one request types them all.
 */
export function candidateNames(syntax: Syntax, root: NodeRef): NodeRef[] {
  const names: NodeRef[] = [];
  const visit = (node: NodeRef): void => {
    writtenNames(syntax, node, names);
    syntax.forEachChild(node, visit);
  };
  visit(root);
  if (names.length === 0) return names;
  const imported = importedNames(syntax, root);
  return names.filter((name) => isImported(syntax, name, imported));
}

/** What the imports and exports of a program say of its names: those bound as a type only, and those bound under another name. */
interface Bound {
  readonly typeOnly: Set<string>;
  readonly renamed: [from: string, to: string][];
  /** `export type * from`: any name may come from it. */
  everything: boolean;
}

/** `name`, bound from `from`. */
function bind(syntax: Syntax, bound: Bound, name: NodeRef | undefined, typeOnly: boolean, from?: string): void {
  if (name === undefined) return;
  const text = syntax.textOf(name);
  if (typeOnly) bound.typeOnly.add(text);
  if (from !== undefined && from !== text) bound.renamed.push([from, text]);
}

/** The names of `{ a, type b as c }`, of an import or of an export. */
function boundByElements(syntax: Syntax, list: NodeRef, typeOnly: boolean, bound: Bound): void {
  for (const element of children(syntax, list, 'elements')) {
    const name = child(syntax, element, 'name');
    const asked = child(syntax, element, 'propertyName') ?? name;
    bind(syntax, bound, name, typeOnly || syntax.hasFact(element, 'isTypeOnly'), asked && syntax.textOf(asked));
  }
}

function boundByImport(syntax: Syntax, statement: NodeRef, bound: Bound): void {
  const clause = child(syntax, statement, 'importClause');
  if (clause === undefined) return;
  const typeOnly = syntax.hasFact(clause, 'isTypeOnly');
  bind(syntax, bound, child(syntax, clause, 'name'), typeOnly, 'default');
  const named = child(syntax, clause, 'namedBindings');
  if (named === undefined) return;
  if (syntax.is(named, 'NamedImports')) boundByElements(syntax, named, typeOnly, bound);
  else bind(syntax, bound, child(syntax, named, 'name'), typeOnly);
}

function boundByExport(syntax: Syntax, statement: NodeRef, bound: Bound): void {
  const typeOnly = syntax.hasFact(statement, 'isTypeOnly');
  const clause = child(syntax, statement, 'exportClause');
  if (clause === undefined) bound.everything ||= typeOnly;
  else if (syntax.is(clause, 'NamedExports')) boundByElements(syntax, clause, typeOnly, bound);
  else bind(syntax, bound, child(syntax, clause, 'name'), typeOnly);
}

function boundBy(syntax: Syntax, node: NodeRef, bound: Bound): void {
  if (syntax.is(node, 'ImportDeclaration')) boundByImport(syntax, node, bound);
  else if (syntax.is(node, 'ExportDeclaration')) boundByExport(syntax, node, bound);
  else if (syntax.is(node, 'ImportEqualsDeclaration')) bind(syntax, bound, child(syntax, node, 'name'), syntax.hasFact(node, 'isTypeOnly'), 'export=');
  else if (syntax.is(node, 'ExportAssignment')) {
    // `export default A` and `export = A`: the importer asks for them under these names.
    const value = child(syntax, node, 'expression');
    if (value !== undefined && syntax.is(value, 'Identifier')) bound.renamed.push([syntax.textOf(value), 'default'], [syntax.textOf(value), 'export=']);
  } else if (syntax.is(node, 'SourceFile') || syntax.is(node, 'ModuleDeclaration') || syntax.is(node, 'ModuleBlock')) {
    syntax.forEachChild(node, (next) => boundBy(syntax, next, bound));
  }
}

/**
 * Whether a name can be bound as a type only somewhere in a program of these files, under this name or one it is renamed to.
 * Only the tree is read: a name that cannot needs no request to the compiler.
 */
export function typeOnlyReach(syntax: Syntax, roots: readonly NodeRef[]): (name: string) => boolean {
  const bound: Bound = { typeOnly: new Set(), renamed: [], everything: false };
  for (const root of roots) boundBy(syntax, root, bound);
  if (bound.everything) return () => true;
  for (let size = -1; size !== bound.typeOnly.size;) {
    size = bound.typeOnly.size;
    for (const [from, to] of bound.renamed) if (bound.typeOnly.has(from)) bound.typeOnly.add(to);
  }
  return (name) => bound.typeOnly.has(name);
}

/** Every name an expression writes: identifiers, and the strings that name a member (`T['A']`). */
export function writesName(syntax: Syntax, node: NodeRef, wanted: (name: string) => boolean): boolean {
  if (syntax.is(node, 'Identifier')) return wanted(syntax.textOf(node));
  if (syntax.is(node, 'StringLiteral')) return wanted(syntax.literalTextOf(node) ?? '');
  let found = false;
  syntax.forEachChild(node, (next) => {
    found ||= writesName(syntax, next, wanted);
  });
  return found;
}
