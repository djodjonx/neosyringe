import { boxEdges, multiBoxes, registrationBoxes, type RegistrationBox } from './multiRegistrations';
import { boxName } from './tokenName';
import type { SerializableGraph } from './types';

/** Replaces characters that are invalid in Mermaid node IDs. */
function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, '_');
}

/**
 * The Mermaid id of each `multi` box. `X#1` is written `X_1`, which a token may be called: the box then takes another.
 */
function multiIds(graph: SerializableGraph, tokens: string[]): Map<string, string> {
  const taken = new Set(tokens.map(sanitizeId));
  return new Map(multiBoxes(graph).map(({ id }) => {
    let sid = sanitizeId(id);
    while (taken.has(sid)) sid += '_';
    taken.add(sid);
    return [id, sid];
  }));
}

/** `<` and `>` of a type label are an HTML tag to Mermaid, `"` ends the text and `#` starts an entity code. */
const MERMAID_CODES: Record<string, string> = { '<': '#lt;', '>': '#gt;', '"': '#quot;', '#': '#35;' };

function escapeLabel(label: string): string {
  return label.replace(/[<>"#]/g, (character) => MERMAID_CODES[character]!);
}

function nodeClass(node: RegistrationBox['registration']): string {
  if (node.type === 'factory') return 'factory';
  if (node.type === 'value') return 'value';
  return node.lifecycle; // 'singleton' | 'transient'
}

/**
 * Converts a SerializableGraph to a Mermaid flowchart string.
 *
 * Node styles:
 *   singleton → green   transient → blue   factory → orange   value → grey
 * An alias is drawn with the lifecycle of its target and labelled `[alias, <lifecycle>]`.
 * Solid arrows = required deps, dashed = optional deps.
 */
export function graphToMermaid(graph: SerializableGraph): string {
  const lines: string[] = [
    'flowchart TD',
    '  classDef singleton fill:#4CAF50,color:#fff,stroke:#388E3C',
    '  classDef transient fill:#2196F3,color:#fff,stroke:#1565C0',
    '  classDef factory fill:#FF9800,color:#fff,stroke:#E65100',
    '  classDef value fill:#9E9E9E,color:#fff,stroke:#616161',
  ];

  const boxes = registrationBoxes(graph, escapeLabel);
  // A dependency this container does not hold has no box of its own: Mermaid would print its id.
  const held = new Set(boxes.map((box) => box.registration.tokenId));
  const outside = new Set(boxes.flatMap((box) => box.registration.dependencies).filter((dep) => !held.has(dep)));

  const ids = multiIds(graph, [...graph.nodes.map((node) => node.tokenId), ...outside]);
  const idOf = (id: string): string => ids.get(id) ?? sanitizeId(id);

  for (const { id, label, registration: node } of boxes) {
    const text = `${label}\\n[${node.type === 'alias' ? 'alias, ' : ''}${node.lifecycle}]`;
    lines.push(`  ${idOf(id)}["${text}"]:::${nodeClass(node)}`);
  }

  for (const dep of outside) lines.push(`  ${sanitizeId(dep)}["${boxName(graph, dep, escapeLabel)}"]`);

  for (const { source, target, optional } of boxEdges(boxes)) {
    lines.push(`  ${idOf(source)} ${optional ? '-.->' : '-->'} ${idOf(target)}`);
  }

  return lines.join('\n');
}
