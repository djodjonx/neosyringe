import type { NodeListRole, NodeRef, NodeRole, Syntax, SyntaxKindName } from '../../compiler';

// Typed forms of the reads of `Syntax`, for the analyzer. The port answers with `NodeRef`; the analyzer still hands nodes to
// the semantics, which wants the compiler type. `T` names that type at the call: `child<ts.Identifier>(syntax, node, 'name')`.
// This file imports no compiler module and holds nothing: every function takes the `Syntax` it reads from.

/** The child of `node` under `role`, or `undefined`. */
export function child<T extends NodeRef = NodeRef>(syntax: Syntax, node: NodeRef, role: NodeRole): T | undefined {
  return syntax.childOf(node, role) as T | undefined;
}

/** The children of `node` under `role`; `[]` when it has none. */
export function children<T extends NodeRef = NodeRef>(syntax: Syntax, node: NodeRef, role: NodeListRole): readonly T[] {
  return syntax.childrenOf(node, role) as readonly T[];
}

/** The parent of `node`, or `undefined` for a source file. */
export function parent<T extends NodeRef = NodeRef>(syntax: Syntax, node: NodeRef): T | undefined {
  return syntax.parentOf(node) as T | undefined;
}

/** `node` is of `kind`; the type narrows to `T`, the compiler type of that kind. An absent node is not of any kind. */
export function isKind<T extends NodeRef>(syntax: Syntax, node: NodeRef | undefined, kind: SyntaxKindName): node is T {
  return node !== undefined && syntax.is(node, kind);
}

/** The text of an identifier or a literal, `''` for any other node. */
export function textOfName(syntax: Syntax, node: NodeRef | undefined): string {
  return node === undefined ? '' : (syntax.literalTextOf(node) ?? '');
}
