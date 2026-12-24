import { describe, expect, it } from 'vitest';
import { crossingsOf, nearest, pathOf, pictureOf, type Edge, type Node, type Picture, type Sizes } from '../src/map/layout';
import { SHOP_NEEDS } from './helpers/states';

const SIZES: Sizes = { width: 100, height: 24, gapX: 20, gapY: 24, edge: 12, head: 30 };

const nodes = (band: string, ...ids: string[]): Node[] => ids.map((id) => ({ id, band }));
const rowsOf = (picture: Picture): string[][] => {
  const rows = new Map<number, Array<[number, string]>>();
  for (const [id, { row, x }] of picture.spots) rows.set(row, [...(rows.get(row) ?? []), [x, id]]);
  return [...rows].sort(([left], [right]) => left - right).map(([, row]) => row.sort(([left], [right]) => left - right).map(([, id]) => id));
};

/** The boxes a line goes through, its own two apart. */
function crossed(picture: Picture): string[] {
  return picture.lines.flatMap(({ edge, points }) => [...picture.spots].filter(([id, { x, y }]) => !edge.includes(id) && points.some((point, index) => {
    const before = points[index - 1];
    if (before === undefined) return false;
    const [left, right] = [Math.min(before[0], point[0]), Math.max(before[0], point[0])];
    const [top, bottom] = [Math.min(before[1], point[1]), Math.max(before[1], point[1])];
    return left < x + SIZES.width / 2 && right > x - SIZES.width / 2 && top < y + SIZES.height / 2 && bottom > y - SIZES.height / 2;
  })).map(([id]) => `${edge.join(' > ')} through ${id}`));
}

/** 120 services in two bands, each needing up to three later ones: the same at each run. */
function web(): { all: Node[]; edges: Edge[] } {
  const all = Array.from({ length: 120 }, (_, index): Node => ({ id: `n${index}`, band: index < 40 ? 'child' : 'parent' }));
  const edges = all.flatMap(({ id }, index): Edge[] => [7, 13, 41].filter((step) => (index * step) % 3 !== 0 && index + step < 120).map((step) => [id, `n${index + step}`]));
  return { all, edges };
}

/** The sizes and the graph of `examples/shop` in the panel. */
const PANEL: Sizes = { width: 145, height: 24, gapX: 18, gapY: 24, edge: 12, head: 38 };
const shopAt = (width: number): Picture => pictureOf(
  Object.entries(SHOP_NEEDS).flatMap(([band, services]) => nodes(band, ...Object.keys(services))),
  Object.values(SHOP_NEEDS).flatMap((services) => Object.entries(services).flatMap(([from, needs]) => needs.map((to): Edge => [from, to]))),
  Object.keys(SHOP_NEEDS), width, PANEL,
);

interface Run {
  edge: Edge;
  /** The line it is on, and where it starts and ends along it. */
  at: number;
  start: number;
  end: number;
}

/** The straight parts of the lines: upright (`0`) or flat (`1`). */
const runsOf = (picture: Picture, flat: 0 | 1): Run[] => picture.lines.flatMap(({ edge, points }) => points.flatMap((point, index): Run[] => {
  const before = points[index - 1];
  if (before === undefined || before[flat] !== point[flat]) return [];
  const [start, end] = [before[1 - flat] ?? 0, point[1 - flat] ?? 0].sort((left, right) => left - right);
  return [{ edge, at: point[flat], start: start ?? 0, end: end ?? 0 }];
}));

/** The lines that run side by side too near to be told apart, with no service in common. */
const stuck = (picture: Picture, least: number): string[] => ([0, 1] as const).flatMap((flat) => {
  const runs = runsOf(picture, flat);
  return runs.flatMap((run, index) => runs.slice(index + 1).filter((other) => !run.edge.some((id) => other.edge.includes(id))
    && Math.abs(run.at - other.at) < least - 0.001 && Math.min(run.end, other.end) - Math.max(run.start, other.start) > 0)
    .map((other) => `${run.edge.join(' > ')} on ${other.edge.join(' > ')}`));
});

describe('the boxes', () => {
  it('a service is above what it needs, whatever the order it is given in', () => {
    const picture = pictureOf(nodes('app', 'pool', 'api', 'log'), [['api', 'pool'], ['pool', 'log'], ['api', 'log']], ['app'], 400, SIZES);
    expect(rowsOf(picture)).toEqual([['api'], ['pool'], ['log']]);
  });

  it('a band is under the one before it, and a band with no service has none', () => {
    const picture = pictureOf([...nodes('app', 'pool'), ...nodes('requests', 'api')], [['api', 'pool']], ['requests', 'empty', 'app'], 400, SIZES);
    expect(picture.bands.map(({ id }) => id)).toEqual(['requests', 'app']);
    const top = picture.bands[1]?.top ?? 0;
    expect(picture.spots.get('api')?.y).toBeLessThan(top);
    expect(picture.spots.get('pool')?.y).toBeGreaterThan(top + SIZES.head);
  });

  it('a row has as many boxes as the width holds, and one at least', () => {
    const many = nodes('app', 'a', 'b', 'c', 'd');
    expect(rowsOf(pictureOf(many, [], ['app'], 12 + 100 + 20 + 100 + 12, SIZES)).map((row) => row.length)).toEqual([2, 2]);
    expect(rowsOf(pictureOf(many, [], ['app'], 12 + 100 + 20 + 100 + 11, SIZES)).map((row) => row.length)).toEqual([1, 1, 1, 1]);
    expect(rowsOf(pictureOf(many, [], ['app'], 0, SIZES)).map((row) => row.length)).toEqual([1, 1, 1, 1]);
  });

  it('a cycle, a service that needs itself and a link to nothing end, with every box drawn once', () => {
    const picture = pictureOf(nodes('app', 'a', 'b', 'c'), [['a', 'b'], ['b', 'c'], ['c', 'a'], ['a', 'a'], ['a', 'gone']], ['app'], 400, SIZES);
    expect(rowsOf(picture).flat().sort()).toEqual(['a', 'b', 'c']);
    expect(picture.lines.map(({ edge }) => edge.join(' > '))).toEqual(['a > b', 'b > c', 'c > a']);
  });

  it('nothing to draw is an empty picture', () => {
    expect(pictureOf([], [], ['app'], 400, SIZES)).toEqual({ height: 0, spots: new Map(), bands: [], lines: [] });
  });

  it('no two boxes share a place, and all of them are in the width', () => {
    const { all, edges } = web();
    const { spots, height } = pictureOf(all, edges, ['child', 'parent'], 640, SIZES);
    expect(new Set([...spots.values()].map(({ x, y }) => `${x} ${y}`)).size).toBe(120);
    for (const { x, y } of spots.values()) {
      expect(x - SIZES.width / 2).toBeGreaterThanOrEqual(0);
      expect(x + SIZES.width / 2).toBeLessThanOrEqual(640);
      expect(y + SIZES.height / 2).toBeLessThanOrEqual(height);
    }
  });

  it('the columns chosen are the nearest to the wishes, in order, none twice', () => {
    expect(nearest([], 3)).toEqual([]);
    expect(nearest([1.4], 3)).toEqual([1]);
    expect(nearest([0, 0, 0], 3)).toEqual([0, 1, 2]);
    expect(nearest([2, 2], 4)).toEqual([1, 2]);
    expect(nearest([0.1, 2.9], 4)).toEqual([0, 3]);
  });
});

describe('the lines', () => {
  it('a line goes from the bottom of a service to the top of what it needs', () => {
    const picture = pictureOf(nodes('app', 'a', 'b'), [['a', 'b']], ['app'], 400, SIZES);
    const [a, b] = [picture.spots.get('a'), picture.spots.get('b')];
    expect(picture.lines[0]?.points).toEqual([[a?.x, (a?.y ?? 0) + 12], [b?.x, (b?.y ?? 0) - 12]]);
  });

  it('no line goes through a box, in a wide panel and in a narrow one', () => {
    const { all, edges } = web();
    for (const width of [260, 640, 1500]) {
      const picture = pictureOf(all, edges, ['child', 'parent'], width, SIZES);
      expect(picture.lines).toHaveLength(edges.length);
      expect(crossed(picture)).toEqual([]);
    }
  });

  it('the lines that leave one service share one track, two services have two', () => {
    const fan = pictureOf(nodes('app', 'a', 'b', 'c', 'd'), [['a', 'b'], ['a', 'c'], ['a', 'd']], ['app'], 400, SIZES);
    const tracks = (picture: Picture): Set<number | undefined> => new Set(picture.lines.filter(({ points }) => points.length > 2).map(({ points }) => points[1]?.[1]));
    expect(tracks(fan).size).toBe(1);
    const two = pictureOf(nodes('app', 'a', 'b', 'c', 'd'), [['a', 'c'], ['a', 'd'], ['b', 'c'], ['b', 'd']], ['app'], 400, SIZES);
    expect(tracks(two).size).toBe(2);
  });

  it('a gap with many tracks is higher, one with few is not', () => {
    const gap = (count: number): number => {
      const [up, down] = [Array.from({ length: count }, (_, index) => `u${index}`), Array.from({ length: count }, (_, index) => `d${index}`)];
      const picture = pictureOf(nodes('app', ...up, ...down), up.flatMap((from) => down.map((to): Edge => [from, to])), ['app'], 2000, SIZES);
      return (picture.spots.get('d0')?.y ?? 0) - (picture.spots.get('u0')?.y ?? 0) - SIZES.height;
    };
    const fans = pictureOf(nodes('app', 'a', 'b', 'c', 'd', 'e', 'f'), [['a', 'c'], ['a', 'd'], ['b', 'e'], ['b', 'f']], ['app'], 2000, SIZES);
    expect(gap(1)).toBe(24);
    expect((fans.spots.get('c')?.y ?? 0) - (fans.spots.get('a')?.y ?? 0) - SIZES.height).toBe(24);
    expect(gap(6)).toBeGreaterThan(24);
  });

  it('a picture with free columns is in the middle of the pane, its lines too', () => {
    const picture = pictureOf(nodes('app', 'a', 'b'), [['a', 'b']], ['app'], 12 + 100 + 20 + 100 + 12, SIZES);
    expect(picture.spots.get('a')?.x).toBe(122);
    expect(picture.lines[0]?.points.map(([x]) => x)).toEqual([122, 122]);
  });

  it('two lines that share no service stay 4 pixels apart, in a wide panel and in a narrow one', () => {
    for (const width of [360, 560, 600, 900, 1400]) expect({ width, stuck: stuck(shopAt(width), 4) }).toEqual({ width, stuck: [] });
  });

  it('no line runs along the top of a band', () => {
    for (const width of [360, 560, 900]) {
      const picture = shopAt(width);
      const tops = picture.bands.slice(1).map(({ top }) => top);
      expect(runsOf(picture, 1).filter(({ at }) => tops.some((top) => Math.abs(at - top) < 4)).map(({ edge }) => edge.join(' > '))).toEqual([]);
    }
  });

  it('two lines that never run side by side share a track', () => {
    // Each group is two services that need the same two others: three of them side by side, then one alone.
    const groups = (count: number): Picture => {
      const all = Array.from({ length: count }, (_, index) => ['a', 'b', 'c', 'd'].map((name) => `${name}${index}`));
      const row = (first: number): string[] => all.flatMap((group) => group.slice(first, first + 2));
      return pictureOf(nodes('app', ...row(0), ...row(2)), all.flatMap(([a = '', b = '', c = '', d = '']): Edge[] => [[a, c], [a, d], [b, c], [b, d]]), ['app'], 24 + count * 240, SIZES);
    };
    expect(rowsOf(groups(3)).map((row) => row.length)).toEqual([6, 6]);
    expect(stuck(groups(3), 4)).toEqual([]);
    expect(groups(3).height).toBe(groups(1).height);
  });

  it('a picture gives up a column before it squeezes its lines', () => {
    // Two columns fit, not the lines between them: `u` services of one band each need their own of the other, on the other side.
    const count = 12;
    const [up, down] = [Array.from({ length: count }, (_, index) => `u${index}`), Array.from({ length: count }, (_, index) => `d${index}`)];
    const edges = up.map((id, index): Edge => [id, `d${(index * 5 + 1) % count}`]);
    const at = (width: number): Picture => pictureOf([...nodes('requests', ...up), ...nodes('app', ...down)], edges, ['requests', 'app'], width, SIZES);
    const least = 12 + 100 + 20 + 100 + 12;
    expect(rowsOf(at(least)).every((row) => row.length === 1)).toBe(true);
    expect(rowsOf(at(least + 60)).some((row) => row.length === 2)).toBe(true);
    for (const width of [least, least + 60]) expect(stuck(at(width), 4)).toEqual([]);
  });

  it('when the corridor in the middle is crowded, a line goes around by the side', () => {
    const picture = shopAt(360);
    const first = Math.min(...[...picture.spots.values()].map(({ x }) => x)) - PANEL.width / 2;
    expect(Math.min(...picture.lines.flatMap(({ points }) => points.map(([x]) => x)))).toBeLessThan(first);
  });

  it('in a corridor the lines of the left column are on the left', () => {
    const edges: Edge[] = [['r1', 'r2'], ['r2', 'r3'], ['r1', 'r3'], ['l1', 'l2'], ['l2', 'l3'], ['l1', 'l3']];
    for (const given of [edges, [...edges].reverse()]) {
      const picture = pictureOf(nodes('app', 'l1', 'r1', 'l2', 'r2', 'l3', 'r3'), given, ['app'], 12 + 100 + 20 + 100 + 12, SIZES);
      const corridor = (side: string): number => picture.lines.find(({ edge }) => edge.join() === `${side}1,${side}3`)?.points[2]?.[0] ?? 0;
      const [left, right] = (picture.spots.get('l1')?.x ?? 0) < (picture.spots.get('r1')?.x ?? 0) ? ['l', 'r'] : ['r', 'l'];
      expect(corridor(left ?? '')).toBeLessThan(corridor(right ?? ''));
    }
  });

  it('in a pane too narrow for all its lines, they share the room there is', () => {
    const all = nodes('app', ...Array.from({ length: 40 }, (_, index) => `n${index}`));
    const edges = all.flatMap(({ id }, index): Edge[] => [5, 7, 11].map((step) => [id, `n${(index * step + 3) % 40}`]));
    const picture = pictureOf(all, edges, ['app'], 160, SIZES);
    const xs = picture.lines.flatMap(({ points }) => points.map(([x]) => x));
    expect(stuck(picture, 1)).toEqual([]);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(160);
  });

  it('a line that enters another band says where', () => {
    const picture = pictureOf([...nodes('requests', 'api'), ...nodes('app', 'pool')], [['api', 'pool']], ['requests', 'app'], 400, SIZES);
    const top = picture.bands[1]?.top ?? 0;
    expect(crossingsOf(picture.lines[0]?.points ?? [], [top])).toEqual([[picture.spots.get('api')?.x, top]]);
    expect(crossingsOf(picture.lines[0]?.points ?? [], [])).toEqual([]);
  });

  it('a path is rounded at its corners only', () => {
    expect(pathOf([[0, 0], [0, 40]])).toBe('M0 0L0 40');
    expect(pathOf([[0, 0], [0, 20], [30, 20]])).toBe('M0 0L0 15Q0 20 5 20L30 20');
    expect(pathOf([[0, 0], [0, 4], [30, 4]])).toBe('M0 0L0 2Q0 4 2 4L30 4');
  });
});
