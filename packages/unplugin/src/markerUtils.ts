import { NEO_MARKER_NAMES } from '@djodjonx/neosyringe-core/app';
import type { CompilerBinding, ParsedFile, ResolvedProject, SourceFiles } from '@djodjonx/neosyringe-core/context';
import { bindingOf } from './compilerBinding';
import { createFilterResolutions, keptResolution, type FilterResolutions } from './filterResolutions';

type Syntax = ParsedFile['syntax'];
type Node = ParsedFile['root'];

const MARKER_NAMES: ReadonlySet<string> = new Set(NEO_MARKER_NAMES);

const NEO_SYRINGE_SPECIFIER = '@djodjonx/neosyringe';

/** A marker name anywhere in a text, a comment included. */
const MARKER_NAMED = new RegExp(`\\b(?:${NEO_MARKER_NAMES.join('|')})\\b`);

/** `from 'x'`, `import 'x'` or `require('x')`, comments between the words included. */
const MODULE_NAMED = /\b(?:from|import|require)(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n]*\n|\()*(['"])[^'"\n]*\1/;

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
  seen: Set<string>;
  memo: FilterMemo;
  /** The answers of this call: a kept one is checked once per call. */
  resolved: Map<string, string | undefined>;
  /** Asks the text of a followed module, before the parse, whether it exports something of another module (`mayForward`). */
  skim?: boolean;
}

function resolveFile(reach: Reach, specifier: string, from: string): string | undefined {
  const { binding, files, project, memo, resolved } = reach;
  const key = `${from}\0${specifier}`;
  if (resolved.has(key)) return resolved.get(key);
  memo.resolutions ??= createFilterResolutions();
  const answer = keptResolution(memo.resolutions, {
    specifier,
    from,
    options: project.options,
    files,
    resolve: (recorded) => binding.resolveModule(specifier, from, project, recorded),
    onResolve: memo.onResolve,
  });
  resolved.set(key, answer);
  return answer;
}

/** One `export ... from`, or `export { ... }`, of a module. */
interface ReExport {
  /** `star`: no clause. `namespace`: `* as name`. */
  kind: 'star' | 'namespace' | 'named';
  specifier: string | undefined;
  typeOnly: boolean;
  name?: string;
  elements: { name: string | undefined; original: string | undefined; typeOnly: boolean }[];
}

/** What a followed module imports, exports and re-exports. No tree: the native binding does not keep them all readable. */
interface ModuleFacts {
  fileName: string;
  /** The names of the values it declares and exports itself. */
  local: Set<string>;
  bindings: Map<string, Binding>;
  /** The names of each `export default <identifier>`. */
  defaults: string[];
  reexports: ReExport[];
}

interface FilterMemoEntry {
  text: string;
  facts: ModuleFacts;
}

/** What the import filter keeps of the modules it followed. Without one, each call keeps its own. */
export interface FilterMemo {
  entries: Map<string, FilterMemoEntry | null>;
  resolutions?: FilterResolutions;
  /** Once per parse. A text that did not change is not a parse. */
  onParse?: () => void;
  /** Once per resolution asked of the compiler. */
  onResolve?: (pair: string) => void;
}

function reExportOf(syntax: Syntax, statement: Node): ReExport {
  const specifier = stringOf(syntax, syntax.childOf(statement, 'moduleSpecifier'));
  const typeOnly = syntax.hasFact(statement, 'isTypeOnly');
  const clause = syntax.childOf(statement, 'exportClause');
  if (!clause) return { kind: 'star', specifier, typeOnly, elements: [] };
  if (syntax.is(clause, 'NamespaceExport')) {
    return { kind: 'namespace', specifier, typeOnly, name: nameText(syntax, syntax.childOf(clause, 'name')), elements: [] };
  }
  const elements = !syntax.is(clause, 'NamedExports') ? [] : syntax.childrenOf(clause, 'elements').map((element) => ({
    name: nameText(syntax, syntax.childOf(element, 'name')),
    original: originalName(syntax, element),
    typeOnly: syntax.hasFact(element, 'isTypeOnly'),
  }));
  return { kind: 'named', specifier, typeOnly, elements };
}

/** `export default <identifier>`. `export =` is not a marker, and a property access is not one. */
function defaultNames(source: ParsedFile): string[] {
  const { syntax } = source;
  return statementsOf(source).flatMap((statement) => {
    if (!syntax.is(statement, 'ExportAssignment') || syntax.hasFact(statement, 'isExportEquals')) return [];
    const expression = syntax.childOf(statement, 'expression');
    return expression !== undefined && syntax.is(expression, 'Identifier') ? [syntax.literalTextOf(expression) ?? ''] : [];
  });
}

function factsOf(source: ParsedFile): ModuleFacts {
  const { syntax } = source;
  return {
    fileName: fileNameOf(source),
    local: localExportNames(source),
    bindings: collectBindings(source),
    defaults: defaultNames(source),
    reexports: statementsOf(source)
      .filter((statement) => syntax.is(statement, 'ExportDeclaration'))
      .map((statement) => reExportOf(syntax, statement)),
  };
}

/** `export {`, `export *`, `export default`, `export import`, `export =` or `export type`, and a module named somewhere: without both, a module only exports what it declares. */
function mayForward(text: string): boolean {
  return MODULE_NAMED.test(text) && /\bexport\s*(?:[{*=/]|default\b|import\b|type\b)/.test(text);
}

function loadFile(reach: Reach, fileName: string): ModuleFacts | undefined {
  const { memo, files, binding } = reach;
  const text = files.read(fileName);
  if (text === undefined) {
    memo.entries.set(fileName, null);
    return undefined;
  }
  const known = memo.entries.get(fileName);
  if (known && known.text === text) return known.facts;
  if (reach.skim && !mayForward(text)) return undefined;
  const facts = factsOf(binding.parseFile(fileName, text));
  memo.entries.set(fileName, { text, facts });
  memo.onParse?.();
  return facts;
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

/** True when a binding of this file leads to NeoSyringe: a namespace is followed whole, a named import by its name. */
function bindingReaches(reach: Reach, binding: Binding, from: string): boolean {
  return binding.kind === 'namespace'
    ? namespaceReaches(reach, binding.specifier, from)
    : namedReaches(reach, binding.specifier, binding.imported, from);
}

/** Follows `export default <identifier>` when that name is an import. A name with no import is a local value. */
function exportAssignmentReaches(reach: Reach, facts: ModuleFacts): boolean {
  return facts.defaults.some((name) => {
    const binding = facts.bindings.get(name);
    return binding !== undefined && bindingReaches(reach, binding, facts.fileName);
  });
}

/** One `export { a as b } from 'x'` or `export { a as b }` element that exports `imported`: where it leads. */
function exportedElementReaches(reach: Reach, facts: ModuleFacts, specifier: string | undefined, original: string | undefined): boolean {
  if (original === undefined) return false;
  if (specifier) return namedReaches(reach, specifier, original, facts.fileName);
  const binding = facts.bindings.get(original);
  return binding !== undefined && bindingReaches(reach, binding, facts.fileName);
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
  const facts = loadFile(reach, resolved);
  if (!facts) return false;
  if (facts.local.has(imported)) return false;
  if (imported === 'default' && exportAssignmentReaches(reach, facts)) return true;
  for (const { kind, specifier: spec, name, elements } of facts.reexports) {
    if (kind === 'star') {
      if (spec && namedReaches(reach, spec, imported, facts.fileName)) return true;
    } else if (kind === 'namespace') {
      if (!spec || name !== imported) continue;
      if (spec === NEO_SYRINGE_SPECIFIER || namespaceReaches(reach, spec, facts.fileName)) return true;
    } else if (elements.some((element) => element.name === imported && exportedElementReaches(reach, facts, spec, element.original))) {
      return true;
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
  const facts = loadFile(reach, resolved);
  if (!facts) return false;
  if (exportAssignmentReaches(reach, facts)) return true;
  for (const { kind, specifier: spec, typeOnly, elements } of facts.reexports) {
    if (typeOnly) continue;
    if (kind !== 'named') {
      if (spec && namespaceReaches(reach, spec, facts.fileName)) return true;
    } else if (elements.some((element) => !element.typeOnly && exportedElementReaches(reach, facts, spec, element.original))) {
      return true;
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
  const reach: Reach = { binding, files, project, seen: new Set(), memo: memo ?? { entries: new Map() }, resolved: new Map() };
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

/**
 * True when `text` names a marker or imports a value that leads to one, called or not: never false where
 * `callsCanReachNeoSyringe` is true. It parses the imports alone, and of the modules they lead to only those that export
 * something of another module: a warm Vitest run asks it of every module.
 */
export function mayReachNeoSyringe(text: string, fileName: string, options: ReachOptions): boolean {
  if (MARKER_NAMED.test(text)) return true;
  let end = 0;
  for (const match of text.matchAll(new RegExp(MODULE_NAMED, 'g'))) end = match.index + match[0].length;
  if (end === 0) return false;
  const { binding, files, project, memo } = options;
  const source = binding.parseFile(fileName, text.slice(0, end));
  const reach: Reach = { binding, files, project, seen: new Set(), memo: memo ?? { entries: new Map() }, resolved: new Map(), skim: true };
  const from = fileNameOf(source);
  return [...collectBindings(source).values()].some((imported) => bindingReaches(reach, imported, from));
}
