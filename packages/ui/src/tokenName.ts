import type { SerializableGraph } from './types';

/** The name of a token id for a person: `UserService_d6f15683` is `UserService`, `PropertyToken:Api.url_ab37608d` is `Api.url`. */
export function tokenName(id: string): string {
  return id
    .replace(/^[a-f0-9]{6,}_/, '')   // remove leading hash prefix
    .replace(/_[a-f0-9]{6,}$/, '')   // remove trailing hash suffix
    .replace(/^PropertyToken:/, '');
}

/**
 * What a box calls a token of `graph`: its label when it is written with type arguments, else its name. `escape` is
 * applied to a label only: a name holds no character a renderer reads.
 */
export function boxName(graph: SerializableGraph, id: string, escape: (label: string) => string = (label) => label): string {
  const labels = graph.typeLabels;
  return labels !== undefined && Object.hasOwn(labels, id) ? escape(labels[id]!) : tokenName(id);
}
