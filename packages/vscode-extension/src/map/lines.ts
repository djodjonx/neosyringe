/**
 * The way of each line between the boxes: along the gaps between the rows, and down the corridors between the columns.
 * First on the grid, where a line only has a place among its neighbours, so the gaps and the corridors get the room their
 * lines need; then in pixels.
 */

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

/** Between two lines side by side. */
const TRACK = 5;
/** In a corridor: this much, and less when the pane is narrow. Nearer than the last one, two lines look like one. */
const SPACES = [6, 5, 4] as const;
/** What a corridor with one more line costs, in columns. */
const CROWD = 0.15;

/** The lines that share a track, and how far it goes. */
interface Trunk {
  start: number;
  end: number;
  /** Below zero, most of its lines go to the left. */
  side: number;
}

interface Tracks {
  count: number;
  of: Map<string, number>;
}

type Way =
  | { kind: 'straight' }
  | { kind: 'one'; gap: number; key: string }
  | { kind: 'around'; leave: number; corridor: number; key: string; enter: number };

export interface Plan {
  ways: Array<{ edge: Edge; from: Spot; to: Spot; way: Way }>;
  /** The tracks of the upper half (`2 * gap`) and of the lower half (`2 * gap + 1`) of each gap. Gap `n` is under row `n`. */
  gaps: Map<number, Tracks>;
  corridors: Map<number, Tracks>;
}

const NONE: Tracks = { count: 0, of: new Map() };

/** Two trunks that never run side by side share a track. The tracks whose lines go to the left are on the left. */
function pack(trunks: ReadonlyMap<string, Trunk>): Tracks {
  const tracks: Array<{ end: number; side: number; keys: string[] }> = [];
  for (const [key, { start, end, side }] of [...trunks].sort(([, left], [, right]) => left.start - right.start || right.end - left.end)) {
    const free = tracks.find((track) => track.end < start);
    if (free === undefined) tracks.push({ end, side, keys: [key] });
    else {
      free.end = end;
      free.side += side;
      free.keys.push(key);
    }
  }
  tracks.sort((left, right) => left.side - right.side);
  return { count: tracks.length, of: new Map(tracks.flatMap(({ keys }, index) => keys.map((key) => [key, index]))) };
}

class Trunks {
  private readonly _at = new Map<number, Map<string, Trunk>>();

  add(at: number, key: string, ends: readonly [number, number], side = 0): void {
    const trunks = this._at.get(at) ?? new Map<string, Trunk>();
    this._at.set(at, trunks);
    const known = trunks.get(key);
    trunks.set(key, { start: Math.min(...ends, known?.start ?? Infinity), end: Math.max(...ends, known?.end ?? -Infinity), side: side + (known?.side ?? 0) });
  }

  /** How many other trunks a line would run along. */
  beside(at: number, key: string, ends: readonly [number, number]): number {
    return [...(this._at.get(at) ?? [])].filter(([other, { start, end }]) => other !== key && start <= Math.max(...ends) && end >= Math.min(...ends)).length;
  }

  packed(): Map<number, Tracks> {
    return new Map([...this._at].map(([at, trunks]) => [at, pack(trunks)]));
  }
}

/** The lines that leave one service share their first part, the ones that enter one share their last. */
export function planOf(spots: ReadonlyMap<string, Spot>, columns: number, edges: readonly Edge[]): Plan {
  const gaps = new Trunks();
  const corridors = new Trunks();
  const at = new Map([...spots].map(([id, { row, column }]) => [`${row}:${column}`, id]));
  const leaving = countOf(edges.map(([from]) => from));
  const entering = countOf(edges.map(([, to]) => to));
  /** The services at the other end of the lines above and below each box. */
  const linked = { above: new Map<string, Set<string>>(), below: new Map<string, Set<string>>() };
  const link = (side: 'above' | 'below', id: string, other: string): void => {
    linked[side].set(id, (linked[side].get(id) ?? new Set()).add(other));
  };
  const drawn = edges.flatMap((edge) => {
    const [from, to] = [spots.get(edge[0]), spots.get(edge[1])];
    return from === undefined || to === undefined ? [] : [{ edge, from, to }];
  });
  for (const { edge, from, to } of drawn) {
    const down = to.row > from.row;
    link(down ? 'below' : 'above', edge[0], edge[1]);
    link(down ? 'above' : 'below', edge[1], edge[0]);
  }

  /** Whether the box that faces `id` across the gap has a line of its own there: the two would be on one another. */
  const faced = (id: string, other: string, step: number): boolean => {
    const spot = spots.get(id);
    const facing = at.get(`${(spot?.row ?? 0) + step}:${spot?.column ?? 0}`);
    return facing !== undefined && facing !== other && [...(linked[step === 1 ? 'above' : 'below'].get(facing) ?? [])].some((end) => end !== id);
  };

  const straight = (from: Spot, to: Spot, step: number): boolean => {
    if (from.column !== to.column || from.row === to.row) return false;
    for (let row = from.row + step; row !== to.row; row += step) if (at.has(`${row}:${from.column}`)) return false;
    return true;
  };

  const wayOf = (edge: Edge, from: Spot, to: Spot): Way => {
    const step = to.row > from.row ? 1 : -1;
    if (straight(from, to, step)) return { kind: 'straight' };
    const keys = [`from ${edge[0]}`, `to ${edge[1]}`] as const;
    const wide = (leaving.get(edge[0]) ?? 0) > (entering.get(edge[1]) ?? 0) ? 0 : 1;
    // A line leaves in the half of the gap next to its box, and enters in the other: it never covers the one of the box it faces.
    const leave = step === 1 ? 2 * from.row : 2 * from.row - 1;
    const enter = step === 1 ? 2 * to.row - 1 : 2 * to.row;
    if (from.row + step === to.row) {
      const free = [!faced(edge[1], edge[0], -step), !faced(edge[0], edge[1], step)];
      const chosen = free[wide] === true ? wide : 1 - wide;
      if (free[chosen] === true) {
        const [gap, key] = [chosen === 0 ? leave : enter, keys[chosen] ?? ''];
        gaps.add(gap, key, [from.column, to.column]);
        return { kind: 'one', gap, key };
      }
    }
    const key = keys[wide];
    const corridor = corridorOf(from.column, to.column, columns, (candidate) => corridors.beside(candidate, key, [leave, enter]));
    const side = (column: number): number => (column < corridor ? -1 : 1);
    corridors.add(corridor, key, [leave, enter], side(from.column) + side(to.column));
    gaps.add(leave, keys[0], [from.column, corridor - 0.5]);
    gaps.add(enter, keys[1], [corridor - 0.5, to.column]);
    return { kind: 'around', leave, corridor, key, enter };
  };

  const ways = drawn.map(({ edge, from, to }) => ({ edge, from, to, way: wayOf(edge, from, to) }));
  return { ways, gaps: gaps.packed(), corridors: corridors.packed() };
}

/** The corridor that makes the shortest way with the fewest lines beside it. Corridor `n` is on the left of column `n`; the two outer ones come last. */
function corridorOf(from: number, to: number, columns: number, beside: (corridor: number) => number): number {
  let best = to;
  let least = Infinity;
  for (let corridor = 0; corridor <= columns; corridor += 1) {
    const outer = corridor === 0 || corridor === columns ? 0.6 : 0;
    const length = Math.abs(corridor - 0.5 - from) + Math.abs(corridor - 0.5 - to) * 1.01 + outer + beside(corridor) * CROWD;
    if (length < least) [best, least] = [corridor, length];
  }
  return best;
}

function countOf(ids: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

// ---- the room the lines need

const tracksIn = (plan: Plan, gap: number): number => (plan.gaps.get(2 * gap)?.count ?? 0) + (plan.gaps.get(2 * gap + 1)?.count ?? 0);

/** Between two rows: the arrows need 10 pixels under the last line. */
export const gapUnder = (plan: Plan, row: number, sizes: Sizes): number => Math.max(sizes.gapY, 19 + (tracksIn(plan, row) - 1) * TRACK);

/** Between the last row of a band and the next band: the lines stay above its top. */
export const endUnder = (plan: Plan, row: number, sizes: Sizes): number => Math.max(sizes.edge, 14 + (tracksIn(plan, row) - 1) * TRACK);

export interface Columns {
  /** Between two lines of one corridor. */
  space: number;
  /** The middle of each column, and of each corridor. */
  columns: number[];
  corridors: number[];
}

/** Each corridor as wide as its lines need, and the room that is left shared between all of them. */
export function columnsOf(plan: Plan, count: number, width: number, sizes: Sizes): Columns {
  const tracks = Array.from({ length: count + 1 }, (_, corridor) => plan.corridors.get(corridor)?.count ?? 0);
  const outer = (corridor: number): boolean => corridor === 0 || corridor === count;
  const needed = (space: number): number[] => tracks.map((lines, corridor) => Math.max(outer(corridor) ? sizes.edge : sizes.gapX, 10 + (lines - 1) * space));
  const left = (space: number): number => width - count * sizes.width - needed(space).reduce((sum, room) => sum + room, 0);
  const between = tracks.reduce((sum, lines) => sum + Math.max(0, lines - 1), 0);
  // No room for the least of them: the lines share what there is.
  const space = SPACES.find((candidate) => left(candidate) >= 0) ?? Math.max(0, (width - count * sizes.width - 2 * sizes.edge - (count - 1) * sizes.gapX) / between);
  const extra = Math.max(0, left(space)) / count;
  const found: Columns = { space, columns: [], corridors: [] };
  let x = 0;
  needed(space).forEach((room, corridor) => {
    const whole = room + (outer(corridor) ? extra / 2 : extra);
    found.corridors.push(x + whole / 2);
    x += whole;
    if (corridor < count) found.columns.push(x + sizes.width / 2);
    x += sizes.width;
  });
  return found;
}

// ---- the lines

/** Every line, once the boxes have their place.. */
export function linesOf(plan: Plan, at: Columns, rows: ReadonlyArray<{ y: number; last: boolean }>, sizes: Sizes): Array<{ edge: Edge; points: Point[] }> {
  const half = sizes.height / 2;
  const yOf = (place: number, key: string): number => {
    const gap = Math.floor(place / 2);
    const above = plan.gaps.get(2 * gap)?.count ?? 0;
    const track = (plan.gaps.get(place) ?? NONE).of.get(key) ?? 0;
    const index = place === 2 * gap ? track : above + track;
    const count = tracksIn(plan, gap);
    const row = rows[gap];
    if (row === undefined) return 0;
    if (row.last) return row.y + half + 7 + index * TRACK;
    return row.y + half + (gapUnder(plan, gap, sizes) - (count - 1) * TRACK) / 2 + index * TRACK;
  };
  const xOf = (corridor: number, key: string): number => {
    const { count, of } = plan.corridors.get(corridor) ?? NONE;
    return (at.corridors[corridor] ?? 0) + ((of.get(key) ?? 0) - (count - 1) / 2) * at.space;
  };
  return plan.ways.map(({ edge, from, to, way }) => {
    const side = (to.row > from.row ? 1 : -1) * half;
    const [start, end]: [Point, Point] = [[from.x, from.y + side], [to.x, to.y - side]];
    if (way.kind === 'straight') return { edge, points: [start, end] };
    if (way.kind === 'one') {
      const y = yOf(way.gap, way.key);
      return { edge, points: [start, [from.x, y], [to.x, y], end] };
    }
    const [leave, x, enter] = [yOf(way.leave, `from ${edge[0]}`), xOf(way.corridor, way.key), yOf(way.enter, `to ${edge[1]}`)];
    return { edge, points: [start, [from.x, leave], [x, leave], [x, enter], [to.x, enter], end] };
  });
}
