import { labelOf, split, type Folder } from './folders';
import type { Family, Item } from './model';

/** One line of the picture: a service, a folder of services, or a service nobody registers. */
export interface Row {
  id: string;
  band: string;
  /** The service of the row, when it is one. */
  item?: Item;
  folder?: Folder;
}

export interface Link {
  from: string;
  to: string;
  /** The number of dependencies the arc stands for. */
  count: number;
}

export interface Picture {
  rows: Row[];
  /** The widest first. */
  links: Link[];
  /** How many of `links` are drawn when nothing is selected. */
  drawn: number;
}

const MAX_DRAWN = 12;
/** A container that misses more keeps its picture: the list of errors has them all. */
const MAX_MISSING = 6;

export function pictureOf(family: Family): Picture {
  const rowOf = new Map<string, string>();
  const rows = family.bands.flatMap((band) => rowsOf(family, band.id));
  for (const row of rows) for (const item of row.folder?.items ?? (row.item === undefined ? [] : [row.item])) rowOf.set(item.id, row.id);
  const counts = new Map<string, Link>();
  for (const item of family.items) {
    const from = rowOf.get(item.id);
    for (const id of item.needs) {
      const to = rowOf.get(id);
      if (from === undefined || to === undefined || from === to) continue;
      const key = `${from}\n>\n${to}`;
      const link = counts.get(key) ?? { from, to, count: 0 };
      link.count += 1;
      counts.set(key, link);
    }
  }
  const links = [...counts.values()].sort((left, right) => right.count - left.count);
  const ordered = family.bands.flatMap((band) => inOrder(rows.filter((row) => row.band === band.id), links));
  return { rows: ordered, links, drawn: family.small ? links.length : Math.min(links.length, MAX_DRAWN) };
}

function rowsOf(family: Family, band: string): Row[] {
  const own = family.items.filter((item) => item.band === band);
  const missing = own.filter((item) => item.state === 'missing').sort((left, right) => right.users.length - left.users.length);
  const present = own.filter((item) => item.state !== 'missing');
  const single = (item: Item): Row => ({ id: `s${item.id}`, band, item });
  const shown = family.small
    ? present.map(single)
    : split(present).map((folder): Row => ({ id: `d${band}\n${labelOf(folder)}`, band, folder }));
  return [...shown, ...missing.slice(0, family.small ? missing.length : MAX_MISSING).map(single)];
}

/**
 * Consumers first: the next row is the one that asks most of the rows left and is asked least by them. The name decides
 * between equals, so a save moves nothing it did not touch. The missing services stay last.
 */
function inOrder(rows: readonly Row[], links: readonly Link[]): Row[] {
  const isMissing = (row: Row): boolean => row.item?.state === 'missing';
  let left = rows.filter((row) => !isMissing(row)).sort((a, b) => (a.id < b.id ? -1 : 1));
  const ordered: Row[] = [];
  while (left.length > 0) {
    const ids = new Set(left.map((row) => row.id));
    const balance = new Map<string, { out: number; in: number }>(left.map((row) => [row.id, { out: 0, in: 0 }]));
    for (const link of links) {
      if (!ids.has(link.from) || !ids.has(link.to)) continue;
      const from = balance.get(link.from);
      const to = balance.get(link.to);
      if (from !== undefined) from.out += link.count;
      if (to !== undefined) to.in += link.count;
    }
    const score = (row: Row): number => {
      const sums = balance.get(row.id) ?? { out: 0, in: 0 };
      return sums.out + sums.in === 0 ? 0 : (sums.out - sums.in) / (sums.out + sums.in);
    };
    const best = left.reduce((kept, row) => (score(row) > score(kept) + 1e-9 ? row : kept));
    ordered.push(best);
    left = left.filter((row) => row !== best);
  }
  return [...ordered, ...rows.filter(isMissing)];
}

/** The stroke of an arc: the logarithm of its dependencies, so one arc of 400 does not hide one of 4. */
export function widthOf(link: Link, links: readonly Link[], small: boolean): number {
  if (small) return 1.4;
  const most = links[0]?.count ?? 1;
  return 0.4 + (5 * Math.log(link.count + 1)) / Math.log(most + 1);
}

/** What a selected row says of the others: how many times each asks for it, and is asked by it. */
export function near(links: readonly Link[], id: string): Map<string, { asks: number; gives: number }> {
  const found = new Map<string, { asks: number; gives: number }>();
  const at = (row: string): { asks: number; gives: number } => {
    const entry = found.get(row) ?? { asks: 0, gives: 0 };
    found.set(row, entry);
    return entry;
  };
  for (const link of links) {
    if (link.from === id) at(link.to).gives += link.count;
    if (link.to === id) at(link.from).asks += link.count;
  }
  return found;
}
