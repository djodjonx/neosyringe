import type { ts } from '../shared/plainFacts';
import { declarationNodes } from '../shared/plainFacts';
import type { Syntax, Semantics, SourceFileRef, SymbolRef } from '../../compiler';
import type { CopiedBinding, UnboundReads } from '../types';
import type { ModuleExports } from '../shared/moduleExports';
import { child, parent as optionalParent } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';
import { eachChild, sourceFileOf } from './syntaxReaders';

/** The parent of a node that is not a source file: it always has one. */
function parentOf(syntax: Syntax, node: ts.Node): ts.Node {
  return optionalParent<ts.Node>(syntax, node) as ts.Node;
}

/**
 * Text whose meaning is the place it is written in: a relative `import()` or `require()`, `import.meta` and the CommonJS names
 * of the file. The environment of Vite (`import.meta.env`) is the same everywhere. A match inside a string or a comment is harmless:
 * the function is then read from its partial, which is right for every function.
 */
const PLACE_READ = /\b(?:import|require)\s*\(\s*(?:\/\*[^]*?\*\/\s*)*["'`]\.|\bimport\s*\.\s*meta\b(?!\s*\.\s*env\b)|\b__(?:dirname|filename)\b/;

function isTopLevel(syntax: Syntax, declaration: ts.Declaration): boolean {
  if (syntax.parentOf(declaration) === sourceFileOf(syntax, declaration)) return true;
  const parent = parentOf(syntax, declaration);
  return syntax.is(declaration, 'VariableDeclaration')
    && syntax.is(parent, 'VariableDeclarationList')
    && syntax.parentOf(parentOf(syntax, parent)) === sourceFileOf(syntax, declaration);
}

/** What a factory reads outside its own text: the names another file can import, and what none can. */
export interface CopiedReads {
  factoryBindings?: CopiedBinding[];
  factoryUnbound?: UnboundReads;
}

/**
 * The names `expression` reads that its own file binds and that it does not declare itself, with the module
 * that exports each one. A name its file binds and that no module of the project exports (a package, a `node:` module, a
 * declaration the file keeps to itself) goes to `unbound`: a copy of the text in another file cannot read it. A module-less
 * name (a global, a lib type) is in scope everywhere: it is neither.
 */
export function copiedReads(syntax: Syntax, semantics: Semantics, exports: ModuleExports, expression: ts.Expression): CopiedReads {
  const sourceFile = sourceFileOf(syntax, expression);
  const { start, end } = syntax.spanOf(expression);
  const found = new Map<string, {
    file: string;
    exportName?: string;
    localName?: string;
    ranges: Array<{ start: number; end: number; shorthand?: string; type?: true }>;
  }>();
  const unbound: Array<{ start: number; end: number; type?: true }> = [];
  /** A read in a position TypeScript erases: a type reference, a `typeof` query, an `implements` or interface `extends` clause. */
  const inTypePosition = (node: ts.Identifier): boolean => {
    let current: ts.Node = node;
    while (syntax.is(parentOf(syntax, current), 'QualifiedName') && child(syntax, parentOf(syntax, current), 'left') === current) current = parentOf(syntax, current);
    const parent = parentOf(syntax, current);
    if (syntax.is(parent, 'TypeReference')) return child(syntax, parent, 'typeName') === current;
    if (syntax.is(parent, 'TypeQuery')) return child(syntax, parent, 'exprName') === current;
    if (syntax.is(parent, 'ExpressionWithTypeArguments')) {
      const clause = parentOf(syntax, parent);
      return syntax.is(clause, 'HeritageClause')
        && (syntax.tokenOf(clause) === 'ImplementsKeyword' || syntax.is(parentOf(syntax, clause), 'InterfaceDeclaration'));
    }
    return false;
  };
  const isNameOnly = (node: ts.Identifier): boolean => {
    const parent = parentOf(syntax, node);
    if (syntax.is(parent, 'PropertyAccessExpression')) return child(syntax, parent, 'name') === node;
    if (syntax.is(parent, 'QualifiedName')) return child(syntax, parent, 'right') === node;
    if (syntax.is(parent, 'BindingElement')) return child(syntax, parent, 'propertyName') === node;
    if (syntax.is(parent, 'PropertyAssignment') || syntax.is(parent, 'MethodDeclaration') || syntax.is(parent, 'PropertyDeclaration')
      || syntax.is(parent, 'PropertySignature') || syntax.is(parent, 'MethodSignature') || syntax.is(parent, 'GetAccessor')
      || syntax.is(parent, 'SetAccessor') || syntax.is(parent, 'EnumMember') || syntax.is(parent, 'NamedTupleMember')) {
      return child(syntax, parent, 'name') === node;
    }
    return syntax.is(parent, 'LabeledStatement') || syntax.isIn(parent, 'BreakOrContinueStatement') || syntax.is(parent, 'JsxAttribute');
  };
  const exportNameOf = (file: SourceFileRef, target: SymbolRef): string | undefined => {
    const moduleSymbol = semantics.symbolAt(file);
    if (!moduleSymbol) return undefined;
    for (const exported of semantics.exportsOf(moduleSymbol)) {
      const resolved = semantics.symbolIs(exported, 'alias') ? semantics.aliasedSymbol(exported) : exported;
      if (resolved === target) return semantics.nameOf(exported);
    }
    return undefined;
  };
  /** The export a copy can import `target` by. A type is given by any export, a value by one that is not written `type`. */
  const importableName = (file: SourceFileRef, declaration: ts.Declaration, target: SymbolRef, type: boolean): string | undefined => {
    if (!isTopLevel(syntax, declaration)) return undefined;
    const name = exportNameOf(file, target);
    if (name === undefined || type) return name;
    return exports.valueName(semantics.symbolAt(file), target, name);
  };
  const visit = (node: ts.Node): void => {
    if (isKind(syntax, node, 'Identifier') && !isNameOnly(node)) read(node);
    eachChild(syntax, node, visit);
  };
  const read = (node: ts.Identifier): void => {
    const shorthand = syntax.is(parentOf(syntax, node), 'ShorthandPropertyAssignment') && child(syntax, parentOf(syntax, node), 'name') === node;
    const symbol = shorthand
      ? semantics.shorthandValueSymbol(parentOf(syntax, node))
      : semantics.symbolAt(node);
    if (!symbol) return;
    const here = declarationNodes(semantics, symbol).filter((declaration) => sourceFileOf(syntax, declaration) === sourceFile);
    if (here.some((declaration) => syntax.spanOf(declaration).start >= start && syntax.spanOf(declaration).end <= end)) return;
    const type = inTypePosition(node);
    const target = semantics.symbolIs(symbol, 'alias') ? semantics.aliasedSymbol(symbol) : symbol;
    const declaration = declarationNodes(semantics, target)[0];
    const declaringFile = declaration && (isKind(syntax, declaration, 'SourceFile') ? declaration : sourceFileOf(syntax, declaration));
    const usable = declaration !== undefined && declaringFile !== undefined
      && !syntax.hasFact(declaringFile, 'isDeclarationFile')
      && !syntax.fileNameOf(declaringFile).includes('/node_modules/')
      && syntax.hasFact(declaringFile, 'isExternalModule');
    const wholeModule = usable && syntax.is(declaration, 'SourceFile');
    const exportName = usable && !wholeModule ? importableName(declaringFile, declaration, target, type) : undefined;
    if (!usable || (!wholeModule && exportName === undefined)) {
      // Bound by the file of the text (an import, a declaration) and by nothing the copy could import.
      if (here.length > 0) unbound.push({ ...syntax.spanOf(node), ...(type ? { type } : {}) });
      return;
    }
    const key = `${syntax.fileNameOf(declaringFile)}\0${exportName ?? ''}`;
    const declared = wholeModule ? undefined : syntax.nameOfDeclaration(declaration);
    const localName = declared !== undefined && syntax.is(declared, 'Identifier') ? syntax.literalTextOf(declared) : undefined;
    const entry = found.get(key) ?? { file: syntax.fileNameOf(declaringFile), exportName, ...(localName === undefined ? {} : { localName }), ranges: [] };
    const range: { start: number; end: number; shorthand?: string; type?: true } = {
      start: syntax.spanOf(node).start,
      end: syntax.spanOf(node).end,
    };
    if (shorthand) range.shorthand = syntax.literalTextOf(node);
    if (type) range.type = true;
    entry.ranges.push(range);
    found.set(key, entry);
  };
  visit(expression);
  const place = PLACE_READ.test(syntax.textOf(expression));
  return {
    ...(found.size === 0 ? {} : { factoryBindings: [...found.values()] }),
    ...(unbound.length === 0 && !place ? {} : { factoryUnbound: { names: unbound, ...(place ? { place } : {}) } }),
  };
}
