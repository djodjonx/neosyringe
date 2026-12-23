import type { ts } from '../shared/plainFacts';
import { declarationNodes } from '../shared/plainFacts';
import type { Syntax, Semantics, SourceFileRef, SymbolRef } from '../../compiler';
import type { CopiedBinding } from '../types';
import { child, parent as optionalParent } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';
import { eachChild, sourceFileOf } from './syntaxReaders';

/** The parent of a node that is not a source file: it always has one. */
function parentOf(syntax: Syntax, node: ts.Node): ts.Node {
  return optionalParent<ts.Node>(syntax, node) as ts.Node;
}

/**
 * The names `expression` reads that its own file binds and that it does not declare itself, with the module
 * that exports each one. A module-less name (a global, a lib type), a package or declaration file (no
 * specifier can be written from here), and a top-level declaration the file keeps to itself are left out:
 * nothing in another file could import them.
 */
export function copiedBindings(syntax: Syntax, semantics: Semantics, expression: ts.Expression): CopiedBinding[] | undefined {
  const sourceFile = sourceFileOf(syntax, expression);
  const { start, end } = syntax.spanOf(expression);
  const found = new Map<string, {
    file: string;
    exportName?: string;
    localName?: string;
    ranges: Array<{ start: number; end: number; shorthand?: string; type?: true }>;
  }>();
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
  const topLevel = (declaration: ts.Declaration): boolean => {
    if (syntax.parentOf(declaration) === sourceFileOf(syntax, declaration)) return true;
    const parent = parentOf(syntax, declaration);
    return syntax.is(declaration, 'VariableDeclaration')
      && syntax.is(parent, 'VariableDeclarationList')
      && syntax.parentOf(parentOf(syntax, parent)) === sourceFileOf(syntax, declaration);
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
  const visit = (node: ts.Node): void => {
    if (isKind(syntax, node, 'Identifier') && !isNameOnly(node)) {
      const shorthand = syntax.is(parentOf(syntax, node), 'ShorthandPropertyAssignment') && child(syntax, parentOf(syntax, node), 'name') === node;
      const symbol = shorthand
        ? semantics.shorthandValueSymbol(parentOf(syntax, node))
        : semantics.symbolAt(node);
      const declaredInside = symbol && declarationNodes(semantics, symbol).some((declaration) =>
        sourceFileOf(syntax, declaration) === sourceFile && syntax.spanOf(declaration).start >= start && syntax.spanOf(declaration).end <= end);
      if (symbol && !declaredInside) {
        const alias = semantics.symbolIs(symbol, 'alias');
        const target = alias ? semantics.aliasedSymbol(symbol) : symbol;
        const declaration = declarationNodes(semantics, target)[0];
        const declaringFile = declaration && isKind(syntax, declaration, 'SourceFile') ? declaration : declaration && sourceFileOf(syntax, declaration);
        const usable = declaration !== undefined && declaringFile !== undefined
          && !syntax.hasFact(declaringFile, 'isDeclarationFile')
          && !syntax.fileNameOf(declaringFile).includes('/node_modules/')
          && syntax.hasFact(declaringFile, 'isExternalModule');
        if (usable && declaration && declaringFile) {
          const wholeModule = syntax.is(declaration, 'SourceFile');
          const exportName = wholeModule ? undefined : (topLevel(declaration) ? exportNameOf(declaringFile, target) : undefined);
          if (wholeModule || exportName !== undefined) {
            const key = `${syntax.fileNameOf(declaringFile)}\0${exportName ?? ''}`;
            const declared = wholeModule ? undefined : syntax.nameOfDeclaration(declaration);
            const localName = declared !== undefined && syntax.is(declared, 'Identifier') ? syntax.literalTextOf(declared) : undefined;
            const entry = found.get(key) ?? { file: syntax.fileNameOf(declaringFile), exportName, ...(localName === undefined ? {} : { localName }), ranges: [] };
            const range: { start: number; end: number; shorthand?: string; type?: true } = {
              start: syntax.spanOf(node).start,
              end: syntax.spanOf(node).end,
            };
            if (shorthand) range.shorthand = syntax.literalTextOf(node);
            if (inTypePosition(node)) range.type = true;
            entry.ranges.push(range);
            found.set(key, entry);
          }
        }
      }
    }
    eachChild(syntax, node, visit);
  };
  visit(expression);
  return found.size === 0 ? undefined : [...found.values()];
}
