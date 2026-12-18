import type * as ts from 'typescript';
import type { AnalysisError, ClassReference, DependencyGraph, SourceOrigin } from '../../model/graph';
import { relativeToRoot } from './projectRelative';

type Compiler = typeof ts;

/**
 * The plain facts the generator derives from the compiler objects of the graph model (#315): the class reference of a
 * symbol, where a node sits, and the position of an error. Dual write: the compiler object stays beside each fact.
 */

/** File, start and length of the exact text `node.getText(sourceFile)` returns. `file` is the name the program holds. */
export function originOf(node: ts.Node): SourceOrigin {
  const sourceFile = node.getSourceFile();
  const start = node.getStart(sourceFile);
  return { file: sourceFile.fileName, start, length: node.getEnd() - start };
}

/**
 * Writes `origin`, `line` and `character` (both 0-based, of the start of the node) on each error, as the build error
 * of `registrationErrors.ts` computes them. An error that already holds them keeps them. Returns the same list.
 */
export function stampErrors<T extends readonly AnalysisError[]>(errors: T): T {
  for (const error of errors) {
    if (error.origin !== undefined) continue;
    const origin = originOf(error.node);
    const position = error.sourceFile.getLineAndCharacterOfPosition(origin.start);
    error.origin = origin;
    error.line = position.line;
    error.character = position.character;
  }
  return errors;
}

/** Stamps the errors a graph collected. Returns the same graph. */
export function stampGraph(graph: DependencyGraph): DependencyGraph {
  if (graph.errors) stampErrors(graph.errors);
  return graph;
}

/** The plain reference of a class symbol. One symbol gives one object, and one declaration gives one object. */
export interface ClassReferences {
  of(symbol: ts.Symbol): ClassReference;
}

/**
 * Whether the statements of a file are all pure declarations. A copy of the generator's rule
 * (`Generator.ts` `hasTopLevelEffect`, ADR006 lines 35-38) that takes the compiler as a value: the generator is a layer
 * that never imports the analyzer, and #316 deletes its copy.
 */
class LoadEffect {
  constructor(private readonly api: Compiler) {}

  of(file: ts.SourceFile): boolean {
    return file.statements.some((statement) => !this.pure(statement));
  }

  private pure(statement: ts.Statement): boolean {
    const { api } = this;
    if (api.isInterfaceDeclaration(statement) || api.isTypeAliasDeclaration(statement) || api.isFunctionDeclaration(statement)) return true;
    if (api.isImportDeclaration(statement)) return this.importIsTypeOnly(statement);
    if (api.isExportDeclaration(statement)) return this.exportIsTypeOnly(statement);
    if (api.isClassDeclaration(statement)) return !this.classRuns(statement);
    return false;
  }

  private importIsTypeOnly(statement: ts.ImportDeclaration): boolean {
    const clause = statement.importClause;
    if (!clause || clause.name) return false;
    if (clause.isTypeOnly) return true;
    const named = clause.namedBindings;
    if (!named || !this.api.isNamedImports(named)) return false;
    return named.elements.length > 0 && named.elements.every((element) => element.isTypeOnly);
  }

  private exportIsTypeOnly(statement: ts.ExportDeclaration): boolean {
    if (statement.isTypeOnly) return true;
    const clause = statement.exportClause;
    if (!clause || !this.api.isNamedExports(clause)) return false;
    return clause.elements.length > 0 && clause.elements.every((element) => element.isTypeOnly);
  }

  private classRuns(statement: ts.ClassDeclaration): boolean {
    const { api } = this;
    if (this.decorated(statement) || this.definitionRuns(statement)) return true;
    for (const member of statement.members) {
      if (this.decorated(member) || api.isClassStaticBlockDeclaration(member)) return true;
      if (!api.isPropertyDeclaration(member) || !member.initializer) continue;
      if ((api.getCombinedModifierFlags(member) & api.ModifierFlags.Static) !== 0) return true;
    }
    return false;
  }

  /** A heritage call, a non-literal computed name, or a parameter decorator runs when the class is defined. */
  private definitionRuns(statement: ts.ClassDeclaration): boolean {
    const { api } = this;
    for (const clause of statement.heritageClauses ?? []) {
      if (clause.token !== api.SyntaxKind.ExtendsKeyword) continue;
      if (clause.types.some((typeNode) => !this.heritageIsStable(typeNode.expression))) return true;
    }
    for (const member of statement.members) {
      if (api.isConstructorDeclaration(member)) {
        if (member.parameters.some((parameter) => this.decorated(parameter))) return true;
        continue;
      }
      const name = this.namedMember(member);
      if (name && this.computedNameRuns(name)) return true;
    }
    return false;
  }

  private heritageIsStable(expression: ts.Expression): boolean {
    if (this.api.isIdentifier(expression)) return true;
    if (!this.api.isPropertyAccessExpression(expression)) return false;
    return this.heritageIsStable(expression.expression);
  }

  private namedMember(member: ts.ClassElement): ts.PropertyName | undefined {
    const { api } = this;
    if (api.isPropertyDeclaration(member) || api.isMethodDeclaration(member) || api.isGetAccessorDeclaration(member) || api.isSetAccessorDeclaration(member)) {
      return member.name;
    }
    return undefined;
  }

  private computedNameRuns(name: ts.PropertyName): boolean {
    const { api } = this;
    if (!api.isComputedPropertyName(name)) return false;
    const expression = name.expression;
    return !(api.isStringLiteral(expression) || api.isNumericLiteral(expression) || api.isNoSubstitutionTemplateLiteral(expression));
  }

  private decorated(node: ts.Node): boolean {
    if (!this.api.canHaveDecorators(node)) return false;
    return (this.api.getDecorators(node)?.length ?? 0) > 0;
  }
}

class References implements ClassReferences {
  private readonly bySymbol = new WeakMap<ts.Symbol, ClassReference>();
  private readonly byId = new Map<string, ClassReference>();
  private readonly effects = new Map<ts.SourceFile, boolean>();
  private readonly loadEffect: LoadEffect;
  private unplaced = 0;

  constructor(
    private readonly api: Compiler,
    private readonly root: string,
  ) {
    this.loadEffect = new LoadEffect(api);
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
    const sourceFile = declaration.getSourceFile();
    const file = relativeToRoot(this.root, sourceFile.fileName).replace(/\\/g, '/');
    const id = `${file}#${declaration.getStart(sourceFile)}`;
    const existing = this.byId.get(id);
    if (existing) return existing;
    const reference: ClassReference = { id, name: symbol.getName(), file };
    this.describe(reference, symbol);
    if (!sourceFile.isDeclarationFile && this.fileRuns(sourceFile)) reference.loadEffect = true;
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
    if (this.api.isClassDeclaration(declaration) && declaration.name) return declaration.name.text;
    if (this.api.isFunctionDeclaration(declaration) && declaration.name) return declaration.name.text;
    return undefined;
  }

  /** A class that declares type parameters, written as a declaration or held by a variable (`providerTypes.ts`). */
  private isGeneric(symbol: ts.Symbol): boolean {
    const { api } = this;
    return (symbol.declarations ?? []).some((declaration) => {
      const held = api.isVariableDeclaration(declaration) ? declaration.initializer : undefined;
      const written = api.isClassDeclaration(declaration) ? declaration : held && api.isClassExpression(held) ? held : undefined;
      return (written?.typeParameters?.length ?? 0) > 0;
    });
  }
}

/** One set of references per analysis: the compiler it reads with and the root its ids are measured from. */
export function createClassReferences(api: Compiler, root: string): ClassReferences {
  return new References(api, root);
}
