import type { Semantics, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import type { ClassReference } from '../../model/graph';
import { ModuleExports } from './moduleExports';
import { declarationNodes, type ClassReferences, type ts } from './plainFacts';
import { parent } from './syntaxReads';

/**
 * The reference of a class the generated code reads in another file than the one that registers it: the name its module exports
 * it under, or the fact that no import gives it (`unimportable`). A class the file of the container binds itself needs neither.
 */
export class ClassImports {
  private readonly exports: ModuleExports;
  private readonly described = new Set<ClassReference>();

  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    private readonly classes: ClassReferences,
    resolveSymbol: (symbol: SymbolRef) => SymbolRef,
  ) {
    this.exports = new ModuleExports(syntax, semantics, resolveSymbol);
  }

  /** The class as its own module gives it. */
  of(symbol: SymbolRef): ClassReference {
    const reference = this.classes.of(symbol);
    if (this.described.has(reference)) return reference;
    this.described.add(reference);
    if (this.isGlobal(symbol)) reference.global = true;
    const name = reference.unimportable ? undefined : this.exports.nameInOwnModule(symbol);
    if (name === undefined) reference.unimportable = true;
    else if (name !== reference.name) reference.exportedAs = name;
    return reference;
  }

  /**
   * The class a container reads from its parent. The parent holds instances, not its classes, so a class its own module does not
   * give is imported the way `registeredIn`, the file that registers it, imports it (a package by its name).
   */
  ofParent(symbol: SymbolRef, registeredIn: SourceFileRef): ClassReference {
    const reference = this.of(symbol);
    if (!reference.unimportable || reference.global) return reference;
    const importedBy = this.exports.specifierImport(symbol, [registeredIn]);
    return importedBy === undefined ? reference : { ...reference, unimportable: undefined, ...importedBy };
  }

  /** False when code generated into `file` has no name for the class of a parent. */
  reachableFrom(symbol: SymbolRef, registeredIn: SourceFileRef, file: string): boolean {
    const reference = this.ofParent(symbol, registeredIn);
    return !reference.unimportable || reference.global === true || reference.path === file;
  }

  /** Declared at the top of a file that is no module: a lib, or a script. */
  private isGlobal(symbol: SymbolRef): boolean {
    const declaration = declarationNodes(this.semantics, symbol)[0];
    if (declaration === undefined || this.syntax.hasFact(this.syntax.sourceFileOf(declaration), 'isExternalModule')) return false;
    const holder = parent<ts.Node>(this.syntax, declaration);
    return holder !== undefined && this.syntax.is(holder, 'SourceFile');
  }
}
