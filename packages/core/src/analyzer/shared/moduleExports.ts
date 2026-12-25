import { posix } from 'node:path';
import type { ts } from './plainFacts';
import { declarationNodes, type DeclaredEntry } from './plainFacts';
import type { Semantics, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import { child, children, parent, textOfName } from './syntaxReads';
import { isKind } from './nodeKinds';

/** How another file than the declaring one imports a class. */
export type ImportedBy = NonNullable<DeclaredEntry['importedBy']>;

/** Under which name, and from which module, a file can import what another file declares. */
export class ModuleExports {
  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    /** Follows the aliases of a symbol to its declaration. */
    private readonly resolveSymbol: (symbol: SymbolRef) => SymbolRef,
  ) {}

  /**
   * The name the declaring module of a class gives it as a value, `undefined` when it keeps it to itself. The `export` of the
   * declaration answers alone: the exports of the module are read for the other classes only.
   */
  nameInOwnModule(symbol: SymbolRef): string | undefined {
    const declaration = declarationNodes(this.semantics, symbol)[0];
    if (declaration === undefined) return undefined;
    const list = this.syntax.is(declaration, 'VariableDeclaration') ? parent<ts.Node>(this.syntax, declaration) : undefined;
    const statement = list === undefined ? declaration : parent<ts.Node>(this.syntax, list) ?? declaration;
    const holder = parent<ts.Node>(this.syntax, statement);
    // A class inside a function or a namespace is not a member of the module.
    if (holder === undefined || !this.syntax.is(holder, 'SourceFile')) return undefined;
    if (this.syntax.hasModifier(statement, 'export')) return this.syntax.hasModifier(statement, 'default') ? 'default' : this.semantics.nameOf(symbol);
    return this.exportedName(this.semantics.symbolAt(this.syntax.sourceFileOf(declaration)), symbol);
  }

  /** A name of `module` that gives `target` as a value. `preferred` when it is one, else the own name of the target, else the first. */
  valueName(module: SymbolRef | undefined, target: SymbolRef, preferred: string): string | undefined {
    const names = this.valueNames(module, target, new Set());
    return names.includes(preferred) ? preferred : names[0];
  }

  /**
   * The name `module` exports the value under, its own name first. `undefined`: not exported, or only as a type
   * (`export type { A }`, `export { type A }`, `export type * from`).
   */
  exportedName(module: SymbolRef | undefined, target: SymbolRef): string | undefined {
    const names = this.valueNames(module, target, new Set());
    const own = this.semantics.nameOf(target);
    return names.includes(own) ? own : names[0];
  }

  /** Every name `module` gives the value under. `path`: the modules being read, so a cycle stops. */
  private valueNames(module: SymbolRef | undefined, target: SymbolRef, path: Set<SymbolRef>): string[] {
    if (!module || path.has(module)) return [];
    path.add(module);
    let starred: Set<string> | undefined;
    const names: string[] = [];
    for (const exported of this.semantics.exportsOf(module)) {
      if (this.resolveSymbol(exported) !== target) continue;
      const exportName = this.semantics.nameOf(exported);
      // What a statement of the module does not declare comes from an `export *`, an alias of that other module included.
      const isValue = this.declaredIn(exported, module)
        ? !this.semantics.symbolIs(exported, 'alias') || !this.typeOnly(exported, target, path)
        : (starred ??= this.starred(module, target, path)).has(exportName);
      if (isValue) names.push(exportName);
    }
    path.delete(module);
    return names;
  }

  /** A link of the alias chain is written `type`, or imports from a module that gives the class as a type only. */
  private typeOnly(alias: SymbolRef, target: SymbolRef, path: Set<SymbolRef>): boolean {
    const seen = new Set<SymbolRef>();
    let current: SymbolRef | undefined = alias;
    while (current && !seen.has(current) && this.semantics.symbolIs(current, 'alias')) {
      seen.add(current);
      for (const declaration of declarationNodes(this.semantics, current)) {
        for (let node: ts.Node | undefined = declaration; node && !this.syntax.is(node, 'SourceFile'); node = parent<ts.Node>(this.syntax, node)) {
          if (this.syntax.hasFact(node, 'isTypeOnly')) return true;
        }
        if (this.importsType(declaration, target, path)) return true;
      }
      current = this.semantics.immediateAliasOf(current);
    }
    return false;
  }

  /** `import { A } from './m'` and `export { A } from './m'`, where `./m` has `A` behind an `export type *`. */
  private importsType(declaration: ts.Node, target: SymbolRef, path: Set<SymbolRef>): boolean {
    let statement: ts.Node | undefined = declaration;
    while (statement && !this.syntax.is(statement, 'ImportDeclaration') && !this.syntax.is(statement, 'ExportDeclaration')) {
      statement = parent<ts.Node>(this.syntax, statement);
    }
    const specifier = statement && child(this.syntax, statement, 'moduleSpecifier');
    if (!specifier) return false;
    const imported = this.syntax.is(declaration, 'ImportClause')
      ? 'default'
      : textOfName(this.syntax, child(this.syntax, declaration, 'propertyName') ?? child(this.syntax, declaration, 'name')!);
    const module = this.semantics.symbolAt(specifier);
    // A module that does not list the name (`export =`) says nothing about it.
    const listed = module && this.semantics.exportsOf(module)
      .some((exported) => this.semantics.nameOf(exported) === imported && this.resolveSymbol(exported) === target);
    return listed === true && !this.valueNames(module, target, path).includes(imported);
  }

  private declaredIn(symbol: SymbolRef, module: SymbolRef): boolean {
    const files = new Set(declarationNodes(this.semantics, module).map((node) => this.syntax.sourceFileOf(node)));
    return declarationNodes(this.semantics, symbol).some((node) => files.has(this.syntax.sourceFileOf(node)));
  }

  /** The names the `export * from` statements of `module` give the value under. */
  private starred(module: SymbolRef, target: SymbolRef, path: Set<SymbolRef>): Set<string> {
    const names = declarationNodes(this.semantics, module)
      .flatMap((node) => this.statementsOf(node))
      .flatMap((statement) => {
        if (!this.syntax.is(statement, 'ExportDeclaration') || this.syntax.hasFact(statement, 'isTypeOnly')) return [];
        const specifier = child(this.syntax, statement, 'moduleSpecifier');
        if (!specifier || child(this.syntax, statement, 'exportClause')) return [];
        return this.valueNames(this.semantics.symbolAt(specifier), target, path);
      });
    return new Set(names);
  }

  /** The statements of a module: a file, or a `declare module` block. */
  private statementsOf(module: ts.Node): ts.Statement[] {
    const body = this.syntax.is(module, 'SourceFile') ? module : child(this.syntax, module, 'body');
    return body ? [...children<ts.Statement>(this.syntax, body, 'statements')] : [];
  }

  /** The import a file of the user wrote that gives the class: a package name as written, a relative path resolved. */
  specifierImport(target: SymbolRef, files: readonly SourceFileRef[]): ImportedBy | undefined {
    for (const file of new Set(files)) {
      for (const statement of children<ts.Statement>(this.syntax, file, 'statements')) {
        if (!this.syntax.is(statement, 'ImportDeclaration') && !this.syntax.is(statement, 'ExportDeclaration')) continue;
        const specifier = child(this.syntax, statement, 'moduleSpecifier');
        if (!isKind(this.syntax, specifier, 'StringLiteral')) continue;
        const exportedAs = this.exportedName(this.semantics.symbolAt(specifier), target)
          ?? this.defaultImportOf(statement, target);
        if (exportedAs === undefined) continue;
        const text = textOfName(this.syntax, specifier);
        if (!text.startsWith('.') && !text.startsWith('/')) return { exportedAs, specifier: text };
        // Joined, never resolved: a Windows file name (`C:/...`) is not absolute for `posix`.
        const joined = text.startsWith('/') ? text : posix.join(posix.dirname(this.syntax.fileNameOf(file)), text);
        return { exportedAs, path: posix.normalize(joined) };
      }
    }
    return undefined;
  }

  /** `import Mailer from 'lib'` of a module written `export = Mailer`: its exports list the members, not the class. */
  private defaultImportOf(statement: ts.Statement, target: SymbolRef): string | undefined {
    const clause = child(this.syntax, statement, 'importClause');
    const localName = clause && child(this.syntax, clause, 'name');
    const local = localName && this.semantics.symbolAt(localName);
    return local && this.resolveSymbol(local) === target ? 'default' : undefined;
  }
}
