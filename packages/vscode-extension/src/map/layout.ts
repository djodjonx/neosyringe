import { columnsOf, endUnder, gapUnder, linesOf, planOf, type Columns, type Edge, type Plan, type Point, type Sizes, type Spot } from './lines';

export type { Edge, Point, Sizes, Spot };

/**
 * Where the boxes and the lines of a picture go. One band per container on a shared grid of columns: the gaps between the
 * columns are straight corridors, so a line never crosses a box. Numbers only: nothing here reads the page.
 */

export interface Node {
  id: string;
  band: string;
}

export interface Picture {
  height: number;
  spots: Map<string, Spot>;
  bands: Array<{ id: string; top: number }>;
  lines: Array<{ edge: Edge; points: Point[] }>;
}

interface Grid {
  spots: Map<string, Spot>;
  rows: string[][];
  /** The first row of each band. */
  bands: Array<{ id: string; first: number }>;
}

type Links = Map<string, string[]>;

/** Two lines nearer than this look like one: a column less leaves more room between the others. */
const LEAST_SPACE = 4;

export function pictureOf(nodes: readonly Node[], edges: readonly Edge[], bands: readonly string[], width: number, sizes: Sizes): Picture {
  const known = new Set(nodes.map(({ id }) => id));
  const drawn = edges.filter(([from, to]) => from !== to && known.has(from) && known.has(to));
  for (let count = Math.max(1, Math.floor((width - 2 * sizes.edge + sizes.gapX) / (sizes.width + sizes.gapX))); ; count -= 1) {
    const grid = place(nodes, drawn, bands, count);
    const plan = planOf(grid.spots, count, drawn);
    const columns = columnsOf(plan, count, width, sizes);
    if (count === 1 || columns.space >= LEAST_SPACE) return draw(grid, plan, columns, width, sizes);
  }
}

/** From the grid to the pixels: the rows from top to bottom, then the lines, then all of it in the middle of the pane. */
function draw(grid: Grid, plan: Plan, columns: Columns, width: number, sizes: Sizes): Picture {
  const starts = new Map(grid.bands.map(({ id, first }) => [first, id]));
  const bands: Picture['bands'] = [];
  let height = 0;
  const rows = grid.rows.map((row, index) => {
    const band = starts.get(index);
    if (band !== undefined) {
      bands.push({ id: band, top: height });
      height += sizes.head;
    }
    const y = height + sizes.height / 2;
    for (const id of row) {
      const spot = grid.spots.get(id);
      if (spot !== undefined) [spot.x, spot.y] = [columns.columns[spot.column] ?? 0, y];
    }
    const last = index === grid.rows.length - 1 || starts.has(index + 1);
    height += sizes.height + (last ? endUnder(plan, index, sizes) : gapUnder(plan, index, sizes));
    return { y, last };
  });
  const lines = linesOf(plan, columns, rows, sizes);
  const xs = [
    ...[...grid.spots.values()].flatMap(({ x }) => [x - sizes.width / 2, x + sizes.width / 2]),
    ...lines.flatMap(({ points }) => points.map(([x]) => x)),
  ];
  const shift = xs.length === 0 ? 0 : Math.round((width - Math.min(...xs) - Math.max(...xs)) / 2);
  for (const spot of grid.spots.values()) spot.x += shift;
  for (const { points } of lines) for (const point of points) point[0] += shift;
  return { height, spots: grid.spots, bands, lines };
}

// ---- the boxes

function place(nodes: readonly Node[], edges: readonly Edge[], bands: readonly string[], columns: number): Grid {
  const needs: Links = new Map(nodes.map(({ id }) => [id, []]));
  const users: Links = new Map(nodes.map(({ id }) => [id, []]));
  for (const [from, to] of edges) {
    needs.get(from)?.push(to);
    users.get(to)?.push(from);
  }
  const grid: Grid = { spots: new Map(), rows: [], bands: [] };
  for (const band of bands) {
    const ids = nodes.filter((node) => node.band === band).map(({ id }) => id);
    if (ids.length === 0) continue;
    grid.bands.push({ id: band, first: grid.rows.length });
    for (const row of rowsOf(ids, needs, users, columns)) {
      const left = Math.floor((columns - row.length) / 2);
      row.forEach((id, index) => grid.spots.set(id, { column: left + index, row: grid.rows.length, x: 0, y: 0 }));
      grid.rows.push(row);
    }
  }
  straighten(grid, columns, needs, users);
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
function straighten(grid: Grid, columns: number, needs: Links, users: Links): void {
  const columnOf = (id: string): number => grid.spots.get(id)?.column ?? 0;
  for (let pass = 0; pass < 6; pass += 1) {
    for (const row of pass % 2 === 0 ? grid.rows : [...grid.rows].reverse()) {
      const wanted = new Map(row.map((id) => {
        const near = [...(users.get(id) ?? []), ...(needs.get(id) ?? [])];
        return [id, near.length === 0 ? columnOf(id) : near.reduce((sum, other) => sum + columnOf(other), 0) / near.length];
      }));
      const order = [...row].sort((left, right) => (wanted.get(left) ?? 0) - (wanted.get(right) ?? 0));
      nearest(order.map((id) => wanted.get(id) ?? 0), columns).forEach((column, index) => {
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
