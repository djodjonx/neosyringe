import type { NodeRef, SourceFileRef, Span } from './handles';
import type { ModifierName, NodeFact, NodeGroupName, NodeListRole, NodeRole, SyntaxKindName } from './names';

/** The reads on the tree. A node of one binding is never given to the other. */
export interface Syntax {
  /** The kind of a node, or `Other` for a kind the analyzer never tests. */
  kindOf(node: NodeRef): SyntaxKindName | 'Other';
  is(node: NodeRef, kind: SyntaxKindName): boolean;
  isIn(node: NodeRef, group: NodeGroupName): boolean;
  parentOf(node: NodeRef): NodeRef | undefined;
  /** Same order as `ts.forEachChild`. The visit result is ignored, so a visit never stops the walk. */
  forEachChild(node: NodeRef, visit: (child: NodeRef) => void): void;
  /** `start` is the start without leading trivia. */
  spanOf(node: NodeRef): Span;
  /** The start of a node when its leading doc comment counts as part of it (`getStart(file, true)`). */
  startWithDocOf(node: NodeRef): number;
  textOf(node: NodeRef): string;
  /** The `text` of an identifier or a literal: the value without quotes. */
  literalTextOf(node: NodeRef): string | undefined;
  sourceFileOf(node: NodeRef): SourceFileRef;
  fileNameOf(file: SourceFileRef): string;
  /** The whole text of the file, leading trivia included: offsets of the port index into it. */
  fullTextOf(file: SourceFileRef): string;
  /** 0-based line and character of an offset of the file. */
  positionOf(file: SourceFileRef, offset: number): { readonly line: number; readonly character: number };
  hasModifier(node: NodeRef, modifier: ModifierName): boolean;
  hasFact(node: NodeRef, fact: NodeFact): boolean;
  /** The operator token of a prefix unary expression, or the token of a heritage clause. */
  tokenOf(node: NodeRef): SyntaxKindName | 'Other' | undefined;
  nameOfDeclaration(node: NodeRef): NodeRef | undefined;
  childOf(node: NodeRef, role: NodeRole): NodeRef | undefined;
  childrenOf(node: NodeRef, role: NodeListRole): readonly NodeRef[];
}
