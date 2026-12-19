import type * as ts from 'typescript';
import type { NodeRef, ProgramView, Semantics, SymbolRef, Syntax } from '../../compiler';
import type { AnalysisError, ClassReference, DependencyGraph, LocatedError, LocatedGraph, SourceOrigin } from '../../model/graph';
import { relativeToRoot } from './projectRelative';
import { child, children, textOfName } from './syntaxReads';


/**
 * The compiler's types, spelled in one place: a file of the analyzer that names a node, a source file or a call writes `ts.Node`
 * after `import type { ts } from './plainFacts'` and imports no compiler module itself. A symbol, a type and a signature are the
 * handles of the port (`SymbolRef`, `TypeRef`, `SignatureRef`), never a compiler type.
 */
export type { ts };

/**
 * The compiler objects a layer of the analyzer names without importing `typescript` itself: a node, a symbol, a program.
 * The file `plainFacts.ts` is the one place the analyzer spells them.
 */
export type CompilerNode = ts.Node;
export type CompilerProgram = ts.Program;
export type CompilerSourceFile = ts.SourceFile;
export type CompilerCall = ts.CallExpression;

/** The source files of a view, as compiler nodes. */
export function sourceFileNodes(view: ProgramView): ts.SourceFile[] {
  return view.sourceFiles() as ts.SourceFile[];
}

/** The declaration nodes of a symbol, as compiler nodes. */
export function declarationNodes(semantics: Semantics, symbol: SymbolRef): ts.Declaration[] {
  return semantics.declarationsOf(symbol).map((declaration) => declaration.node as ts.Declaration);
}

/** The node of the value declaration of a symbol, when it has one. */
export function valueDeclarationNode(semantics: Semantics, symbol: SymbolRef): ts.Declaration | undefined {
  return semantics.valueDeclarationOf(symbol)?.node as ts.Declaration | undefined;
}

/**
 * The plain facts the generator derives from the compiler objects of the graph model (#315): the class reference of a
 * symbol, where a node sits, and the position of an error.
 */

/** File, start and length of the exact text `node.getText(sourceFile)` returns. `file` is the name the program holds. */
export function originOf(syntax: Syntax, node: ts.Node): SourceOrigin {
  const sourceFile = syntax.sourceFileOf(node);
  const { start, end } = syntax.spanOf(node);
  return { file: syntax.fileNameOf(sourceFile), start, length: end - start };
}

/**
 * The plain error of a located one: the same fields, with `origin`, `line` and `character` (both 0-based, of the start of
 * the node) in place of `node` and `sourceFile`. The compiler objects stay with the analyzer: the copy holds none, and
 * `JSON.stringify` of it loses nothing.
 */
export function plainErrorOf(syntax: Syntax, error: LocatedError): AnalysisError {
  const { node, sourceFile, ...rest } = error;
  const origin = originOf(syntax, node);
  const position = syntax.positionOf(sourceFile, origin.start);
  return { ...rest, origin, line: position.line, character: position.character };
}

/** The plain errors of the located ones, in the same order. */
export function stampErrors(syntax: Syntax, errors: readonly LocatedError[]): AnalysisError[] {
  return errors.map((error) => plainErrorOf(syntax, error));
}

/**
 * Makes the errors of a graph plain, in place: the compiler table keys a graph by its identity, so the graph the snapshot
 * hands out is the one the build made. Returns the same graph.
 */
export function stampGraph(syntax: Syntax, graph: LocatedGraph): DependencyGraph {
  return Object.assign(graph, { errors: graph.errors === undefined ? undefined : stampErrors(syntax, graph.errors) });
}

/** The plain reference of a class symbol. One symbol gives one object, and one declaration gives one object. */
export interface ClassReferences {
  of(symbol: SymbolRef): ClassReference;
}

/**
 * Whether the statements of a file are all pure declarations. A copy of the generator's rule
 * (`Generator.ts` `hasTopLevelEffect`, ADR006 lines 35-38) that reads the tree through a `Syntax`: the generator is a layer
 * that never imports the analyzer, and #316 deletes its copy.
 */
class LoadEffect {
  constructor(private readonly syntax: Syntax) {}

  of(file: ts.SourceFile): boolean {
    return children<ts.Statement>(this.syntax, file, 'statements').some((statement) => !this.pure(statement));
  }

  private pure(statement: ts.Statement): boolean {
    const { syntax } = this;
    if (syntax.is(statement, 'InterfaceDeclaration') || syntax.is(statement, 'TypeAliasDeclaration') || syntax.is(statement, 'FunctionDeclaration')) return true;
    if (syntax.is(statement, 'ImportDeclaration')) return this.importIsTypeOnly(statement);
    if (syntax.is(statement, 'ExportDeclaration')) return this.exportIsTypeOnly(statement);
    if (syntax.is(statement, 'ClassDeclaration')) return !this.classRuns(statement);
    return false;
  }

  private importIsTypeOnly(statement: ts.Statement): boolean {
    const { syntax } = this;
    const clause = child(syntax, statement, 'importClause');
    if (!clause || child(syntax, clause, 'name')) return false;
    if (syntax.hasFact(clause, 'isTypeOnly')) return true;
    const named = child(syntax, clause, 'namedBindings');
    if (!named || !syntax.is(named, 'NamedImports')) return false;
    const elements = children(syntax, named, 'elements');
    return elements.length > 0 && elements.every((element) => syntax.hasFact(element, 'isTypeOnly'));
  }

  private exportIsTypeOnly(statement: ts.Statement): boolean {
    const { syntax } = this;
    if (syntax.hasFact(statement, 'isTypeOnly')) return true;
    const clause = child(syntax, statement, 'exportClause');
    if (!clause || !syntax.is(clause, 'NamedExports')) return false;
    const elements = children(syntax, clause, 'elements');
    return elements.length > 0 && elements.every((element) => syntax.hasFact(element, 'isTypeOnly'));
  }

  private classRuns(statement: ts.Statement): boolean {
    const { syntax } = this;
    if (this.decorated(statement) || this.definitionRuns(statement)) return true;
    for (const member of children<ts.ClassElement>(syntax, statement, 'members')) {
      if (this.decorated(member) || syntax.is(member, 'ClassStaticBlockDeclaration')) return true;
      if (!syntax.is(member, 'PropertyDeclaration') || !child(syntax, member, 'initializer')) continue;
      if (syntax.hasModifier(member, 'static')) return true;
    }
    return false;
  }

  /** A heritage call, a non-literal computed name, or a parameter decorator runs when the class is defined. */
  private definitionRuns(statement: ts.Statement): boolean {
    const { syntax } = this;
    for (const clause of children(syntax, statement, 'heritageClauses')) {
      if (syntax.tokenOf(clause) !== 'ExtendsKeyword') continue;
      if (children(syntax, clause, 'types').some((typeNode) => !this.heritageIsStable(child<ts.Expression>(syntax, typeNode, 'expression')))) return true;
    }
    for (const member of children<ts.ClassElement>(syntax, statement, 'members')) {
      if (syntax.is(member, 'Constructor')) {
        if (children(syntax, member, 'parameters').some((parameter) => this.decorated(parameter))) return true;
        continue;
      }
      const name = this.namedMember(member);
      if (name && this.computedNameRuns(name)) return true;
    }
    return false;
  }

  private heritageIsStable(expression: ts.Expression | undefined): boolean {
    const { syntax } = this;
    if (expression === undefined) return false;
    if (syntax.is(expression, 'Identifier')) return true;
    if (!syntax.is(expression, 'PropertyAccessExpression')) return false;
    return this.heritageIsStable(child<ts.Expression>(syntax, expression, 'expression'));
  }

  private namedMember(member: ts.ClassElement): ts.PropertyName | undefined {
    const { syntax } = this;
    if (syntax.is(member, 'PropertyDeclaration') || syntax.is(member, 'MethodDeclaration') || syntax.is(member, 'GetAccessor') || syntax.is(member, 'SetAccessor')) {
      return child<ts.PropertyName>(syntax, member, 'name');
    }
    return undefined;
  }

  private computedNameRuns(name: ts.PropertyName): boolean {
    const { syntax } = this;
    if (!syntax.is(name, 'ComputedPropertyName')) return false;
    const expression = child(syntax, name, 'expression');
    if (expression === undefined) return false;
    return !(syntax.is(expression, 'StringLiteral') || syntax.is(expression, 'NumericLiteral') || syntax.is(expression, 'NoSubstitutionTemplateLiteral'));
  }

  private decorated(node: NodeRef): boolean {
    return this.syntax.hasModifier(node, 'decorator');
  }
}

class References implements ClassReferences {
  private readonly bySymbol = new WeakMap<SymbolRef, ClassReference>();
  private readonly byId = new Map<string, ClassReference>();
  private readonly effects = new Map<NodeRef, boolean>();
  private readonly loadEffect: LoadEffect;
  private unplaced = 0;

  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    private readonly root: string,
  ) {
    this.loadEffect = new LoadEffect(syntax);
  }

  of(symbol: SymbolRef): ClassReference {
    const known = this.bySymbol.get(symbol);
    if (known) return known;
    const declaration = declarationNodes(this.semantics, symbol)[0];
    const reference = declaration ? this.placed(symbol, declaration) : this.unplacedOf(symbol);
    this.bySymbol.set(symbol, reference);
    return reference;
  }

  /** A symbol with a declaration: its id is the file and the start of the declaration, so every name of it shares one. */
  private placed(symbol: SymbolRef, declaration: ts.Declaration): ClassReference {
    const { syntax } = this;
    const sourceFile = syntax.sourceFileOf(declaration) as ts.SourceFile;
    const file = relativeToRoot(this.root, syntax.fileNameOf(sourceFile)).replace(/\\/g, '/');
    const id = `${file}#${syntax.spanOf(declaration).start}`;
    const existing = this.byId.get(id);
    if (existing) return existing;
    const reference: ClassReference = { id, name: this.semantics.nameOf(symbol), file, path: syntax.fileNameOf(sourceFile) };
    this.describe(reference, symbol);
    if (!syntax.hasFact(sourceFile, 'isDeclarationFile') && this.fileRuns(sourceFile)) reference.loadEffect = true;
    this.byId.set(id, reference);
    return reference;
  }

  /** A symbol with no declaration has no file: its id is `#`, its name and a number, in the order the symbols are met. */
  private unplacedOf(symbol: SymbolRef): ClassReference {
    this.unplaced += 1;
    const reference: ClassReference = { id: `#${this.semantics.nameOf(symbol)}:${this.unplaced}`, name: this.semantics.nameOf(symbol) };
    this.describe(reference, symbol);
    return reference;
  }

  private describe(reference: ClassReference, symbol: SymbolRef): void {
    const declaredName = this.declaredNameOf(symbol);
    if (declaredName !== undefined) reference.declaredName = declaredName;
    if (this.isGeneric(symbol)) reference.generic = true;
    if (this.semantics.symbolIs(symbol, 'class')) reference.classBinding = true;
  }

  private fileRuns(file: ts.SourceFile): boolean {
    let runs = this.effects.get(file);
    if (runs === undefined) {
      runs = this.loadEffect.of(file);
      this.effects.set(file, runs);
    }
    return runs;
  }

  /** The name written at the declaration of a default export (the generator reads it when no local name is known). */
  private declaredNameOf(symbol: SymbolRef): string | undefined {
    if (this.semantics.nameOf(symbol) !== 'default') return undefined;
    const declaration = declarationNodes(this.semantics, symbol)[0];
    if (!declaration) return undefined;
    const { syntax } = this;
    if (syntax.is(declaration, 'ClassDeclaration') || syntax.is(declaration, 'FunctionDeclaration')) {
      const name = child(syntax, declaration, 'name');
      if (name) return textOfName(syntax, name);
    }
    return undefined;
  }

  /** A class that declares type parameters, written as a declaration or held by a variable (`providerTypes.ts`). */
  private isGeneric(symbol: SymbolRef): boolean {
    const { syntax } = this;
    return declarationNodes(this.semantics, symbol).some((declaration) => {
      const held = syntax.is(declaration, 'VariableDeclaration') ? child(syntax, declaration, 'initializer') : undefined;
      const written = syntax.is(declaration, 'ClassDeclaration') ? declaration : held && syntax.is(held, 'ClassExpression') ? held : undefined;
      return written !== undefined && children(syntax, written, 'typeParameters').length > 0;
    });
  }
}

/** One set of references per analysis: the reads it makes of a symbol and the root its ids are measured from. */
export function createClassReferences(syntax: Syntax, semantics: Semantics, root: string): ClassReferences {
  return new References(syntax, semantics, root);
}
