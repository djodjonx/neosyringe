import { boxName } from './tokenName';
import type { SerializableGraph, SerializableMultiRegistration, SerializableNode } from './types';

/** A registration of a container as the page and Mermaid draw it. */
export interface RegistrationBox {
  /** The token id. `<tokenId>#<rank>` for a `multi` registration, whose token id other registrations share. */
  id: string;
  label: string;
  registration: SerializableNode | SerializableMultiRegistration;
}

/** One box per `multi` registration. The rank is its place among the registrations of its token, from 1. */
export function multiBoxes(graph: SerializableGraph, escape?: (label: string) => string): RegistrationBox[] {
  const lists = new Map<string, SerializableMultiRegistration[]>();
  for (const registration of graph.multiNodes ?? []) {
    const list = lists.get(registration.tokenId) ?? [];
    list.push(registration);
    lists.set(registration.tokenId, list);
  }
  return [...lists].flatMap(([tokenId, list]) => list.map((registration, index) => {
    const rank = `#${index + 1}`;
    const { providerName } = registration;
    // A provider name two registrations share tells neither apart.
    const told = providerName !== undefined && list.filter((other) => other.providerName === providerName).length === 1;
    return { id: `${tokenId}${rank}`, label: `${boxName(graph, tokenId, escape)} ${told ? `(${providerName})` : rank}`, registration };
  }));
}

/** The registrations of a container: one box per single token, then one per `multi` registration. */
export function registrationBoxes(graph: SerializableGraph, escape?: (label: string) => string): RegistrationBox[] {
  const single = graph.nodes.map((node) => ({ id: node.tokenId, label: boxName(graph, node.tokenId, escape), registration: node }));
  return [...single, ...multiBoxes(graph, escape)];
}

/**
 * The edges of the boxes. A dependency on a `multi` token reaches each registration of its list, once per reader,
 * however many parameters of the reader ask for the list.
 */
export function boxEdges(boxes: RegistrationBox[]): Array<{ source: string; target: string; optional: boolean }> {
  const lists = new Map<string, string[]>();
  for (const box of boxes) {
    const { tokenId } = box.registration;
    if (box.id !== tokenId) lists.set(tokenId, [...(lists.get(tokenId) ?? []), box.id]);
  }
  return boxes.flatMap(({ id: source, registration }) => {
    const read = new Set<string>();
    return registration.dependencies.flatMap((dependency) => {
      const optional = registration.optionalDependencies.includes(dependency);
      const list = lists.get(dependency);
      if (list === undefined) return [{ source, target: dependency, optional }];
      if (read.has(dependency)) return [];
      read.add(dependency);
      return list.map((target) => ({ source, target, optional }));
    });
  });
}
