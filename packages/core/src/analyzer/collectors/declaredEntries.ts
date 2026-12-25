import type { ts } from '../shared/plainFacts';
import { declarationNodes, type DeclaredEntry } from '../shared/plainFacts';
import type { Semantics, SourceFileRef, Syntax, TypeRef } from '../../compiler';
import type { TokenResolverService } from '../shared';
import { child, parent } from '../shared/syntaxReads';
import { ModuleExports } from '../shared/moduleExports';

/**
 * Reads what one entry of `declareContainerTokens<{ ... }>` can hand the old container: the class itself, when generated
 * code can name it. A class is named by its own name in the file that declares it. Another file imports it from the module
 * that exports it as a value, and a class of a declaration file by the specifier the user wrote.
 */
export class DeclaredEntryReader {
  private readonly exports: ModuleExports;

  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    tokens: TokenResolverService,
  ) {
    this.exports = new ModuleExports(syntax, semantics, (symbol) => tokens.resolveSymbol(symbol));
  }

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
      return { name, symbol: value, importedBy: this.exports.specifierImport(value, files) };
    }
    const topLevel = this.isTopLevel(written);
    const exportedAs = this.exports.exportedName(this.semantics.symbolAt(sourceFile), value);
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
}
