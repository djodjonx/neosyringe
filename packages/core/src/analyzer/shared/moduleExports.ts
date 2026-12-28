import { posix } from 'node:path';
import { declarationNodes, type DeclaredEntry } from './plainFacts';
import type { NodeRef, Semantics, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import { textOfName } from './syntaxReads';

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
    const list = this.syntax.is(declaration, 'VariableDeclaration') ? this.syntax.parentOf(declaration) : undefined;
    const statement = list === undefined ? declaration : this.syntax.parentOf(list) ?? declaration;
    const holder = this.syntax.parentOf(statement);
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

  /** The name of `alias` holds no value: a link of its way to what it names is type only. */
  givesTypeOnly(alias: SymbolRef): boolean {
    return this.typeOnly(alias, this.resolveSymbol(alias), new Set());
  }

  /** `module` lists `name` and gives no value under it, so a namespace import of the module has no such member. */
  givesTypeOnlyMember(module: SymbolRef, name: string): boolean {
    const listed = this.semantics.exportsOf(module).find((exported) => this.semantics.nameOf(exported) === name);
    return listed !== undefined && !this.valueNames(module, this.resolveSymbol(listed), new Set()).includes(name);
  }

  /** A link of the alias chain is written `type`, or imports from a module that gives the class as a type only. */
  private typeOnly(alias: SymbolRef, target: SymbolRef, path: Set<SymbolRef>): boolean {
    const seen = new Set<SymbolRef>();
    let current: SymbolRef | undefined = alias;
    while (current && !seen.has(current) && this.semantics.symbolIs(current, 'alias')) {
      seen.add(current);
      for (const declaration of declarationNodes(this.semantics, current)) {
        for (let node: NodeRef | undefined = declaration; node && !this.syntax.is(node, 'SourceFile'); node = this.syntax.parentOf(node)) {
          if (this.syntax.hasFact(node, 'isTypeOnly')) return true;
        }
        if (this.importsType(declaration, target, path)) return true;
      }
      current = this.semantics.immediateAliasOf(current);
    }
    return false;
  }

  /** `import { A } from './m'` and `export { A } from './m'`, where `./m` has `A` behind an `export type *`. */
  private importsType(declaration: NodeRef, target: SymbolRef, path: Set<SymbolRef>): boolean {
    let statement: NodeRef | undefined = declaration;
    while (statement && !this.syntax.is(statement, 'ImportDeclaration') && !this.syntax.is(statement, 'ExportDeclaration')) {
      statement = this.syntax.parentOf(statement);
    }
    const specifier = statement && this.syntax.childOf(statement, 'moduleSpecifier');
    if (!specifier) return false;
    const imported = this.syntax.is(declaration, 'ImportClause')
      ? 'default'
      : textOfName(this.syntax, this.syntax.childOf(declaration, 'propertyName') ?? this.syntax.childOf(declaration, 'name')!);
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
        const specifier = this.syntax.childOf(statement, 'moduleSpecifier');
        if (!specifier || this.syntax.childOf(statement, 'exportClause')) return [];
        return this.valueNames(this.semantics.symbolAt(specifier), target, path);
      });
    return new Set(names);
  }

  /** The statements of a module: a file, or a `declare module` block. */
  private statementsOf(module: NodeRef): NodeRef[] {
    const body = this.syntax.is(module, 'SourceFile') ? module : this.syntax.childOf(module, 'body');
    return body ? [...this.syntax.childrenOf(body, 'statements')] : [];
  }

  /** The import a file of the user wrote that gives the class: a package name as written, a relative path resolved. */
  specifierImport(target: SymbolRef, files: readonly SourceFileRef[]): ImportedBy | undefined {
    for (const file of new Set(files)) {
      for (const statement of this.syntax.childrenOf(file, 'statements')) {
        if (!this.syntax.is(statement, 'ImportDeclaration') && !this.syntax.is(statement, 'ExportDeclaration')) continue;
        const specifier = this.syntax.childOf(statement, 'moduleSpecifier');
        if (specifier === undefined || !this.syntax.is(specifier, 'StringLiteral')) continue;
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
  private defaultImportOf(statement: NodeRef, target: SymbolRef): string | undefined {
    const clause = this.syntax.childOf(statement, 'importClause');
    const localName = clause && this.syntax.childOf(clause, 'name');
    const local = localName && this.semantics.symbolAt(localName);
    return local && this.resolveSymbol(local) === target ? 'default' : undefined;
  }
}
