import type { Family, Item } from './model';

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

/** What the reader typed, as `score` reads it. */
export const queryOf = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, '');

/** The services `query` names, by their name, their class or a folder above them, the best first. */
export function search(families: readonly Family[], query: string): Item[] {
  if (query === '') return [];
  const scored: Array<[number, Item]> = [];
  for (const family of families) {
    const folders = new Map<string, boolean>();
    const inFolder = ({ dir }: Item): boolean => {
      const known = folders.get(dir) ?? (query.length > 1 && (dir.toLowerCase().split('/').some((part) => part.startsWith(query)) || (query.includes('/') && dir.toLowerCase().includes(query))));
      folders.set(dir, known);
      return known;
    };
    for (const item of family.items) {
      const named = Math.max(score(query, item.name), item.provider === undefined ? -1 : score(query, item.provider) - 1);
      // A small container shows no folder: a match by one would look like a mistake.
      const best = named < 0 && !family.small && inFolder(item) ? 0 : named;
      if (best >= 0) scored.push([best, item]);
    }
  }
  return scored.sort((left, right) => right[0] - left[0]).map(([, item]) => item);
}
