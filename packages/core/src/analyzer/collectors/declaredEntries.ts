import { posix } from 'node:path';
import type { ts } from '../shared/plainFacts';
import { declarationNodes, type DeclaredEntry } from '../shared/plainFacts';
import type { Semantics, SourceFileRef, SymbolRef, Syntax, TypeRef } from '../../compiler';
import type { TokenResolverService } from '../shared';
import { child, children, parent, textOfName } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';

/** How another file than the declaring one imports a declared class. */
type ImportedBy = NonNullable<DeclaredEntry['importedBy']>;

/**
 * Reads what one entry of `declareContainerTokens<{ ... }>` can hand the old container: the class itself, when generated
 * code can name it. A class is named by its own name in the file that declares it. Another file imports it from the module
 * that exports it as a value, and a class of a declaration file by the specifier the user wrote.
 */
export class DeclaredEntryReader {
  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    private readonly tokens: TokenResolverService,
  ) {}

  /** `files`: where the user may have written the specifier of a package: the call, the entry and the container. */
  read(type: TypeRef, files: readonly SourceFileRef[]): DeclaredEntry {
    const name = this.semantics.typeText(type);
    const instance = this.semantics.nonNullable(type);
    const symbol = this.semantics.symbolOfType(instance);
    // `typeof Auth` has the symbol of the class too: it is the constructor, not an instance.
    if (!symbol || !this.semantics.symbolIs(symbol, 'class') || this.semantics.signaturesOf(instance, 'construct').length > 0) {
      return { name, refusal: 'not-a-class' };
    }
    if (this.semantics.typeArgumentsOf(instance).length > 0) return { name, refusal: 'generic' };
    const declaration = declarationNodes(this.semantics, symbol)
      .find((node) => this.syntax.is(node, 'ClassDeclaration') || this.syntax.is(node, 'ClassExpression'));
    if (!declaration) return { name, refusal: 'not-a-class' };

    // A class expression is named, and exported, by the const that holds it.
    let value = symbol;
    let written: ts.Node = declaration;
    if (this.syntax.is(declaration, 'ClassExpression')) {
      const holder = parent<ts.Node>(this.syntax, declaration);
      const holderName = holder && this.syntax.is(holder, 'VariableDeclaration') ? child(this.syntax, holder, 'name') : undefined;
      const held = holderName && this.semantics.symbolAt(holderName);
      // No const holds it: nothing names the class.
      if (!held) return { name, refusal: 'not-a-class' };
      value = held;
      written = this.statementOf(holder!);
    }

    const sourceFile = this.syntax.sourceFileOf(declaration);
    if (this.syntax.hasFact(sourceFile, 'isDeclarationFile')) {
      return { name, symbol: value, importedBy: this.specifierImport(value, files) };
    }
    const topLevel = this.isTopLevel(written);
    const exportedAs = this.exportedName(this.semantics.symbolAt(sourceFile), value, new Set());
    return {
      name,
      symbol: value,
      localFile: topLevel ? this.syntax.fileNameOf(sourceFile) : undefined,
      importedBy: exportedAs === undefined ? undefined : { exportedAs },
    };
  }

  /** The `VariableStatement` of a `const` declaration. */
  private statementOf(declaration: ts.Node): ts.Node {
    const list = parent<ts.Node>(this.syntax, declaration);
    return (list && parent<ts.Node>(this.syntax, list)) ?? declaration;
  }

  private isTopLevel(node: ts.Node): boolean {
    const holder = parent<ts.Node>(this.syntax, node);
    return holder !== undefined && this.syntax.is(holder, 'SourceFile');
  }

  /**
   * The name `module` exports the value under, its own name first. `undefined`: not exported, or only as a type
   * (`export type { A }`, `export { type A }`, `export type * from`).
   */
  private exportedName(module: SymbolRef | undefined, target: SymbolRef, seen: Set<SymbolRef>): string | undefined {
    if (!module || seen.has(module)) return undefined;
    seen.add(module);
    const names: string[] = [];
    for (const exported of this.semantics.exportsOf(module)) {
      if (this.tokens.resolveSymbol(exported) !== target) continue;
      const exportName = this.semantics.nameOf(exported);
      const isValue = this.semantics.symbolIs(exported, 'alias')
        ? !this.typeOnly(exported)
        : this.declaredIn(exported, module) || this.starred(module, target, exportName, seen);
      if (isValue) names.push(exportName);
    }
    const own = this.semantics.nameOf(target);
    return names.includes(own) ? own : names[0];
  }

  /** A link of the alias chain is written `type`. */
  private typeOnly(alias: SymbolRef): boolean {
    const seen = new Set<SymbolRef>();
    let current: SymbolRef | undefined = alias;
    while (current && !seen.has(current) && this.semantics.symbolIs(current, 'alias')) {
      seen.add(current);
      for (const declaration of declarationNodes(this.semantics, current)) {
        for (let node: ts.Node | undefined = declaration; node && !this.syntax.is(node, 'SourceFile'); node = parent<ts.Node>(this.syntax, node)) {
          if (this.syntax.hasFact(node, 'isTypeOnly')) return true;
        }
      }
      current = this.semantics.immediateAliasOf(current);
    }
    return false;
  }

  private declaredIn(symbol: SymbolRef, module: SymbolRef): boolean {
    const files = new Set(declarationNodes(this.semantics, module).map((node) => this.syntax.sourceFileOf(node)));
    return declarationNodes(this.semantics, symbol).some((node) => files.has(this.syntax.sourceFileOf(node)));
  }

  /** A value `export * from` of `module` gives the name. */
  private starred(module: SymbolRef, target: SymbolRef, exportName: string, seen: Set<SymbolRef>): boolean {
    return declarationNodes(this.semantics, module)
      .filter((node) => this.syntax.is(node, 'SourceFile'))
      .flatMap((file) => [...children<ts.Statement>(this.syntax, file, 'statements')])
      .some((statement) => {
        if (!this.syntax.is(statement, 'ExportDeclaration') || this.syntax.hasFact(statement, 'isTypeOnly')) return false;
        const specifier = child(this.syntax, statement, 'moduleSpecifier');
        if (!specifier || child(this.syntax, statement, 'exportClause')) return false;
        return this.exportedName(this.semantics.symbolAt(specifier), target, seen) === exportName;
      });
  }

  /** The import a file of the user wrote that gives the class: a package name as written, a relative path resolved. */
  private specifierImport(target: SymbolRef, files: readonly SourceFileRef[]): ImportedBy | undefined {
    for (const file of new Set(files)) {
      for (const statement of children<ts.Statement>(this.syntax, file, 'statements')) {
        if (!this.syntax.is(statement, 'ImportDeclaration') && !this.syntax.is(statement, 'ExportDeclaration')) continue;
        const specifier = child(this.syntax, statement, 'moduleSpecifier');
        if (!isKind(this.syntax, specifier, 'StringLiteral')) continue;
        const exportedAs = this.exportedName(this.semantics.symbolAt(specifier), target, new Set())
          ?? this.defaultImportOf(statement, target);
        if (exportedAs === undefined) continue;
        const text = textOfName(this.syntax, specifier);
        if (!text.startsWith('.') && !text.startsWith('/')) return { exportedAs, specifier: text };
        return { exportedAs, path: posix.resolve(posix.dirname(this.syntax.fileNameOf(file)), text) };
      }
    }
    return undefined;
  }

  /** `import Mailer from 'lib'` of a module written `export = Mailer`: its exports list the members, not the class. */
  private defaultImportOf(statement: ts.Statement, target: SymbolRef): string | undefined {
    const clause = child(this.syntax, statement, 'importClause');
    const localName = clause && child(this.syntax, clause, 'name');
    const local = localName && this.semantics.symbolAt(localName);
    return local && this.tokens.resolveSymbol(local) === target ? 'default' : undefined;
  }
}
