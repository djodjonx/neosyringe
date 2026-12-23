import type { NodeGroupName, NodeRef, Syntax, SyntaxKindName } from '../../compiler';
import type { ts } from './plainFacts';

// The kind tests that narrow. The compiler type comes from the kind: a caller names no type, so it writes no wrong pair.
// `plainFacts.ts` spells the compiler types and reads the tree through `syntaxReads.ts`: neither imports this file.

/** The compiler node type of each kind the analyzer narrows to. A kind it does not narrow to has no entry. */
export interface NodeOfKind {
  ArrayLiteralExpression: ts.ArrayLiteralExpression;
  CallExpression: ts.CallExpression;
  ClassDeclaration: ts.ClassDeclaration;
  ClassExpression: ts.ClassExpression;
  ComputedPropertyName: ts.ComputedPropertyName;
  Constructor: ts.ConstructorDeclaration;
  ElementAccessExpression: ts.ElementAccessExpression;
  Identifier: ts.Identifier;
  ObjectLiteralExpression: ts.ObjectLiteralExpression;
  Parameter: ts.ParameterDeclaration;
  PropertyAccessExpression: ts.PropertyAccessExpression;
  PropertyAssignment: ts.PropertyAssignment;
  QualifiedName: ts.QualifiedName;
  SourceFile: ts.SourceFile;
  StringLiteral: ts.StringLiteral;
  VariableDeclaration: ts.VariableDeclaration;
  VariableDeclarationList: ts.VariableDeclarationList;
}

/** The compiler node type of each group of kinds the analyzer narrows to. */
export interface NodeOfGroup {
  Expression: ts.Expression;
}

/** `node` is of `kind`; the type narrows to the compiler type of that kind. An absent node is not of any kind. */
export function isKind<K extends keyof NodeOfKind & SyntaxKindName>(syntax: Syntax, node: NodeRef | undefined, kind: K): node is NodeOfKind[K] {
  return node !== undefined && syntax.is(node, kind);
}

/** `node` is in `group`; the type narrows to the compiler type of that group. */
export function isIn<G extends keyof NodeOfGroup & NodeGroupName>(syntax: Syntax, node: NodeRef, group: G): node is NodeOfGroup[G] {
  return syntax.isIn(node, group);
}
