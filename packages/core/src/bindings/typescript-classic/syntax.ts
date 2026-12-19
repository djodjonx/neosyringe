import type * as ts from 'typescript';
import type { ModifierName, NodeFact, NodeGroupName, NodeRef, SourceFileRef, Span, Syntax, SyntaxKindName } from '../../compiler';
import { childOf, childrenOf, enumMember, flagProperty, kindNameTable } from '../shared/reads';
import { KIND_GROUPS, MODIFIER_KINDS, NODE_FACT_FLAGS } from '../shared/tables';

type Compiler = typeof ts;

const asNode = (node: NodeRef): ts.Node => node as ts.Node;
const asFile = (file: SourceFileRef): ts.SourceFile => file as ts.SourceFile;

/** The reads on the tree, over the classic TypeScript API (5.9 and 6.0). Every node is the real `ts.Node`. */
export function createSyntax(compiler: Compiler): Syntax {
  const { names, numbers } = kindNameTable('typescript SyntaxKind', compiler.SyntaxKind, {});
  const kindName = (kind: ts.SyntaxKind): SyntaxKindName | 'Other' => names.get(kind) ?? 'Other';
  const groupKinds = (group: Exclude<NodeGroupName, 'Expression'>): ReadonlySet<number | undefined> =>
    new Set(KIND_GROUPS[group].map((name) => numbers.get(name)));
  const groups = { BreakOrContinueStatement: groupKinds('BreakOrContinueStatement'), StringLiteralLike: groupKinds('StringLiteralLike') };
  return {
    ...treeReads(compiler, kindName, numbers),
    isIn: (node, group) => (group === 'Expression' ? compiler.isExpression(asNode(node)) : groups[group].has(asNode(node).kind)),
    ...textReads(),
    hasModifier: (node, modifier) => hasModifier(compiler, asNode(node), modifier),
    hasFact: (node, fact) => hasFact(compiler, asNode(node), fact),
    tokenOf: (node) => {
      const target = asNode(node);
      const token = 'operator' in target ? target.operator : 'token' in target ? target.token : undefined;
      return typeof token === 'number' ? kindName(token) : undefined;
    },
    nameOfDeclaration: (node) => compiler.getNameOfDeclaration(asNode(node) as ts.Declaration),
    childOf,
    childrenOf,
  };
}

function treeReads(
  compiler: Compiler,
  kindName: (kind: ts.SyntaxKind) => SyntaxKindName | 'Other',
  numbers: ReadonlyMap<SyntaxKindName, number>,
): Pick<Syntax, 'kindOf' | 'is' | 'parentOf' | 'forEachChild' | 'sourceFileOf'> {
  return {
    kindOf: (node) => kindName(asNode(node).kind),
    is: (node, kind) => asNode(node).kind === numbers.get(kind),
    parentOf: (node) => asNode(node).parent,
    forEachChild: (node, visit) => {
      compiler.forEachChild(asNode(node), (child) => {
        visit(child);
      });
    },
    sourceFileOf: (node) => asNode(node).getSourceFile(),
  };
}

function textReads(): Pick<Syntax, 'spanOf' | 'startWithDocOf' | 'textOf' | 'literalTextOf' | 'fileNameOf' | 'fullTextOf' | 'positionOf'> {
  return {
    spanOf: (node): Span => {
      const target = asNode(node);
      const file = target.getSourceFile();
      return { file: file.fileName, start: target.getStart(file), end: target.getEnd() };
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
    fileNameOf: (file) => asFile(file).fileName,
    fullTextOf: (file) => asFile(file).text,
    positionOf: (file, offset) => asFile(file).getLineAndCharacterOfPosition(offset),
  };
}

function hasModifier(compiler: Compiler, node: ts.Node, modifier: ModifierName): boolean {
  if (modifier === 'decorator') return compiler.canHaveDecorators(node) && (compiler.getDecorators(node)?.length ?? 0) > 0;
  if (!compiler.canHaveModifiers(node)) return false;
  const wanted = enumMember('typescript SyntaxKind', compiler.SyntaxKind, MODIFIER_KINDS[modifier]);
  return (compiler.getModifiers(node) ?? []).some((candidate) => candidate.kind === wanted);
}

function hasFact(compiler: Compiler, node: ts.Node, fact: NodeFact): boolean {
  if (fact === 'isExternalModule') return compiler.isSourceFile(node) && compiler.isExternalModule(node);
  if (fact === 'isAssignmentOperator') {
    return node.kind >= compiler.SyntaxKind.FirstAssignment && node.kind <= compiler.SyntaxKind.LastAssignment;
  }
  const flag = NODE_FACT_FLAGS[fact];
  if (flag !== undefined) return (node.flags & enumMember('typescript NodeFlags', compiler.NodeFlags, flag)) !== 0;
  return flagProperty(node, fact);
}
