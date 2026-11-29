import { describe, expect, it } from 'vitest';
import * as search from '../../src/generator/cycleSearch';
import type { CycleMember } from '../../src/generator/cycleSearch';
import {
  elementaryCycles,
  exhaustiveCyclePaths,
  exhaustiveGroupCycles,
  multiCompleteMembers,
} from '../helpers/t03c1-cycle-oracle';

const COUNT = 60;

interface RetainedGroup {
  readonly first: readonly string[];
  readonly contributions: readonly string[];
}
interface Grouping {
  readonly reports: readonly { ids: string[] }[];
  readonly groups: readonly RetainedGroup[];
}
type CycleGroupsFn = (
  graph: ReadonlyMap<string, readonly string[]>,
  tokenOf: (id: string) => string,
  multiTokens: ReadonlySet<string>,
) => Grouping;

function groupingOf(): CycleGroupsFn {
  const candidate: unknown = (search as Record<string, unknown>).cycleGroups;
  expect(typeof candidate, 'cycleSearch exports the streaming cycleGroups').toBe('function');
  return candidate as CycleGroupsFn;
}

function tokenOfMembers(members: readonly CycleMember[]): (id: string) => string {
  const tokens = new Map(members.map((member) => [member.id, member.tokenId]));
  return (id) => tokens.get(id) ?? id;
}

describe('T03 C1 cycle search keeps one path per group', () => {
  it('P7 a complete multi digraph of 60 contributions keeps one path per group and per contribution', () => {
    const cycleGroups = groupingOf();
    const members = multiCompleteMembers(COUNT);
    const edges = search.cycleEdges(members);
    const base = exhaustiveCyclePaths(edges);
    // Base materializes one array per back edge: 60 self loops plus 1770 inner back edges.
    expect(base.length).toBe(COUNT + (COUNT * (COUNT - 1)) / 2);

    const grouping = cycleGroups(edges, tokenOfMembers(members), new Set(['Multi']));
    const retainedPaths = grouping.groups.length
      + grouping.groups.reduce((total, group) => total + group.contributions.length, 0);
    expect(grouping.groups.length).toBe(1);
    expect(retainedPaths).toBeLessThanOrEqual(COUNT + 1);
    expect(grouping.reports).toEqual(
      exhaustiveGroupCycles(base, tokenOfMembers(members), new Set(['Multi'])),
    );
    expect(grouping.reports).toHaveLength(COUNT);
  });

  it('P7 reports equal the exhaustive search on a ring, a self loop and two overlapping cycles', () => {
    const cycleGroups = groupingOf();
    const cases: CycleMember[][] = [
      [
        { id: 'a', tokenId: 'A', dependencies: ['B'] },
        { id: 'b', tokenId: 'B', dependencies: ['C'] },
        { id: 'c', tokenId: 'C', dependencies: ['A'] },
      ],
      [{ id: 'solo', tokenId: 'Solo', dependencies: ['Solo'] }],
      [
        { id: 'a', tokenId: 'A', dependencies: ['B', 'C'] },
        { id: 'b', tokenId: 'B', dependencies: ['A'] },
        { id: 'c', tokenId: 'C', dependencies: ['A', 'B'] },
      ],
      [
        { id: 'host', tokenId: 'Host', dependencies: ['Item'] },
        { id: 'i0', tokenId: 'Item', dependencies: ['Host'] },
        { id: 'i1', tokenId: 'Item', dependencies: ['Host'] },
      ],
    ];
    for (const members of cases) {
      const edges = search.cycleEdges(members);
      const tokenOf = tokenOfMembers(members);
      for (const multi of [new Set<string>(), new Set(['Item', 'Multi', 'Solo'])]) {
        const grouping = cycleGroups(edges, tokenOf, multi);
        expect(grouping.reports).toEqual(exhaustiveGroupCycles(exhaustiveCyclePaths(edges), tokenOf, multi));
      }
    }
  });

  it('P8 every report is a real elementary cycle and no contribution outside a cycle is reported', () => {
    const cycleGroups = groupingOf();
    // Deterministic small graphs: 3 locals and a multi token of 3 contributions, edges picked by a fixed LCG.
    let seed = 12345;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const tokens = ['L0', 'L1', 'L2', 'M', 'N'];
    const multi = new Set(['M', 'N']);
    let reported = 0;
    for (let round = 0; round < 60; round += 1) {
      const members: CycleMember[] = [];
      for (const token of tokens) {
        const count = multi.has(token) ? 3 : 1;
        for (let index = 0; index < count; index += 1) {
          const dependencies = tokens.filter(() => random() < 0.25);
          members.push({ id: count === 1 ? token : `${token}${index}`, tokenId: token, dependencies });
        }
      }
      const edges = search.cycleEdges(members);
      const tokenOf = tokenOfMembers(members);
      const onCycle = new Set(elementaryCycles(edges).flatMap((cycle) => cycle.slice(0, -1)));
      const { reports } = cycleGroups(edges, tokenOf, multi);
      expect(reports.length > 0, `round ${round}`).toBe(onCycle.size > 0);
      for (const { ids } of reports) {
        const anchor = ids[ids.length - 2];
        expect(anchor !== undefined && onCycle.has(anchor), `round ${round} anchor ${anchor}`).toBe(true);
        expect(ids[0]).toBe(ids[ids.length - 1]);
        const single = new Set(ids.map(tokenOf)).size === 1 && ids.length === 2;
        if (!single) {
          expect(new Set(ids.slice(0, -1)).size, `round ${round} elementary`).toBe(ids.length - 1);
          for (let index = 0; index + 1 < ids.length; index += 1) {
            expect(edges.get(ids[index] as string), `round ${round} edge`).toContain(ids[index + 1]);
          }
        }
      }
      expect(new Set(reports.map(({ ids }) => ids.join('>'))).size).toBe(reports.length);
      reported += reports.length;
    }
    expect(reported).toBeGreaterThan(60);
  });

  it('P7 forEachCycle visits every back edge without handing out copies', () => {
    const forEachCycle: unknown = (search as Record<string, unknown>).forEachCycle;
    expect(typeof forEachCycle, 'cycleSearch exports forEachCycle').toBe('function');
    const visit = forEachCycle as (
      graph: ReadonlyMap<string, readonly string[]>,
      visitor: (path: readonly string[], start: number) => void,
    ) => void;
    const members = multiCompleteMembers(8);
    const edges = search.cycleEdges(members);
    const seen: string[][] = [];
    visit(edges, (path, start) => {
      seen.push(path.slice(start).concat(path[start] ?? ''));
    });
    expect(seen).toEqual(exhaustiveCyclePaths(edges));
  });
});
