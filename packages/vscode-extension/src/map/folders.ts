import type { Item } from './model';

/** A folder of a container. `own`: only what sits directly in it, its sub-folders being shown beside it. */
export interface Folder {
  path: string;
  own: boolean;
  items: Item[];
  /** The number of sub-folders of `path` this row stands for: the small ones, when there is no room for each. */
  others?: number;
}

/** The number of rows a container takes at most, and the size below which a folder is not split any more. */
const MAX_ROWS = 22;
const ENOUGH_ROWS = 4;
const BIG_FOLDER = 30;

/** Splits the biggest folder until the list says something: at least four rows, none above thirty services when it can. */
export function split(items: readonly Item[], base = '', max = MAX_ROWS): Folder[] {
  let folders: Folder[] = [{ path: base, own: false, items: [...items] }];
  for (;;) {
    const biggest = folders.filter((folder) => !folder.own).sort((left, right) => right.items.length - left.items.length)[0];
    if (biggest === undefined || (folders.length >= ENOUGH_ROWS && biggest.items.length <= BIG_FOLDER)) break;
    const parts = partsOf(biggest);
    if (folders.length > 1 && folders.length - 1 + parts.length > max) break;
    if (parts.length > max) {
      folders = keepBiggest(parts, biggest.path, max);
      break;
    }
    folders = [...folders.filter((folder) => folder !== biggest), ...parts];
  }
  return folders.map((folder) => (folder.own && !hasSubfolder(folders, folder) ? { ...folder, own: false } : folder));
}

/** A project of eighty small modules: the biggest have a row, the others share the last one. */
function keepBiggest(parts: readonly Folder[], path: string, max: number): Folder[] {
  const sorted = [...parts].sort((left, right) => right.items.length - left.items.length || (left.path < right.path ? -1 : 1));
  const rest = sorted.slice(max - 1);
  return [...sorted.slice(0, max - 1), { path, own: false, others: rest.length, items: rest.flatMap((folder) => folder.items) }];
}

function partsOf(folder: Folder): Folder[] {
  const parts = new Map<string, Folder>();
  const prefix = folder.path === '' ? '' : `${folder.path}/`;
  for (const item of folder.items) {
    const own = item.dir === folder.path;
    const path = own ? folder.path : prefix + (item.dir.slice(prefix.length).split('/')[0] ?? '');
    const key = `${own ? '*' : ''}${path}`;
    const part = parts.get(key) ?? { path, own, items: [] };
    part.items.push(item);
    parts.set(key, part);
  }
  return [...parts.values()];
}

const hasSubfolder = (folders: readonly Folder[], folder: Folder): boolean =>
  folders.some((other) => other !== folder && (folder.path === '' || other.path.startsWith(`${folder.path}/`)));

export function labelOf(folder: Pick<Folder, 'path' | 'own' | 'others'>): string {
  if (folder.others !== undefined) return `${folder.path === '' ? '' : `${folder.path}, `}${folder.others} other folders`;
  if (folder.path === '') return folder.own ? 'top folder' : 'all folders';
  return folder.own ? `${folder.path}, directly` : folder.path;
}

/** The services of a folder of a container. */
export function itemsIn(items: readonly Item[], band: string, folder: Pick<Folder, 'path' | 'own'>): Item[] {
  return items.filter((item) => item.band === band && item.state === 'registered'
    && (folder.own ? item.dir === folder.path : folder.path === '' || item.dir === folder.path || item.dir.startsWith(`${folder.path}/`)));
}

/** The folders beside `folder` the other end of its links is in, with the number of links. */
export function across(items: ReadonlyMap<string, Item>, inside: readonly Item[], folder: string, key: 'needs' | 'users'): Array<Folder & { band: string; links: number }> {
  const ids = new Set(inside.map((item) => item.id));
  const base = folder.split('/');
  const found = new Map<string, Folder & { band: string; links: number }>();
  for (const item of inside) {
    for (const id of item[key]) {
      const other = items.get(id);
      if (other === undefined || ids.has(id)) continue;
      const parts = other.dir.split('/');
      let shared = 0;
      while (shared < base.length && base[shared] === parts[shared]) shared += 1;
      const path = parts.slice(0, shared + 1).join('/');
      const own = parts.length <= shared;
      const at = `${other.band}\n${own ? '*' : ''}${path}`;
      const entry = found.get(at) ?? { path, own, items: [], band: other.band, links: 0 };
      entry.links += 1;
      entry.items.push(other);
      found.set(at, entry);
    }
  }
  return [...found.values()].sort((left, right) => right.links - left.links);
}
