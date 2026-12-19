import * as ts from 'typescript';
import type { CompilerTable } from '../../src/analyzer/compilerTable';
import { relativeToRoot } from '../../src/analyzer/shared/projectRelative';
import type {
  AnalysisError,
  DependencyGraph,
  DependencyNode,
  ServiceDefinition,
  SourceOrigin,
} from '../../src/model/graph';

/**
 * The plain facts as a test reads them. They are written here, beside the model types, so that a test states what
 * it expects of the model and does not follow it: a renamed field of the model fails the comparison, not the compile.
 */
export interface PlainClass {
  id: string;
  name: string;
  file?: string;
  declaredName?: string;
  generic?: true;
  classBinding?: true;
  loadEffect?: true;
}
export type PlainService = ServiceDefinition & {
  implementationClass?: PlainClass;
  tokenClass?: PlainClass;
  registrationOrigin?: SourceOrigin;
  tokenPropertyOrigin?: SourceOrigin;
};
export type PlainGraph = DependencyGraph & { parentClassTokens?: Map<string, PlainClass> };
export type PlainError = AnalysisError & { origin?: SourceOrigin; line?: number; character?: number };

/**
 * The comparison of the plain facts of a graph with the values the generator derives from the compiler objects
 * (#315). The "derived" side calls or mirrors today's generator code; each mirror cites `file:line` of the base.
 * Nothing here reads a plain field to compute a derived one.
 */

export interface Difference {
  where: string;
  field: string;
  plain: unknown;
  derived: unknown;
}

export interface Comparison {
  /** How many plain values were compared with a derived value. */
  compared: number;
  differences: Difference[];
}

export function emptyComparison(): Comparison {
  return { compared: 0, differences: [] };
}

function slashed(file: string): string {
  return file.replace(/\\/g, '/');
}

// ---- Mirror of packages/core/src/generator/Generator.ts:1366-1458 (hasTopLevelEffect and what it calls) ----

function decorated(node: ts.Node): boolean {
  if (!ts.canHaveDecorators(node)) return false;
  return (ts.getDecorators(node)?.length ?? 0) > 0;
}

function importIsTypeOnly(statement: ts.ImportDeclaration): boolean {
  const clause = statement.importClause;
  if (!clause || clause.name) return false;
  if (clause.isTypeOnly) return true;
  const named = clause.namedBindings;
  if (!named || !ts.isNamedImports(named)) return false;
  return named.elements.length > 0 && named.elements.every((element) => element.isTypeOnly);
}

function exportIsTypeOnly(statement: ts.ExportDeclaration): boolean {
  if (statement.isTypeOnly) return true;
  const clause = statement.exportClause;
  if (!clause || !ts.isNamedExports(clause)) return false;
  return clause.elements.length > 0 && clause.elements.every((element) => element.isTypeOnly);
}

function heritageIsStable(expression: ts.Expression): boolean {
  if (ts.isIdentifier(expression)) return true;
  if (!ts.isPropertyAccessExpression(expression)) return false;
  return heritageIsStable(expression.expression);
}

function computedNameRuns(name: ts.PropertyName): boolean {
  if (!ts.isComputedPropertyName(name)) return false;
  const expression = name.expression;
  return !(ts.isStringLiteral(expression) || ts.isNumericLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression));
}

function memberName(member: ts.ClassElement): ts.PropertyName | undefined {
  if (
    ts.isPropertyDeclaration(member)
    || ts.isMethodDeclaration(member)
    || ts.isGetAccessorDeclaration(member)
    || ts.isSetAccessorDeclaration(member)
  ) {
    return member.name;
  }
  return undefined;
}

function definitionRunsAtLoad(statement: ts.ClassDeclaration): boolean {
  for (const clause of statement.heritageClauses ?? []) {
    if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
    if (clause.types.some((typeNode) => !heritageIsStable(typeNode.expression))) return true;
  }
  for (const member of statement.members) {
    if (ts.isConstructorDeclaration(member)) {
      if (member.parameters.some((parameter) => decorated(parameter))) return true;
      continue;
    }
    const name = memberName(member);
    if (name && computedNameRuns(name)) return true;
  }
  return false;
}

function classRunsAtLoad(statement: ts.ClassDeclaration): boolean {
  if (decorated(statement) || definitionRunsAtLoad(statement)) return true;
  for (const member of statement.members) {
    if (decorated(member) || ts.isClassStaticBlockDeclaration(member)) return true;
    if (!ts.isPropertyDeclaration(member) || !member.initializer) continue;
    if ((ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static) !== 0) return true;
  }
  return false;
}

function pureTopLevel(statement: ts.Statement): boolean {
  if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isFunctionDeclaration(statement)) return true;
  if (ts.isImportDeclaration(statement)) return importIsTypeOnly(statement);
  if (ts.isExportDeclaration(statement)) return exportIsTypeOnly(statement);
  if (ts.isClassDeclaration(statement)) return !classRunsAtLoad(statement);
  return false;
}

/** The generator's `hasTopLevelEffect(file)` (Generator.ts:1366): some statement is not a pure declaration. */
export function generatorHasTopLevelEffect(file: ts.SourceFile): boolean {
  return file.statements.some((statement) => !pureTopLevel(statement));
}

// ---- Derived class facts ----

/** Generator.ts:74-81: the name written at a default declaration. */
function declaredNameOf(symbol: ts.Symbol): string | undefined {
  if (symbol.getName() !== 'default') return undefined;
  const declaration = symbol.declarations?.[0];
  if (!declaration) return undefined;
  if ((ts.isClassDeclaration(declaration) || ts.isFunctionDeclaration(declaration)) && declaration.name) return declaration.name.text;
  return undefined;
}

/** providerTypes.ts:38-44 `isGenericClass`. */
function isGenericClass(symbol: ts.Symbol): boolean {
  return (symbol.declarations ?? []).some((declaration) => {
    const held = ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined;
    const written = ts.isClassDeclaration(declaration) ? declaration : held && ts.isClassExpression(held) ? held : undefined;
    return (written?.typeParameters?.length ?? 0) > 0;
  });
}

/** What the generator derives from a class symbol today. `id` is `file#start` of the first declaration. */
export function derivedClass(symbol: ts.Symbol, root: string): Partial<PlainClass> {
  const declaration = symbol.declarations?.[0];
  const sourceFile = declaration?.getSourceFile();
  const file = sourceFile ? slashed(relativeToRoot(root, sourceFile.fileName)) : undefined;
  const loadEffect = sourceFile !== undefined && !sourceFile.isDeclarationFile && generatorHasTopLevelEffect(sourceFile);
  return {
    id: declaration && file !== undefined ? `${file}#${declaration.getStart(sourceFile)}` : undefined,
    name: symbol.getName(),
    file,
    declaredName: declaredNameOf(symbol),
    // providerTypes.ts:58-60 `isClassBinding`
    generic: isGenericClass(symbol) ? true : undefined,
    classBinding: (symbol.flags & ts.SymbolFlags.Class) !== 0 ? true : undefined,
    loadEffect: loadEffect ? true : undefined,
  };
}

/** GraphValidator.ts:235 `tokenPropertyOf`: the last `token` property of an object literal registration. */
function tokenPropertyOf(registration: ts.Node): ts.Node | undefined {
  if (!ts.isObjectLiteralExpression(registration)) return undefined;
  let found: ts.Node | undefined;
  for (const property of registration.properties) {
    if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === 'token') found = property;
  }
  return found;
}

/** registrationErrors.ts:21-25 and InjectionParser.ts:13 `originOf`: start of the text, length of the text. */
export function derivedOrigin(node: ts.Node): SourceOrigin {
  const sourceFile = node.getSourceFile();
  const start = node.getStart(sourceFile);
  return { file: sourceFile.fileName, start, length: node.getEnd() - start };
}

/** registrationErrors.ts:21-25: 0-based line and character of the start of the node. */
export function derivedPosition(error: AnalysisError): { line: number; character: number } {
  const position = error.sourceFile.getLineAndCharacterOfPosition(error.node.getStart(error.sourceFile));
  return { line: position.line, character: position.character };
}

// ---- The walk ----

const CLASS_FIELDS = ['id', 'name', 'file', 'declaredName', 'generic', 'classBinding', 'loadEffect'] as const;

class Walk {
  readonly result = emptyComparison();
  private readonly idOfSymbol = new Map<ts.Symbol, string>();
  private readonly symbolOfId = new Map<string, ts.Symbol>();
  private readonly objectOfId = new Map<string, PlainClass>();

  constructor(
    private readonly root: string,
    private readonly table: CompilerTable,
  ) {}

  private same(where: string, field: string, plain: unknown, derived: unknown): void {
    this.result.compared += 1;
    if (JSON.stringify(plain) !== JSON.stringify(derived)) this.result.differences.push({ where, field, plain, derived });
  }

  classOf(where: string, symbol: ts.Symbol | undefined, plain: PlainClass | undefined): void {
    this.same(where, 'present', plain !== undefined, symbol !== undefined);
    if (!symbol || !plain) return;
    const derived = derivedClass(symbol, this.root);
    for (const field of CLASS_FIELDS) {
      if (field === 'id' && derived.id === undefined) continue;
      this.same(where, field, plain[field], derived[field]);
    }
    // One symbol, one id; one id, one symbol and one object.
    const knownId = this.idOfSymbol.get(symbol);
    this.same(where, 'one id per symbol', true, knownId === undefined || knownId === plain.id);
    this.idOfSymbol.set(symbol, plain.id);
    const knownSymbol = this.symbolOfId.get(plain.id);
    this.same(where, 'one symbol per id', true, knownSymbol === undefined || knownSymbol === symbol);
    this.symbolOfId.set(plain.id, knownSymbol ?? symbol);
    const knownObject = this.objectOfId.get(plain.id);
    this.same(where, 'one object per id', true, knownObject === undefined || knownObject === plain);
    this.objectOfId.set(plain.id, knownObject ?? plain);
  }

  service(where: string, definition: ServiceDefinition): void {
    const service = definition as PlainService;
    this.classOf(`${where} implementation`, this.table.implementationSymbol(definition) as ts.Symbol | undefined, service.implementationClass);
    this.classOf(`${where} token`, this.table.tokenSymbol(definition) as ts.Symbol | undefined, service.tokenClass);
    const node = this.table.registrationNode(definition);
    this.same(where, 'registrationOrigin', service.registrationOrigin, node ? derivedOrigin(node) : undefined);
    const property = node ? tokenPropertyOf(node) : undefined;
    this.same(where, 'tokenPropertyOrigin', service.tokenPropertyOrigin, property ? derivedOrigin(property) : undefined);
  }

  node(where: string, node: DependencyNode): void {
    this.service(where, node.service);
  }

  error(where: string, failure: AnalysisError): void {
    const error = failure as PlainError;
    const node = error.node;
    this.same(where, 'origin', error.origin, node ? derivedOrigin(node) : undefined);
    const position = derivedPosition(error);
    this.same(where, 'line', error.line, position.line);
    this.same(where, 'character', error.character, position.character);
  }

  graph(where: string, built: DependencyGraph): void {
    const graph = built as PlainGraph;
    for (const [id, node] of graph.nodes) this.node(`${where} node ${id}`, node);
    for (const [id, nodes] of graph.multiNodes ?? []) nodes.forEach((node, index) => this.node(`${where} multi ${id}[${index}]`, node));
    const plain = graph.parentClassTokens;
    const symbols = new Map<string, ts.Symbol>();
    for (const id of plain?.keys() ?? []) {
      const symbol = this.table.parentClassTokenSymbol(built, id) as ts.Symbol | undefined;
      if (symbol) symbols.set(id, symbol);
    }
    this.same(where, 'parentClassTokens keys', [...(plain?.keys() ?? [])].sort(), [...symbols.keys()].sort());
    for (const [id, symbol] of symbols) this.classOf(`${where} parent token ${id}`, symbol, plain?.get(id));
    (graph.errors ?? []).forEach((error, index) => this.error(`${where} graph error ${index}`, error));
  }
}

/** Compares every plain fact of the graphs and the errors with the value derived from the compiler object. */
export function comparePlainFacts(
  root: string,
  graphs: readonly DependencyGraph[],
  errors: readonly AnalysisError[] = [],
  table: CompilerTable,
): Comparison {
  const walk = new Walk(root, table);
  graphs.forEach((graph, index) => walk.graph(`graph ${index}`, graph));
  errors.forEach((error, index) => walk.error(`error ${index}`, error));
  return walk.result;
}
