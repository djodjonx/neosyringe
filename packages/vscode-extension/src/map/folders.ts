import type { Item } from './model';

/** A folder of a container. `own`: only what sits directly in it, its sub-folders being shown beside it. */
export interface Folder {
  path: string;
  own: boolean;
  items: Item[];
  /** The number of sub-folders of `path` this row stands for: the small ones, when there is no room for each. */
  others?: number;
}


export function split(_items: readonly Item[], _base = '', _max = 0): Folder[] {
  return [];
}

export function labelOf(_folder: Pick<Folder, 'path' | 'own' | 'others'>): string {
  return '';
}

export function itemsIn(_items: readonly Item[], _band: string, _folder: Pick<Folder, 'path' | 'own'>): Item[] {
  return [];
}

export function across(_items: ReadonlyMap<string, Item>, _inside: readonly Item[], _folder: string, _key: 'needs' | 'users'): Array<Folder & { band: string; links: number }> {
  return [];
}
