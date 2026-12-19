import type { ModifierName, NodeFact, NodeRef, SourceFileRef, Span, Syntax, SyntaxKindName } from '../../compiler';
import { childOf, childrenOf, enumMember, flagProperty, kindNameTable } from '../shared/reads';
import { KIND_GROUPS, MODIFIER_KINDS, NATIVE_KIND_ALIASES, NODE_FACT_FLAGS } from '../shared/tables';
import type { NativeCompiler, NativeFile, NativeNode } from './api';

const asNode = (node: NodeRef): NativeNode => node as NativeNode;
const asFile = (file: SourceFileRef): NativeFile => file as NativeFile;

/** The reads on the tree, over TypeScript 7.1. A node is the object of the file walk; kinds are told by name, never by number. */
export function createSyntax(compiler: NativeCompiler): Syntax {
  const { names, numbers } = kindNameTable('typescript/ast SyntaxKind', compiler.ast.SyntaxKind, NATIVE_KIND_ALIASES);
  const kindName = (kind: number): SyntaxKindName | 'Other' => names.get(kind) ?? 'Other';
  // Native 7.1 parses the types of an `implements` clause as `TypeReference`; the classic API says `ExpressionWithTypeArguments`.
  const typeReference = numbers.get('TypeReference');
  const heritageClause = numbers.get('HeritageClause');
  const isHeritageType = (node: NativeNode): boolean => node.kind === typeReference && node.parent?.kind === heritageClause;
  const kindOf = (node: NativeNode): SyntaxKindName | 'Other' => (isHeritageType(node) ? 'ExpressionWithTypeArguments' : kindName(node.kind));
  const groups = {
    BreakOrContinueStatement: new Set(KIND_GROUPS.BreakOrContinueStatement.map((name) => numbers.get(name))),
    StringLiteralLike: new Set(KIND_GROUPS.StringLiteralLike.map((name) => numbers.get(name))),
  };
  return {
    kindOf: (node) => kindOf(asNode(node)),
    is: (node, kind) => kindOf(asNode(node)) === kind,
    isIn: (node, group) =>
      group === 'Expression'
        ? isHeritageType(asNode(node)) || (compiler.is.isExpression as (node: NativeNode) => boolean)(asNode(node))
        : groups[group].has(asNode(node).kind),
    parentOf: (node) => asNode(node).parent,
    forEachChild: (node, visit) => {
      asNode(node).forEachChild((child) => {
        visit(child);
      });
    },
    ...textReads(),
    hasModifier: (node, modifier) => hasModifier(compiler, asNode(node), modifier),
    hasFact: (node, fact) => hasFact(compiler, asNode(node), fact),
    tokenOf: (node) => {
      const token: unknown = Reflect.get(node, 'operator') ?? Reflect.get(node, 'token');
      return typeof token === 'number' ? kindName(token) : undefined;
    },
    nameOfDeclaration: (node) => nameOfDeclaration(compiler, kindOf, asNode(node)),
    childOf: (node, role) => childOf(node, isHeritageType(asNode(node)) && role === 'expression' ? 'typeName' : role),
    childrenOf,
  };
}

function textReads(): Pick<Syntax, 'spanOf' | 'startWithDocOf' | 'textOf' | 'literalTextOf' | 'sourceFileOf' | 'fileNameOf' | 'fullTextOf' | 'positionOf'> {
  return {
    spanOf: (node): Span => {
      const target = asNode(node);
      return { file: target.getSourceFile().fileName, start: target.getStart(), end: target.getEnd() };
    },
    startWithDocOf: (node) => {
      const target = asNode(node);
      return target.getStart(target.getSourceFile(), true);
    },
    textOf: (node) => asNode(node).getText(),
    literalTextOf: (node) => {
      const text: unknown = Reflect.get(node, 'text');
      return typeof text === 'string' ? text : undefined;
    },
    sourceFileOf: (node) => asNode(node).getSourceFile(),
    fileNameOf: (file) => asFile(file).fileName,
    fullTextOf: (file) => asFile(file).text,
    positionOf: (file, offset) => asFile(file).getLineAndCharacterOfPosition(offset),
  };
}

function hasModifier(compiler: NativeCompiler, node: NativeNode, modifier: ModifierName): boolean {
  const wanted = enumMember('typescript/ast SyntaxKind', compiler.ast.SyntaxKind, MODIFIER_KINDS[modifier]);
  return Array.from(node.modifiers ?? []).some((candidate) => candidate.kind === wanted);
}

function hasFact(compiler: NativeCompiler, node: NativeNode, fact: NodeFact): boolean {
  if (fact === 'isExternalModule') return Reflect.get(node, 'externalModuleIndicator') !== undefined;
  if (fact === 'isAssignmentOperator') {
    const first = enumMember('typescript/ast SyntaxKind', compiler.ast.SyntaxKind, 'FirstAssignment');
    const last = enumMember('typescript/ast SyntaxKind', compiler.ast.SyntaxKind, 'LastAssignment');
    return node.kind >= first && node.kind <= last;
  }
  const flag = NODE_FACT_FLAGS[fact];
  if (flag !== undefined) return (node.flags & enumMember('typescript/ast NodeFlags', compiler.ast.NodeFlags, flag)) !== 0;
  return flagProperty(node, fact);
}

/** The classic `ts.getNameOfDeclaration`: the native one lacks the name of a static element access, `table['key'] = 1`. */
function nameOfDeclaration(
  compiler: NativeCompiler,
  kindOf: (node: NativeNode) => SyntaxKindName | 'Other',
  node: NativeNode,
): NodeRef | undefined {
  const name: unknown = (compiler.ast.getNameOfDeclaration as (node: NativeNode) => unknown)(node);
  if (typeof name === 'object' && name !== null && typeof Reflect.get(name, 'pos') === 'number') return name as NodeRef;
  if (kindOf(node) !== 'ElementAccessExpression') return undefined;
  const argument = childOf(node, 'argumentExpression');
  const target = childOf(node, 'expression');
  const literal = argument === undefined ? 'Other' : kindOf(argument as NativeNode);
  const bindable = target !== undefined && ['Identifier', 'PropertyAccessExpression'].includes(kindOf(target as NativeNode));
  return bindable && (literal === 'StringLiteral' || literal === 'NoSubstitutionTemplateLiteral' || literal === 'NumericLiteral') ? argument : undefined;
}
