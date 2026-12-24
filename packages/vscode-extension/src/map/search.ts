import type { Family, Item, Model } from './model';

export type Hit = { kind: 'item'; item: Item } | { kind: 'folder'; band: string; path: string };

export interface Matches {
  hits: Hit[];
  /** How many match, the ones not listed included. */
  total: number;
}

export function score(_query: string, _name: string): number {
  return -1;
}

export function search(_model: Model, _families: readonly Family[], _text: string, _options: { folders: boolean; without?: string }): Matches {
  return { hits: [], total: 0 };
}
