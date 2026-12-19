import type * as ts from 'typescript';
import type { NodeRef, Syntax } from '../../compiler';
import type { AnalysisError, ClassReference, DependencyGraph, SourceOrigin } from '../../model/graph';
import { relativeToRoot } from './projectRelative';
import { child, children, textOfName } from './syntaxReads';

type Compiler = typeof ts;

/**
 * The compiler objects a layer of the analyzer names without importing `typescript` itself: a node, a symbol, a program.
 * The file `plainFacts.ts` is the one place the analyzer spells them.
 */
export type CompilerNode = ts.Node;
export type CompilerSymbol = ts.Symbol;
export type CompilerProgram = ts.Program;
export type CompilerSourceFile = ts.SourceFile;
export type CompilerChecker = ts.TypeChecker;
export type CompilerType = ts.Type;
export type CompilerCall = ts.CallExpression;

/**
 * The plain facts the generator derives from the compiler objects of the graph model (#315): the class reference of a
 * symbol, where a node sits, and the position of an error. Dual write: the compiler object stays beside each fact.
 */

/** File, start and length of the exact text `node.getText(sourceFile)` returns. `file` is the name the program holds. */
export function originOf(syntax: Syntax, node: ts.Node): SourceOrigin {
  const sourceFile = syntax.sourceFileOf(node);
  const { start, end } = syntax.spanOf(node);
  return { file: syntax.fileNameOf(sourceFile), start, length: end - start };
}

/**
 * Writes `origin`, `line` and `character` (both 0-based, of the start of the node) on each error, as the build error
 * of `registrationErrors.ts` computes them. An error that already holds them keeps them. Returns the same list.
 */
export function stampErrors<T extends readonly AnalysisError[]>(syntax: Syntax, errors: T): T {
  for (const error of errors) {
    if (error.origin !== undefined) continue;
    const origin = originOf(syntax, error.node);
    const position = syntax.positionOf(error.sourceFile, origin.start);
    error.origin = origin;
    error.line = position.line;
    error.character = position.character;
  }
  return errors;
}

/** Stamps the errors a graph collected. Returns the same graph. */
export function stampGraph(syntax: Syntax, graph: DependencyGraph): DependencyGraph {
  if (graph.errors) stampErrors(syntax, graph.errors);
  return graph;
}

/** The plain reference of a class symbol. One symbol gives one object, and one declaration gives one object. */
export interface ClassReferences {
  of(symbol: ts.Symbol): ClassReference;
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
  private readonly bySymbol = new WeakMap<ts.Symbol, ClassReference>();
  private readonly byId = new Map<string, ClassReference>();
  private readonly effects = new Map<ts.SourceFile, boolean>();
  private readonly loadEffect: LoadEffect;
  private unplaced = 0;

  constructor(
    private readonly syntax: Syntax,
    private readonly api: Compiler,
    private readonly root: string,
  ) {
    this.loadEffect = new LoadEffect(syntax);
  }

  of(symbol: ts.Symbol): ClassReference {
    const known = this.bySymbol.get(symbol);
    if (known) return known;
    const declaration = symbol.declarations?.[0];
    const reference = declaration ? this.placed(symbol, declaration) : this.unplacedOf(symbol);
    this.bySymbol.set(symbol, reference);
    return reference;
  }

  /** A symbol with a declaration: its id is the file and the start of the declaration, so every name of it shares one. */
  private placed(symbol: ts.Symbol, declaration: ts.Declaration): ClassReference {
    const { syntax } = this;
    const sourceFile = syntax.sourceFileOf(declaration) as ts.SourceFile;
    const file = relativeToRoot(this.root, syntax.fileNameOf(sourceFile)).replace(/\\/g, '/');
    const id = `${file}#${syntax.spanOf(declaration).start}`;
    const existing = this.byId.get(id);
    if (existing) return existing;
    const reference: ClassReference = { id, name: symbol.getName(), file, path: syntax.fileNameOf(sourceFile) };
    this.describe(reference, symbol);
    if (!syntax.hasFact(sourceFile, 'isDeclarationFile') && this.fileRuns(sourceFile)) reference.loadEffect = true;
    this.byId.set(id, reference);
    return reference;
  }

  /** A symbol with no declaration has no file: its id is `#`, its name and a number, in the order the symbols are met. */
  private unplacedOf(symbol: ts.Symbol): ClassReference {
    this.unplaced += 1;
    const reference: ClassReference = { id: `#${symbol.getName()}:${this.unplaced}`, name: symbol.getName() };
    this.describe(reference, symbol);
    return reference;
  }

  private describe(reference: ClassReference, symbol: ts.Symbol): void {
    const declaredName = this.declaredNameOf(symbol);
    if (declaredName !== undefined) reference.declaredName = declaredName;
    if (this.isGeneric(symbol)) reference.generic = true;
    if ((symbol.flags & this.api.SymbolFlags.Class) !== 0) reference.classBinding = true;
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
  private declaredNameOf(symbol: ts.Symbol): string | undefined {
    if (symbol.getName() !== 'default') return undefined;
    const declaration = symbol.declarations?.[0];
    if (!declaration) return undefined;
    const { syntax } = this;
    if (syntax.is(declaration, 'ClassDeclaration') || syntax.is(declaration, 'FunctionDeclaration')) {
      const name = child(syntax, declaration, 'name');
      if (name) return textOfName(syntax, name);
    }
    return undefined;
  }

  /** A class that declares type parameters, written as a declaration or held by a variable (`providerTypes.ts`). */
  private isGeneric(symbol: ts.Symbol): boolean {
    const { syntax } = this;
    return (symbol.declarations ?? []).some((declaration) => {
      const held = syntax.is(declaration, 'VariableDeclaration') ? child(syntax, declaration, 'initializer') : undefined;
      const written = syntax.is(declaration, 'ClassDeclaration') ? declaration : held && syntax.is(held, 'ClassExpression') ? held : undefined;
      return written !== undefined && children(syntax, written, 'typeParameters').length > 0;
    });
  }
}

/** One set of references per analysis: the compiler it reads with and the root its ids are measured from. */
export function createClassReferences(syntax: Syntax, api: Compiler, root: string): ClassReferences {
  return new References(syntax, api, root);
}
