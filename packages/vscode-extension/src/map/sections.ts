import type { Item } from './model';

/** The services of one source folder, or of several small ones put together. */
export interface Section {
  /** The same from one analysis to the next while the folder is there. */
  id: string;
  /** The folder, relative to the project. For several small ones, the one that holds them all. */
  path: string;
  /** How many small folders it stands for, when it is not one folder with all it holds. */
  small?: number;
  items: Item[];
  /** The two folders its services need most. */
  needs: Section[];
}

/** A folder with more services is shown by its sub-folders, and one with fewer joins the other small ones. */
const BIG = 60;
const SMALL = 4;
/** Up to this many services a folder is one section, whatever is inside. */
const WHOLE = 24;

/** The services of a container by folder, the folders that ask first and the ones that are asked last. */
export function sectionsOf(band: string, items: readonly Item[]): Section[] {
  const own = items.filter((item) => item.band === band && item.state === 'registered');
  const sections: Section[] = [];
  const add = (path: string, inside: readonly Item[], small?: number): void => {
    sections.push({ id: `${band}\n${small === undefined ? '' : '*'}${path}`, path, ...(small === undefined ? {} : { small }), items: [...inside].sort(byName), needs: [] });
  };
  const limits = { big: Math.max(BIG, own.length / 20), small: Math.max(SMALL, own.length / 200) };
  const cut = (inside: readonly Item[], from: string, top: boolean): void => {
    const path = sharedFolder(inside, from);
    const parts = partsOf(inside, path);
    if (parts.size === 1 || (!top && inside.length <= WHOLE)) {
      add(path, inside);
      return;
    }
    const crumbs: Item[] = [];
    for (const [part, list] of parts) {
      if (list.length < limits.small && parts.size > 3) crumbs.push(...list);
      else if (part === path || list.length <= limits.big) add(part, list);
      else cut(list, part, false);
    }
    const [only, ...others] = new Set(crumbs.map((item) => item.dir));
    if (only !== undefined) add(others.length === 0 ? only : path, crumbs, others.length === 0 ? undefined : others.length + 1);
  };
  if (own.length > 0) cut(own, '', true);
  return inOrder(sections);
}

const byName = (left: Item, right: Item): number => (left.name < right.name ? -1 : left.name > right.name ? 1 : left.id < right.id ? -1 : 1);

/** The services by the folder just under `path`; the ones directly in it are under `path` itself. */
function partsOf(items: readonly Item[], path: string): Map<string, Item[]> {
  const parts = new Map<string, Item[]>();
  const from = path === '' ? 0 : path.length + 1;
  for (const item of items) {
    const part = item.dir === path ? path : item.dir.slice(0, from) + (item.dir.slice(from).split('/')[0] ?? '');
    parts.set(part, [...(parts.get(part) ?? []), item]);
  }
  return parts;
}

/** The deepest folder that holds them all, `from` or below. */
function sharedFolder(items: readonly Item[], from: string): string {
  let path = from;
  for (;;) {
    const [only, ...others] = partsOf(items, path).keys();
    if (only === undefined || others.length > 0 || only === path) return path;
    path = only;
  }
}

function inOrder(sections: readonly Section[]): Section[] {
  const home = new Map(sections.flatMap((section) => section.items.map((item) => [item.id, section] as const)));
  const asked = new Map<Section, number>();
  const asks = new Map<Section, Map<Section, number>>();
  for (const section of sections) {
    const links = new Map<Section, number>();
    asks.set(section, links);
    for (const id of section.items.flatMap((item) => item.needs)) {
      const other = home.get(id);
      if (other === undefined || other === section) continue;
      links.set(other, (links.get(other) ?? 0) + 1);
      asked.set(other, (asked.get(other) ?? 0) + 1);
    }
  }
  const rank = (section: Section): number => {
    const out = [...(asks.get(section)?.values() ?? [])].reduce((sum, count) => sum + count, 0);
    const into = asked.get(section) ?? 0;
    return out + into === 0 ? 1 : into / (out + into);
  };
  for (const section of sections) section.needs = [...(asks.get(section) ?? [])].sort((left, right) => right[1] - left[1]).slice(0, 2).map(([other]) => other);
  const last = (section: Section): number => (section.small === undefined ? 0 : 1);
  return [...sections].sort((left, right) => last(left) - last(right) || rank(left) - rank(right) || (left.path < right.path ? -1 : 1));
}

/** The name of a section and the folders above it, without what all the sections of the container share. */
export function labelOf(section: Pick<Section, 'path' | 'small'>, all: ReadonlyArray<Pick<Section, 'path'>>): { name: string; above: string } {
  const base = all.length > 1 ? sharedPath(all.map(({ path }) => path)) : '';
  const path = section.path === base ? '' : base === '' ? section.path : section.path.slice(base.length + 1);
  if (section.small !== undefined) return { name: `${section.small} small folders`, above: path };
  const cut = path.lastIndexOf('/');
  return { name: path === '' ? (section.path.split('/').at(-1) || 'top folder') : path.slice(cut + 1), above: cut < 0 ? '' : path.slice(0, cut) };
}

function sharedPath(paths: readonly string[]): string {
  const [first = '', ...others] = paths;
  const parts = first.split('/');
  let count = parts.length;
  for (const path of others) {
    const own = path.split('/');
    let same = 0;
    while (same < count && own[same] === parts[same]) same += 1;
    count = same;
  }
  return parts.slice(0, count).join('/');
}

/** The last word most names of a list end with (`Repository`): the page dims it, the rest of the name tells them apart. */
export function commonEnd(names: readonly string[]): string {
  if (names.length < 4) return '';
  const counts = new Map<string, number>();
  for (const name of names) {
    const [word] = /[A-Z][a-z0-9]+$/.exec(name) ?? [];
    if (word !== undefined && word !== name) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const [best] = [...counts].sort((left, right) => right[1] - left[1]);
  return best !== undefined && best[1] >= names.length * 0.6 ? best[0] : '';
}
