import type { CompilerBinding, ParsedFile, ResolvedProject, SourceFiles } from '@djodjonx/neosyringe-core/context';
import { bindingOf } from './compilerBinding';

type Syntax = ParsedFile['syntax'];
type Node = ParsedFile['root'];

const MARKER_NAMES: ReadonlySet<string> = new Set([
  'defineBuilderConfig',
  'definePartialConfig',
  'declareContainerTokens',
  'useInterface',
  'useProperty',
]);

const NEO_SYRINGE_SPECIFIER = '@djodjonx/neosyringe';

/** The statements of a parsed file. */
function statementsOf(source: ParsedFile): readonly Node[] {
  return source.syntax.childrenOf(source.root, 'statements');
}

function fileNameOf(source: ParsedFile): string {
  return source.syntax.fileNameOf(source.syntax.sourceFileOf(source.root));
}

function nameText(syntax: Syntax, node: Node | undefined): string | undefined {
  return node === undefined ? undefined : syntax.literalTextOf(node);
}

/**
 * Returns true if the source might contain a NeoSyringe marker.
 * A value import, an import-equals, or a call whose root is one of the five
 * marker names is enough. Type-only imports, comments and string literals are not.
 * A text is parsed with `binding.parseFile`, the installed compiler's when none is given.
 */
export function hasNeoSyringeMarkers(input: string | ParsedFile, binding?: CompilerBinding): boolean {
  const { syntax, root } = typeof input === 'string' ? (binding ?? bindingOf()).parseFile('marker-filter.ts', input) : input;
  let found = false;
  const imported = new Set<string>();

  const bind = (name: Node | undefined): void => {
    const text = nameText(syntax, name);
    if (text !== undefined) imported.add(text);
  };

  const importDeclaration = (node: Node): void => {
    const clause = syntax.childOf(node, 'importClause');
    if (!clause || syntax.hasFact(clause, 'isTypeOnly')) return;
    bind(syntax.childOf(clause, 'name'));
    const named = syntax.childOf(clause, 'namedBindings');
    if (named && syntax.is(named, 'NamespaceImport')) bind(syntax.childOf(named, 'name'));
    if (named && syntax.is(named, 'NamedImports')) {
      for (const element of syntax.childrenOf(named, 'elements')) {
        if (!syntax.hasFact(element, 'isTypeOnly')) bind(syntax.childOf(element, 'name'));
      }
    }
    if (imported.size > 0) found = true;
  };

  const visit = (node: Node): void => {
    if (found) return;
    if (syntax.is(node, 'ImportDeclaration')) {
      importDeclaration(node);
      return;
    }
    if (syntax.is(node, 'ImportEqualsDeclaration')) {
      bind(syntax.childOf(node, 'name'));
      found = true;
      return;
    }
    if (syntax.is(node, 'CallExpression')) {
      const callee = nameText(syntax, calleeRoot(syntax, syntax.childOf(node, 'expression')));
      if (callee !== undefined && (MARKER_NAMES.has(callee) || imported.has(callee))) {
        found = true;
        return;
      }
    }
    syntax.forEachChild(node, visit);
  };

  visit(root);
  return found;
}

type NamedBinding = { kind: 'named'; specifier: string; imported: string };
type NamespaceBinding = { kind: 'namespace'; specifier: string };
type Binding = NamedBinding | NamespaceBinding;

function calleeRoot(syntax: Syntax, expression: Node | undefined): Node | undefined {
  if (expression === undefined) return undefined;
  if (syntax.is(expression, 'Identifier')) return expression;
  if (syntax.is(expression, 'PropertyAccessExpression') || syntax.is(expression, 'ElementAccessExpression') || syntax.is(expression, 'ParenthesizedExpression')) {
    return calleeRoot(syntax, syntax.childOf(expression, 'expression'));
  }
  return undefined;
}

/** The text of a string literal node. */
function stringOf(syntax: Syntax, node: Node | undefined): string | undefined {
  return node !== undefined && syntax.is(node, 'StringLiteral') ? syntax.literalTextOf(node) : undefined;
}

/** The module of `import a = require('x')`: the string inside the one child the port has no kind for. */
function requiredModule(syntax: Syntax, statement: Node): string | undefined {
  let specifier: string | undefined;
  syntax.forEachChild(statement, (child) => {
    if (syntax.kindOf(child) !== 'Other') return;
    syntax.forEachChild(child, (inner) => {
      specifier = stringOf(syntax, inner) ?? specifier;
    });
  });
  return specifier;
}

/** The name an import specifier or an export specifier points at: its `propertyName` when that is an identifier, its name otherwise. */
function originalName(syntax: Syntax, element: Node): string | undefined {
  const property = syntax.childOf(element, 'propertyName');
  return nameText(syntax, property !== undefined && syntax.is(property, 'Identifier') ? property : syntax.childOf(element, 'name'));
}

function namedBindingsOf(source: ParsedFile, statement: Node, bindings: Map<string, Binding>): void {
  const { syntax } = source;
  const clause = syntax.childOf(statement, 'importClause');
  const specifier = stringOf(syntax, syntax.childOf(statement, 'moduleSpecifier'));
  if (!clause || syntax.hasFact(clause, 'isTypeOnly') || specifier === undefined) return;
  const defaultName = nameText(syntax, syntax.childOf(clause, 'name'));
  if (defaultName !== undefined) bindings.set(defaultName, { kind: 'named', specifier, imported: 'default' });
  const named = syntax.childOf(clause, 'namedBindings');
  const namespaceName = named && syntax.is(named, 'NamespaceImport') ? nameText(syntax, syntax.childOf(named, 'name')) : undefined;
  if (namespaceName !== undefined) bindings.set(namespaceName, { kind: 'namespace', specifier });
  if (!named || !syntax.is(named, 'NamedImports')) return;
  for (const element of syntax.childrenOf(named, 'elements')) {
    const local = nameText(syntax, syntax.childOf(element, 'name'));
    const imported = originalName(syntax, element);
    if (syntax.hasFact(element, 'isTypeOnly') || local === undefined || imported === undefined) continue;
    bindings.set(local, { kind: 'named', specifier, imported });
  }
}

function collectBindings(source: ParsedFile): Map<string, Binding> {
  const { syntax } = source;
  const bindings = new Map<string, Binding>();
  for (const statement of statementsOf(source)) {
    if (syntax.is(statement, 'ImportDeclaration')) namedBindingsOf(source, statement, bindings);
    if (syntax.is(statement, 'ImportEqualsDeclaration')) {
      const specifier = requiredModule(syntax, statement);
      const local = nameText(syntax, syntax.childOf(statement, 'name'));
      if (specifier !== undefined && local !== undefined) bindings.set(local, { kind: 'namespace', specifier });
    }
  }
  return bindings;
}

/** What a followed import is read with: the binding, the files it reads, the project that resolves its modules, and what it keeps. */
interface Reach {
  binding: CompilerBinding;
  files: SourceFiles;
  project: Pick<ResolvedProject, 'options'>;
  cache: Map<string, ParsedFile | null>;
  seen: Set<string>;
  memo?: FilterMemo;
}

function resolveFile(reach: Reach, specifier: string, from: string): string | undefined {
  return reach.binding.resolveModule(specifier, from, reach.project, reach.files);
}

interface FilterMemoEntry {
  text: string;
  source: ParsedFile;
  /** Export names, built the first time a lookup asks. */
  exports?: Set<string>;
}

/** Parses of modules the import filter followed. Without one, each call keeps its own map. */
export interface FilterMemo {
  entries: Map<string, FilterMemoEntry | null>;
  /** Once per parse. A text that did not change is not a parse. */
  onParse?: () => void;
}

function loadFile(reach: Reach, fileName: string): ParsedFile | undefined {
  const { memo, cache, files, binding } = reach;
  if (!memo) {
    const cached = cache.get(fileName);
    if (cached !== undefined) return cached ?? undefined;
    const text = files.read(fileName);
    const source = text === undefined ? null : binding.parseFile(fileName, text);
    cache.set(fileName, source);
    return source ?? undefined;
  }
  const text = files.read(fileName);
  const known = memo.entries.get(fileName);
  if (text === undefined) {
    memo.entries.set(fileName, null);
    return undefined;
  }
  if (known && known.text === text) return known.source;
  const source = binding.parseFile(fileName, text);
  memo.entries.set(fileName, { text, source });
  memo.onParse?.();
  return source;
}

function reachedExportNames(source: ParsedFile, memo: FilterMemo | undefined): Set<string> {
  if (!memo) return localExportNames(source);
  const known = memo.entries.get(fileNameOf(source));
  if (!known) return localExportNames(source);
  if (!known.exports) known.exports = localExportNames(known.source);
  return known.exports;
}

/** The names of the variables of a `var` statement. */
function declaredNames(syntax: Syntax, statement: Node): string[] {
  const names: string[] = [];
  syntax.forEachChild(statement, (list) => {
    if (!syntax.is(list, 'VariableDeclarationList')) return;
    syntax.forEachChild(list, (declaration) => {
      const name = syntax.childOf(declaration, 'name');
      if (name !== undefined && syntax.is(name, 'Identifier')) names.push(syntax.literalTextOf(name) ?? '');
    });
  });
  return names;
}

function localExportNames(source: ParsedFile): Set<string> {
  const { syntax } = source;
  const names = new Set<string>();
  for (const statement of statementsOf(source)) {
    if (!syntax.hasModifier(statement, 'export')) continue;
    if (syntax.is(statement, 'FunctionDeclaration') || syntax.is(statement, 'ClassDeclaration')) {
      const name = nameText(syntax, syntax.childOf(statement, 'name'));
      if (name !== undefined) names.add(name);
    }
    if (syntax.is(statement, 'VariableStatement')) {
      for (const name of declaredNames(syntax, statement)) names.add(name);
    }
  }
  return names;
}

function importBinding(source: ParsedFile, localName: string): NamedBinding | NamespaceBinding | undefined {
  return collectBindings(source).get(localName);
}

/** True when a binding of this file leads to NeoSyringe: a namespace is followed whole, a named import by its name. */
function bindingReaches(reach: Reach, binding: Binding, from: string): boolean {
  return binding.kind === 'namespace'
    ? namespaceReaches(reach, binding.specifier, from)
    : namedReaches(reach, binding.specifier, binding.imported, from);
}

/**
 * Follows `export default <identifier>` when that name is an import.
 * `export =` is not a marker. A property access is not a marker.
 * A name with no import is a local value.
 */
function exportAssignmentReaches(reach: Reach, source: ParsedFile): boolean {
  const { syntax } = source;
  for (const statement of statementsOf(source)) {
    if (!syntax.is(statement, 'ExportAssignment') || syntax.hasFact(statement, 'isExportEquals')) continue;
    const expression = syntax.childOf(statement, 'expression');
    if (expression === undefined || !syntax.is(expression, 'Identifier')) continue;
    const binding = importBinding(source, syntax.literalTextOf(expression) ?? '');
    if (binding && bindingReaches(reach, binding, fileNameOf(source))) return true;
  }
  return false;
}

/** One `export { a as b } from 'x'` or `export { a as b }` element that exports `imported`: where it leads. */
function exportedElementReaches(reach: Reach, source: ParsedFile, specifier: string | undefined, element: Node): boolean {
  const original = originalName(source.syntax, element);
  if (original === undefined) return false;
  const from = fileNameOf(source);
  if (specifier) return namedReaches(reach, specifier, original, from);
  const binding = importBinding(source, original);
  return binding !== undefined && bindingReaches(reach, binding, from);
}

/**
 * Follows a named export to `@djodjonx/neosyringe`.
 * A local exported value stops the walk. A module these compiler options
 * cannot read is not a marker: the program would not see it either.
 * The package specifier is matched before resolution.
 * The name `default` also follows `export default` of an import.
 */
function namedReaches(reach: Reach, specifier: string, imported: string, from: string): boolean {
  if (specifier === NEO_SYRINGE_SPECIFIER) return MARKER_NAMES.has(imported);
  const resolved = resolveFile(reach, specifier, from);
  if (!resolved) return false;
  const key = `${resolved}\n${imported}`;
  if (reach.seen.has(key)) return false;
  reach.seen.add(key);
  const source = loadFile(reach, resolved);
  if (!source) return false;
  if (reachedExportNames(source, reach.memo).has(imported)) return false;
  if (imported === 'default' && exportAssignmentReaches(reach, source)) return true;
  const { syntax } = source;
  const fileName = fileNameOf(source);
  for (const statement of statementsOf(source)) {
    if (!syntax.is(statement, 'ExportDeclaration')) continue;
    const spec = stringOf(syntax, syntax.childOf(statement, 'moduleSpecifier'));
    const clause = syntax.childOf(statement, 'exportClause');
    if (!clause) {
      if (spec && namedReaches(reach, spec, imported, fileName)) return true;
      continue;
    }
    if (syntax.is(clause, 'NamespaceExport')) {
      if (!spec || nameText(syntax, syntax.childOf(clause, 'name')) !== imported) continue;
      if (spec === NEO_SYRINGE_SPECIFIER || namespaceReaches(reach, spec, fileName)) return true;
      continue;
    }
    if (!syntax.is(clause, 'NamedExports')) continue;
    for (const element of syntax.childrenOf(clause, 'elements')) {
      if (nameText(syntax, syntax.childOf(element, 'name')) !== imported) continue;
      if (exportedElementReaches(reach, source, spec, element)) return true;
    }
  }
  return false;
}

/**
 * Follows a namespace import to `@djodjonx/neosyringe`.
 * `export *`, `export * as`, named re-exports and `export default` of an import all count.
 * A local value or another package does not. A module these options
 * cannot read is not a marker.
 */
function namespaceReaches(reach: Reach, specifier: string, from: string): boolean {
  if (specifier === NEO_SYRINGE_SPECIFIER) return true;
  const resolved = resolveFile(reach, specifier, from);
  if (!resolved) return false;
  const key = `${resolved}\n*`;
  if (reach.seen.has(key)) return false;
  reach.seen.add(key);
  const source = loadFile(reach, resolved);
  if (!source) return false;
  if (exportAssignmentReaches(reach, source)) return true;
  const { syntax } = source;
  const fileName = fileNameOf(source);
  for (const statement of statementsOf(source)) {
    if (!syntax.is(statement, 'ExportDeclaration') || syntax.hasFact(statement, 'isTypeOnly')) continue;
    const spec = stringOf(syntax, syntax.childOf(statement, 'moduleSpecifier'));
    const clause = syntax.childOf(statement, 'exportClause');
    if (!clause || syntax.is(clause, 'NamespaceExport')) {
      if (spec && namespaceReaches(reach, spec, fileName)) return true;
      continue;
    }
    if (!syntax.is(clause, 'NamedExports')) continue;
    for (const element of syntax.childrenOf(clause, 'elements')) {
      if (syntax.hasFact(element, 'isTypeOnly')) continue;
      if (exportedElementReaches(reach, source, spec, element)) return true;
    }
  }
  return false;
}

/** What a call needs to follow an import: the binding that parses and resolves, the files it reads, the project and the memo. */
export interface ReachOptions {
  binding: CompilerBinding;
  files: SourceFiles;
  project: Pick<ResolvedProject, 'options'>;
  memo?: FilterMemo;
}

/**
 * True when a call in this file can reach a NeoSyringe marker.
 * A marker-name callee still enters the checker. A barrel rename passes
 * because its import is followed. A module these options cannot read does not.
 */
export function callsCanReachNeoSyringe(input: string | ParsedFile, fileName: string, options: ReachOptions): boolean {
  const { binding, files, project, memo } = options;
  const source = typeof input === 'string' ? binding.parseFile(fileName, input) : input;
  const { syntax } = source;
  const bindings = collectBindings(source);
  const reach: Reach = { binding, files, project, cache: new Map(), seen: new Set(), memo };
  const from = fileNameOf(source);
  let hit = false;

  const visit = (node: Node): void => {
    if (hit) return;
    if (syntax.is(node, 'CallExpression')) {
      const root = calleeRoot(syntax, syntax.childOf(node, 'expression'));
      const name = nameText(syntax, root);
      if (name !== undefined && MARKER_NAMES.has(name)) {
        hit = true;
        return;
      }
      const followed = name === undefined ? undefined : bindings.get(name);
      if (followed) hit = bindingReaches(reach, followed, from);
    }
    syntax.forEachChild(node, visit);
  };

  visit(source.root);
  return hit;
}
