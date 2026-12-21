import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { TSContext } from '../TSContext';
import { isRecordedView, programOf, type NodeRef, type ParsedFile, type ProgramView, type Semantics, type SymbolRef, type Syntax, type TypeRef } from '../compiler';
import { assertAnalysisContext } from '../model/analysisContext';
import type { TokenManifestEntry, TokenManifestTypeExport } from '../model/tokensManifest';
import { resolveNeoMarkerOf } from './shared/markerProvenance';
import type { CompilerCall, CompilerNode, CompilerProgram, CompilerSourceFile } from './shared/plainFacts';
import { declarationNodes, sourceFileNodes } from './shared/plainFacts';
import { child, children, isKind, parent as parentOf, textOfName } from './shared/syntaxReads';
import { canonicalPartsWith } from './shared/tokenDescriptor';
import { TokenResolverService } from './shared/TokenResolverService';

const PER_FILE_DECLARATION =
  'run the manifest step after declaration emit; bundled declarations are not supported: per-file declaration emit required';

/** The kinds a call is never searched inside of: a function, a class. */
const OPAQUE_KINDS = [
  'ArrowFunction', 'FunctionExpression', 'FunctionDeclaration', 'MethodDeclaration', 'Constructor', 'GetAccessor', 'SetAccessor',
  'MethodSignature', 'ClassDeclaration', 'ClassExpression',
] as const;

/** The kinds a call sits behind and still is the value of the export: `(call)`, `call as T`, `call!`, `call satisfies T`. */
const TRANSPARENT_KINDS = ['ParenthesizedExpression', 'AsExpression', 'NonNullExpression', 'SatisfiesExpression'] as const;

/**
 * `.d.ts` path relative to the package root.
 * `declarationDir` wins over `outDir`. `rootDir` is the source root.
 * The result is what `tsc` emits for that source file.
 */
export function declarationEmitPath(
  program: CompilerProgram,
  fileName: string,
  packageRoot: string,
): string {
  const options = program.getCompilerOptions();
  const rootDir = options.rootDir;
  const emitDir = options.declarationDir ?? options.outDir;
  if (!rootDir || !emitDir) {
    throw new Error('tsconfig rootDir and outDir or declarationDir are required for exportPath');
  }
  const sourceRel = path.relative(rootDir, fileName);
  const declarationRel = sourceRel.replace(/\.tsx?$/, '.d.ts');
  const absolute = path.join(emitDir, declarationRel);
  const relative = path.relative(packageRoot, absolute).split(path.sep).join('/');
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`declaration path escapes the package: ${relative}`);
  }
  return relative;
}

/** Reads the exported `useInterface` calls of one program. The reads on the tree go through `syntax`. */
class Collection {
  constructor(
    private readonly syntax: Syntax,
    private readonly program: CompilerProgram,
    private readonly view: ProgramView,
    private readonly packageRoot: string,
    private readonly root: string,
  ) {
    this.semantics = view.semantics;
  }

  private readonly semantics: Semantics;

  entries(): TokenManifestEntry[] {
    const { syntax } = this;
    const resolver = TokenResolverService.of(this.semantics, this.root, undefined, { syntax });
    const tokens: TokenManifestEntry[] = [];
    for (const sourceFile of sourceFileNodes(this.view)) {
      if (syntax.hasFact(sourceFile, 'isDeclarationFile')) continue;
      const visit = (node: NodeRef): void => {
        if (OPAQUE_KINDS.some((kind) => syntax.is(node, kind))) return;
        if (syntax.is(node, 'CallExpression') && resolveNeoMarkerOf(syntax, this.semantics, node as CompilerCall) === 'useInterface') {
          const entry = this.entryOf(node as CompilerCall, sourceFile, resolver);
          if (entry) tokens.push(entry);
        }
        syntax.forEachChild(node, visit);
      };
      visit(sourceFile);
    }
    tokens.sort((left, right) =>
      left.exportPath.localeCompare(right.exportPath) || left.exportName.localeCompare(right.exportName));
    return tokens;
  }

  private entryOf(node: CompilerCall, sourceFile: CompilerSourceFile, resolver: TokenResolverService): TokenManifestEntry | undefined {
    const { syntax, semantics } = this;
    if (this.isDefaultExportCall(node)) throw new Error('export default tokens are not supported');
    const holder = this.exportedObjectName(node);
    if (holder) throw new Error(`tokens held inside an exported object are not supported: ${holder}`);
    const exportName = this.exportNameOfCall(node);
    const typeNode = children<CompilerNode>(syntax, node, 'typeArguments')[0];
    if (!exportName || !typeNode) return undefined;
    const type = semantics.typeFromTypeNode(typeNode);
    const parts = canonicalPartsWith(syntax, semantics, type, { root: this.root });
    const entry: TokenManifestEntry = {
      exportPath: declarationEmitPath(this.program, syntax.fileNameOf(sourceFile), this.packageRoot),
      exportName,
      runtimeKey: resolver.getTypeId(type),
      descriptor: parts.descriptor,
    };
    const typeExport = this.typeExportOf(type);
    if (typeExport) entry.typeExport = typeExport;
    return entry;
  }

  /** The variable declaration that holds `node` as its initializer, and whose name is an identifier. */
  private holderOf(node: NodeRef): NodeRef | undefined {
    const { syntax } = this;
    const holder = parentOf(syntax, node);
    if (!holder || !syntax.is(holder, 'VariableDeclaration')) return undefined;
    const name = child(syntax, holder, 'name');
    if (!name || !syntax.is(name, 'Identifier')) return undefined;
    return child(syntax, holder, 'initializer') === node ? holder : undefined;
  }

  /** `export const X = ...`: the export keyword sits on the statement that holds the list that holds the declaration. */
  private isExportedVariable(declaration: NodeRef): boolean {
    const { syntax } = this;
    const list = parentOf(syntax, declaration);
    const statement = list ? parentOf(syntax, list) : undefined;
    return statement !== undefined && syntax.hasModifier(statement, 'export');
  }

  /** `export { X }` and `export { X as Y }` in this file. A `from` clause is another module. */
  private reexportName(file: NodeRef, localName: string): string | undefined {
    const { syntax } = this;
    for (const statement of children(syntax, file, 'statements')) {
      if (!syntax.is(statement, 'ExportDeclaration') || child(syntax, statement, 'moduleSpecifier')) continue;
      const clause = child(syntax, statement, 'exportClause');
      if (!clause || !syntax.is(clause, 'NamedExports')) continue;
      for (const element of children(syntax, clause, 'elements')) {
        const name = child(syntax, element, 'name');
        const local = child(syntax, element, 'propertyName') ?? name;
        if (textOfName(syntax, local) === localName) return textOfName(syntax, name);
      }
    }
    return undefined;
  }

  private exportNameOfCall(node: NodeRef): string | undefined {
    const { syntax } = this;
    const holder = this.holderOf(node);
    if (!holder) return undefined;
    const name = textOfName(syntax, child(syntax, holder, 'name'));
    if (this.isExportedVariable(holder)) return name;
    return this.reexportName(syntax.sourceFileOf(holder), name);
  }

  private isDefaultExportCall(node: NodeRef): boolean {
    const { syntax } = this;
    let current: NodeRef = node;
    for (;;) {
      const above = parentOf(syntax, current);
      if (!above || !TRANSPARENT_KINDS.some((kind) => syntax.is(above, kind))) return above !== undefined && syntax.is(above, 'ExportAssignment');
      current = above;
    }
  }

  /** Name of an exported object that holds the call. Unexported objects are skipped. */
  private exportedObjectName(node: NodeRef): string | undefined {
    const { syntax } = this;
    let current: NodeRef = node;
    let sawObject = false;
    for (;;) {
      const above = parentOf(syntax, current);
      if (!above) return undefined;
      if (OPAQUE_KINDS.some((kind) => syntax.is(above, kind))) return undefined;
      if (syntax.is(above, 'ObjectLiteralExpression')) sawObject = true;
      if (sawObject && syntax.is(above, 'VariableDeclaration')) {
        const name = child(syntax, above, 'name');
        if (!name || !syntax.is(name, 'Identifier')) {
          current = above;
          continue;
        }
        const text = textOfName(syntax, name);
        if (this.isExportedVariable(above) || this.reexportName(syntax.sourceFileOf(above), text) !== undefined) return text;
        return undefined;
      }
      current = above;
    }
  }

  private typeArgumentsOf(type: TypeRef): readonly TypeRef[] {
    if (this.semantics.targetOf(type)) return this.semantics.typeArgumentsOf(type);
    return this.semantics.aliasOf(type)?.typeArguments ?? [];
  }

  private resolveAlias(symbol: SymbolRef): SymbolRef {
    return this.semantics.symbolIs(symbol, 'alias') ? this.semantics.aliasedSymbol(symbol) : symbol;
  }

  private typeExportOf(type: TypeRef): TokenManifestTypeExport | undefined {
    const { syntax, program } = this;
    if (this.typeArgumentsOf(type).length > 0) return undefined;
    const symbol = this.semantics.aliasOf(type)?.symbol ?? this.semantics.symbolOfType(type);
    if (!symbol) return undefined;
    const resolved = this.resolveAlias(symbol);
    const declaration = declarationNodes(this.semantics, resolved).find((node) => {
      const file = syntax.sourceFileOf(node);
      return !syntax.hasFact(file, 'isDeclarationFile') && program.getSourceFile(syntax.fileNameOf(file)) !== undefined;
    });
    if (!declaration) return undefined;
    const sourceFile = syntax.sourceFileOf(declaration) as CompilerSourceFile;
    const fileSymbol = this.semantics.symbolAt(sourceFile);
    if (!fileSymbol) return undefined;
    const resolvedDecls = new Set(declarationNodes(this.semantics, resolved));
    for (const exported of this.semantics.exportsOf(fileSymbol)) {
      const target = this.resolveAlias(exported);
      const same = target === resolved || (declarationNodes(this.semantics, target)).some((node) => resolvedDecls.has(node));
      if (!same) continue;
      return {
        exportPath: declarationEmitPath(program, syntax.fileNameOf(sourceFile), this.packageRoot),
        exportName: this.semantics.nameOf(exported),
      };
    }
    return undefined;
  }
}

/** `export { X }`, a variable or any named declaration of a `.d.ts` file: does it export `exportName`? */
function declarationExportsName(parse: ParseFile, file: string, exportName: string): boolean {
  if (!existsSync(file)) return false;
  const { syntax, root: source } = parse(file, readFileSync(file, 'utf8'));
  for (const statement of children(syntax, source, 'statements')) {
    const clause = syntax.is(statement, 'ExportDeclaration') ? child(syntax, statement, 'exportClause') : undefined;
    if (clause && syntax.is(clause, 'NamedExports')) {
      if (children(syntax, clause, 'elements').some((element) => textOfName(syntax, child(syntax, element, 'name')) === exportName)) return true;
    }
    if (!syntax.hasModifier(statement, 'export')) continue;
    if (syntax.is(statement, 'VariableStatement') && variableNames(syntax, statement).includes(exportName)) return true;
    const name = child(syntax, statement, 'name');
    if (name && syntax.is(name, 'Identifier') && textOfName(syntax, name) === exportName) return true;
  }
  return false;
}

/** The identifiers a `var`, `let` or `const` statement declares. */
function variableNames(syntax: Syntax, statement: NodeRef): string[] {
  const names: string[] = [];
  syntax.forEachChild(statement, (list) => {
    if (!isKind(syntax, list, 'VariableDeclarationList')) return;
    syntax.forEachChild(list, (declaration) => {
      const name = isKind(syntax, declaration, 'VariableDeclaration') ? child(syntax, declaration, 'name') : undefined;
      if (name && syntax.is(name, 'Identifier')) names.push(textOfName(syntax, name));
    });
  });
  return names;
}

/** Reads a `.d.ts` file with the compiler in use: a native tree cannot be read by the classic module. */
type ParseFile = (file: string, text: string) => ParsedFile;

/** The classic parse: the active TypeScript module. */
function classicParse(file: string, text: string): ParsedFile {
  const { ts } = TSContext;
  return { syntax: TSContext.syntax(), root: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) };
}

function assertPerFileDeclarations(parse: ParseFile, packageRoot: string, tokens: TokenManifestEntry[]): void {
  const seen = new Set<string>();
  const check = (exportPath: string, exportName: string): void => {
    const key = `${exportPath}\0${exportName}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (!declarationExportsName(parse, path.join(packageRoot, exportPath), exportName)) {
      throw new Error(`${PER_FILE_DECLARATION} (${exportPath}#${exportName})`);
    }
  };
  for (const token of tokens) {
    check(token.exportPath, token.exportName);
    if (token.typeExport) check(token.typeExport.exportPath, token.typeExport.exportName);
  }
}

/**
 * The entries of the tokens manifest: one per exported `useInterface` call of the program, sorted by path then name.
 * `root` is the descriptor origin: the build gives the tsconfig directory. A package whose declarations are not emitted
 * file by file is refused. `writeTokensManifest` (generator) writes the entries; it reads no program.
 * `parse` reads the `.d.ts` files with the compiler binding in use (`CompilerBinding.parseFile`); absent, the classic parse.
 * @throws TypeError when `root` is missing or empty.
 */
export function collectTokenEntries(
  source: CompilerProgram | ProgramView,
  packageRoot: string,
  root: string,
  parse: ParseFile = classicParse,
): TokenManifestEntry[] {
  assertAnalysisContext({ root, validation: 'strict' });
  // A view a binding made reads with its own syntax; the active TypeScript module (classic) cannot read a native tree.
  const recorded = isRecordedView(source);
  const syntax = recorded ? source.syntax : TSContext.syntax();
  const program = programOf(source);
  const view = recorded ? source : TSContext.view(program);
  const tokens = new Collection(syntax, program, view, packageRoot, root).entries();
  assertPerFileDeclarations(parse, packageRoot, tokens);
  return tokens;
}
