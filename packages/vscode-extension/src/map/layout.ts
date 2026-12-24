/**
 * Where the boxes and the lines of a picture go. One band per container on a shared grid of columns: the gaps between the
 * columns are straight corridors, so a line never crosses a box. Numbers only: nothing here reads the page.
 */

export interface Node {
  id: string;
  band: string;
}

/** `from` needs `to`. */
export type Edge = readonly [from: string, to: string];
export type Point = [x: number, y: number];

export interface Sizes {
  /** A box. */
  width: number;
  height: number;
  /** Between two columns, and between two rows. */
  gapX: number;
  gapY: number;
  /** Around the picture. */
  edge: number;
  /** The title of a band. */
  head: number;
}

export interface Spot {
  column: number;
  row: number;
  /** The middle of the box. */
  x: number;
  y: number;
}

export interface Picture {
  height: number;
  spots: Map<string, Spot>;
  bands: Array<{ id: string; top: number }>;
  lines: Array<{ edge: Edge; points: Point[] }>;
}

interface Grid {
  sizes: Sizes;
  columns: number;
  step: number;
  spots: Map<string, Spot>;
  rows: string[][];
  bands: Picture['bands'];
  height: number;
}

type Links = Map<string, string[]>;

/** Two lines side by side in one gap need this much more room. */
const TRACK = 5;
const FREE_TRACKS = 2;

export function pictureOf(nodes: readonly Node[], edges: readonly Edge[], bands: readonly string[], width: number, sizes: Sizes): Picture {
  const known = new Set(nodes.map(({ id }) => id));
  const drawn = edges.filter(([from, to]) => from !== to && known.has(from) && known.has(to));
  const first = place(nodes, drawn, bands, width, sizes);
  const crowd = route(first, drawn).tracks;
  const grid = crowd > FREE_TRACKS ? place(nodes, drawn, bands, width, { ...sizes, gapY: sizes.gapY + (crowd - FREE_TRACKS) * TRACK }) : first;
  const { lines } = route(grid, drawn);
  const xs = [...grid.spots.values()].map(({ x }) => x);
  const shift = xs.length === 0 ? 0 : Math.round((width - Math.min(...xs) - Math.max(...xs)) / 2);
  for (const spot of grid.spots.values()) spot.x += shift;
  for (const { points } of lines) for (const point of points) point[0] += shift;
  return { height: grid.height, spots: grid.spots, bands: grid.bands, lines };
}

// ---- the boxes

function place(nodes: readonly Node[], edges: readonly Edge[], bands: readonly string[], width: number, sizes: Sizes): Grid {
  const room = width - 2 * sizes.edge + sizes.gapX;
  const columns = Math.max(1, Math.floor(room / (sizes.width + sizes.gapX)));
  const step = room / columns;
  const needs: Links = new Map(nodes.map(({ id }) => [id, []]));
  const users: Links = new Map(nodes.map(({ id }) => [id, []]));
  for (const [from, to] of edges) {
    needs.get(from)?.push(to);
    users.get(to)?.push(from);
  }
  const grid: Grid = { sizes, columns, step, spots: new Map(), rows: [], bands: [], height: 0 };
  for (const band of bands) {
    const ids = nodes.filter((node) => node.band === band).map(({ id }) => id);
    if (ids.length === 0) continue;
    grid.bands.push({ id: band, top: grid.height });
    grid.height += sizes.head;
    for (const row of rowsOf(ids, needs, users, columns)) {
      const left = Math.floor((columns - row.length) / 2);
      row.forEach((id, index) => grid.spots.set(id, { column: left + index, row: grid.rows.length, x: 0, y: grid.height + sizes.height / 2 }));
      grid.rows.push(row);
      grid.height += sizes.height + sizes.gapY;
    }
    grid.height += sizes.edge - sizes.gapY;
  }
  straighten(grid, needs, users);
  for (const spot of grid.spots.values()) spot.x = sizes.edge + spot.column * step + (step - sizes.gapX) / 2;
  return grid;
}

/** A service is above what it needs. The one with the longest way below it comes first. */
function rowsOf(ids: readonly string[], needs: Links, users: Links, columns: number): string[][] {
  const inside = new Set(ids);
  const { back, depth } = walk(ids, inside, needs);
  const asks = (from: string, to: string): boolean => inside.has(from) && !back.has(`${from}\n>\n${to}`);
  const waits = new Map(ids.map((id) => [id, (users.get(id) ?? []).filter((user) => asks(user, id)).length]));
  const lent = (id: string): number => ((users.get(id) ?? []).some((user) => !inside.has(user)) ? 1 : 0);
  const rows: string[][] = [];
  let ready = ids.filter((id) => waits.get(id) === 0);
  while (ready.length > 0) {
    ready.sort((left, right) => (depth.get(right) ?? 0) - (depth.get(left) ?? 0) || lent(right) - lent(left));
    const row = ready.slice(0, columns);
    ready = ready.slice(columns);
    rows.push(row);
    for (const id of row) {
      for (const needed of needs.get(id) ?? []) {
        if (!inside.has(needed) || !asks(id, needed)) continue;
        const left = (waits.get(needed) ?? 0) - 1;
        waits.set(needed, left);
        if (left === 0) ready.push(needed);
      }
    }
  }
  return rows;
}

/** The links that close a cycle, which no order can respect, and the longest way below each service. */
function walk(ids: readonly string[], inside: ReadonlySet<string>, needs: Links): { back: Set<string>; depth: Map<string, number> } {
  const back = new Set<string>();
  const depth = new Map<string, number>();
  const done = new Set<string>();
  const atLeast = (id: string, value: number): void => {
    depth.set(id, Math.max(depth.get(id) ?? 0, value));
  };
  for (const root of ids) {
    if (depth.has(root)) continue;
    const stack = [{ id: root, next: 0 }];
    depth.set(root, 0);
    for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
      const needed = needs.get(top.id)?.[top.next];
      top.next += 1;
      if (needed === undefined) {
        done.add(top.id);
        stack.pop();
        const above = stack.at(-1);
        if (above !== undefined) atLeast(above.id, (depth.get(top.id) ?? 0) + 1);
      } else if (!inside.has(needed)) continue;
      else if (done.has(needed)) atLeast(top.id, (depth.get(needed) ?? 0) + 1);
      else if (depth.has(needed)) back.add(`${top.id}\n>\n${needed}`);
      else {
        depth.set(needed, 0);
        stack.push({ id: needed, next: 0 });
      }
    }
  }
  return { back, depth };
}

/** Each row takes the free columns nearest to the services it is linked to, down then up, a few times. */
function straighten(grid: Grid, needs: Links, users: Links): void {
  const columnOf = (id: string): number => grid.spots.get(id)?.column ?? 0;
  for (let pass = 0; pass < 6; pass += 1) {
    for (const row of pass % 2 === 0 ? grid.rows : [...grid.rows].reverse()) {
      const wanted = new Map(row.map((id) => {
        const near = [...(users.get(id) ?? []), ...(needs.get(id) ?? [])];
        return [id, near.length === 0 ? columnOf(id) : near.reduce((sum, other) => sum + columnOf(other), 0) / near.length];
      }));
      const order = [...row].sort((left, right) => (wanted.get(left) ?? 0) - (wanted.get(right) ?? 0));
      nearest(order.map((id) => wanted.get(id) ?? 0), grid.columns).forEach((column, index) => {
        const spot = grid.spots.get(order[index] ?? '');
        if (spot !== undefined) spot.column = column;
      });
    }
  }
}

/** One column for each wish, in the same order, no column twice, the sum of the squared distances the smallest. */
export function nearest(wishes: readonly number[], columns: number): number[] {
  /** `best[column]`: the choice for the wishes read so far when they all are before `column`. */
  let best: Array<{ cost: number; picked: number[] } | undefined> = Array.from({ length: columns + 1 }, () => ({ cost: 0, picked: [] }));
  for (const wish of wishes) {
    const next: typeof best = [undefined];
    for (let column = 0; column < columns; column += 1) {
      const before = best[column];
      const here = before && { cost: before.cost + (column - wish) ** 2, picked: [...before.picked, column] };
      const left = next[column];
      next.push(left !== undefined && (here === undefined || left.cost <= here.cost) ? left : here);
    }
    best = next;
  }
  return best.at(-1)?.picked ?? [];
}

// ---- the lines

/** Which line runs where: the gaps between rows and the corridors between columns, each with its own lanes. */
class Lanes {
  private readonly _lanes = new Map<number, Map<string, number>>();

  take(at: number, key: string): number {
    const lanes = this._lanes.get(at) ?? new Map<string, number>();
    this._lanes.set(at, lanes);
    const known = lanes.get(key) ?? lanes.size;
    lanes.set(key, known);
    return known;
  }

  /** The distance of a lane from the middle, all of them held in `room`. */
  offset(at: number, lane: number, room: number): number {
    const count = this._lanes.get(at)?.size ?? 1;
    return (lane - (count - 1) / 2) * Math.min(TRACK, room / count);
  }

  get most(): number {
    return Math.max(0, ...[...this._lanes.values()].map((lanes) => lanes.size));
  }
}

type Way =
  | { kind: 'straight' }
  | { kind: 'one'; gap: number; lane: number }
  | { kind: 'around'; leave: number; leaveLane: number; corridor: number; corridorLane: number; enter: number; enterLane: number };

/** The lines that leave one service share their first part, the ones that enter one share their last. */
function route(grid: Grid, edges: readonly Edge[]): { lines: Picture['lines']; tracks: number } {
  const { sizes, spots } = grid;
  const gaps = new Lanes();
  const corridors = new Lanes();
  const taken = new Set([...spots.values()].map(({ row, column }) => `${row}:${column}`));
  const leaving = countOf(edges.map(([from]) => from));
  const entering = countOf(edges.map(([, to]) => to));
  const shared = ([from, to]: Edge): string => ((leaving.get(from) ?? 0) > (entering.get(to) ?? 0) ? `from ${from}` : `to ${to}`);
  const ways = edges.flatMap((edge) => {
    const [from, to] = [spots.get(edge[0]), spots.get(edge[1])];
    return from === undefined || to === undefined ? [] : [{ edge, from, to, way: wayOf(edge, from, to) }];
  });

  function wayOf(edge: Edge, from: Spot, to: Spot): Way {
    const step = to.row > from.row ? 1 : -1;
    if (from.column === to.column && from.row !== to.row) {
      let free = true;
      for (let row = from.row + step; row !== to.row; row += step) free &&= !taken.has(`${row}:${from.column}`);
      if (free) return { kind: 'straight' };
    }
    const leave = step === 1 ? from.row : from.row - 1;
    const enter = step === 1 ? to.row - 1 : to.row;
    if (leave === enter && from.row !== to.row) return { kind: 'one', gap: leave, lane: gaps.take(leave, shared(edge)) };
    const corridor = corridorOf(from.column, to.column, grid.columns);
    return {
      kind: 'around',
      leave, leaveLane: gaps.take(leave, `from ${edge[0]}`),
      corridor, corridorLane: corridors.take(corridor, shared(edge)),
      enter, enterLane: gaps.take(enter, `to ${edge[1]}`),
    };
  }

  const middles = grid.rows.map((row) => spots.get(row[0] ?? '')?.y ?? 0);
  const yOf = (gap: number, lane: number): number => {
    const above = gap < 0 ? 0 : (middles[gap] ?? 0) + sizes.height / 2;
    const below = gap + 1 < middles.length ? (middles[gap + 1] ?? 0) - sizes.height / 2 : above + sizes.gapY;
    // Under the last row of a band the lines stay near it: the title of the next band is below.
    const middle = below - above > sizes.gapY + 6 ? above + sizes.gapY / 2 : (above + below) / 2;
    return middle + gaps.offset(gap, lane, sizes.gapY - 8);
  };
  const xOf = (corridor: number, lane: number): number =>
    sizes.edge + corridor * grid.step - sizes.gapX / 2 + (corridor === 0 ? 4 : corridor === grid.columns ? -4 : 0) + corridors.offset(corridor, lane, sizes.gapX - 4);

  const lines = ways.map(({ edge, from, to, way }) => {
    const step = to.row > from.row ? 1 : -1;
    const start: Point = [from.x, from.y + (step * sizes.height) / 2];
    const end: Point = [to.x, to.y - (step * sizes.height) / 2];
    return { edge, points: [start, ...bends(way, start, end), end] };
  });

  function bends(way: Way, start: Point, end: Point): Point[] {
    if (way.kind === 'straight') return [];
    if (way.kind === 'one') {
      const y = yOf(way.gap, way.lane);
      return [[start[0], y], [end[0], y]];
    }
    const [leave, x, enter] = [yOf(way.leave, way.leaveLane), xOf(way.corridor, way.corridorLane), yOf(way.enter, way.enterLane)];
    return [[start[0], leave], [x, leave], [x, enter], [end[0], enter]];
  }
  return { lines, tracks: gaps.most };
}

/** The corridor that makes the shortest way. Corridor `n` is on the left of column `n`; the two outer ones come last. */
function corridorOf(from: number, to: number, columns: number): number {
  let best = to;
  let least = Infinity;
  for (let corridor = 0; corridor <= columns; corridor += 1) {
    const outer = corridor === 0 || corridor === columns ? 0.6 : 0;
    const length = Math.abs(corridor - 0.5 - from) + Math.abs(corridor - 0.5 - to) * 1.01 + outer;
    if (length < least) [best, least] = [corridor, length];
  }
  return best;
}

function countOf(ids: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

/** The path of a line, its corners rounded. */
export function pathOf(points: readonly Point[]): string {
  const near = (from: Point, to: Point, length: number): Point => {
    const whole = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return [from[0] + ((to[0] - from[0]) * length) / whole, from[1] + ((to[1] - from[1]) * length) / whole];
  };
  const text = (point: Point): string => point.map((value) => Math.round(value * 10) / 10).join(' ');
  return points.map((point, index) => {
    const [before, after] = [points[index - 1], points[index + 1]];
    if (before === undefined) return `M${text(point)}`;
    if (after === undefined) return `L${text(point)}`;
    const radius = Math.min(5, Math.hypot(point[0] - before[0], point[1] - before[1]) / 2, Math.hypot(after[0] - point[0], after[1] - point[1]) / 2);
    return `L${text(near(point, before, radius))}Q${text(point)} ${text(near(point, after, radius))}`;
  }).join('');
}

/** Where a line crosses the top of a band: an instance borrowed from the container below. */
export function crossingsOf(points: readonly Point[], tops: readonly number[]): Point[] {
  return tops.flatMap((top) => points.flatMap((point, index): Point[] => {
    const before = points[index - 1];
    return before !== undefined && (before[1] - top) * (point[1] - top) < 0 ? [[point[0], top]] : [];
  }));
}
