import type { Family, Item, Model } from './model';

export type Hit = { kind: 'item'; item: Item } | { kind: 'folder'; band: string; path: string };

export interface Matches {
  hits: Hit[];
  /** How many match, the ones not listed included. */
  total: number;
}

const MAX_HITS = 40;

/** A score for `name`, or -1: the text itself, then the starts of its words (`uas` finds `UserAccountService`). */
export function score(query: string, name: string): number {
  const at = name.toLowerCase().indexOf(query);
  if (at >= 0) {
    const starts = at === 0 || /[A-Z/]/.test(name[at] ?? '') || name[at - 1] === '/';
    return (starts ? 2000 : 1000) - name.length;
  }
  const words = (name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z0-9]+/g) ?? []).map((word) => word.toLowerCase());
  return query.length > 1 && startsWords(query, words) ? 500 - name.length : -1;
}

/** `query` is a run of starts of `words`, in order. The states already refused are kept: a long query stays cheap. */
function startsWords(query: string, words: readonly string[]): boolean {
  const refused = new Set<string>();
  const eat = (word: number, from: number): boolean => {
    if (from === query.length) return true;
    const state = `${word} ${from}`;
    if (refused.has(state)) return false;
    for (let index = word; index < words.length; index += 1) {
      const text = words[index] ?? '';
      for (let length = 1; length <= text.length && text[length - 1] === query[from + length - 1]; length += 1) {
        if (eat(index + 1, from + length)) return true;
      }
    }
    refused.add(state);
    return false;
  };
  return eat(0, 0);
}

/** The services and the folders `text` names, the best first. `families` limits the search; `folders` adds the folders. */
export function search(model: Model, families: readonly Family[], text: string, options: { folders: boolean; without?: string }): Matches {
  const query = text.trim().toLowerCase().replace(/\s+/g, '');
  if (query === '') return { hits: [], total: 0 };
  const scored: Array<[number, Hit]> = [];
  for (const family of families) {
    for (const item of family.items) {
      if (item.id === options.without) continue;
      const best = Math.max(score(query, item.name), item.provider === undefined ? -1 : score(query, item.provider) - 1);
      if (best >= 0) scored.push([best, { kind: 'item', item }]);
    }
    if (options.folders && !family.small) scored.push(...folderHits(family, query));
  }
  scored.sort((left, right) => right[0] - left[0]);
  return { hits: scored.slice(0, MAX_HITS).map(([, hit]) => hit), total: scored.length };
}

function folderHits(family: Family, query: string): Array<[number, Hit]> {
  const seen = new Set<string>();
  const hits: Array<[number, Hit]> = [];
  for (const item of family.items) {
    const parts = item.dir.split('/');
    for (let depth = 1; depth <= parts.length; depth += 1) {
      const path = parts.slice(0, depth).join('/');
      const key = `${item.band}\n${path}`;
      if (path === '' || seen.has(key)) continue;
      seen.add(key);
      const last = (parts[depth - 1] ?? '').toLowerCase();
      if (last.startsWith(query) || (query.includes('/') && path.toLowerCase().includes(query))) hits.push([1500 - path.length, { kind: 'folder', band: item.band, path }]);
    }
  }
  return hits;
}
