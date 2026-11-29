import type { CycleMember } from '../../src/generator/cycleSearch';

/**
 * Reference copy of the exhaustive cycle enumeration of base da6641b
 * (cycleSearch.cyclePaths + groupCycles). It copies one path per back edge.
 * Tests use it as the oracle the streaming search must equal.
 */
interface Frame {
  id: string;
  next: number;
  dependencies: readonly string[];
}

export function exhaustiveCyclePaths(graph: ReadonlyMap<string, readonly string[]>): string[][] {
  const state = new Map<string, 1 | 2>();
  const path: string[] = [];
  const position = new Map<string, number>();
  const cycles: string[][] = [];
  const frames: Frame[] = [];
  const enter = (id: string): void => {
    state.set(id, 1);
    position.set(id, path.length);
    path.push(id);
    frames.push({ id, next: 0, dependencies: graph.get(id) ?? [] });
  };
  for (const root of graph.keys()) {
    if (state.has(root)) continue;
    enter(root);
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      if (!frame) break;
      if (frame.next === frame.dependencies.length) {
        frames.pop();
        path.pop();
        position.delete(frame.id);
        state.set(frame.id, 2);
        continue;
      }
      const dependency = frame.dependencies[frame.next];
      frame.next += 1;
      if (dependency === undefined) continue;
      if (!graph.has(dependency)) continue;
      if (!state.has(dependency)) enter(dependency);
      else if (state.get(dependency) === 1) {
        const start = position.get(dependency);
        if (start === undefined) continue;
        cycles.push(path.slice(start).concat(dependency));
      }
    }
  }
  return cycles;
}

/**
 * Grouping rule of the streaming search, written over the full list of paths.
 * One report per token set. When a back edge of the set starts from a multi contribution, that
 * contribution gets one report: `[id, id]` for a set of one multi token, else the first path it closes.
 * A contribution that closes no back edge is not reported.
 */
export function exhaustiveGroupCycles(
  paths: readonly (readonly string[])[],
  tokenOf: (id: string) => string,
  multiTokens: ReadonlySet<string>,
): { ids: string[] }[] {
  const groups = new Map<string, string[][]>();
  for (const path of paths) {
    const body = path.slice(0, -1);
    if (body.length === 0) continue;
    const tokens = [...new Set(body.map((id) => tokenOf(id)))].sort();
    const key = tokens.join('\0');
    const list = groups.get(key);
    const copy = [...path];
    if (list) list.push(copy);
    else groups.set(key, [copy]);
  }
  const reports: { ids: string[] }[] = [];
  for (const [key, list] of groups) {
    const first = list[0];
    if (!first) continue;
    const single = !key.includes('\0') && multiTokens.has(key);
    const bySource = new Map<string, string[]>();
    for (const cycle of list) {
      const source = cycle[cycle.length - 2];
      if (source === undefined || !multiTokens.has(tokenOf(source)) || bySource.has(source)) continue;
      bySource.set(source, single ? [source, source] : cycle);
    }
    if (bySource.size === 0) reports.push({ ids: first });
    else for (const ids of bySource.values()) reports.push({ ids });
  }
  return reports;
}

/** Every elementary cycle of a small graph, by brute force: each cycle once, from its smallest id. */
export function elementaryCycles(graph: ReadonlyMap<string, readonly string[]>): string[][] {
  const cycles: string[][] = [];
  const order = [...graph.keys()].sort();
  for (const root of order) {
    const path: string[] = [root];
    const walk = (id: string): void => {
      for (const next of graph.get(id) ?? []) {
        if (next === root) cycles.push([...path, root]);
        else if (next > root && graph.has(next) && !path.includes(next)) {
          path.push(next);
          walk(next);
          path.pop();
        }
      }
    };
    walk(root);
  }
  return cycles;
}

/** `count` contributions of one multi token, every one depending on that token. */
export function multiCompleteMembers(count: number): CycleMember[] {
  const members: CycleMember[] = [];
  for (let index = 0; index < count; index += 1) {
    members.push({ id: `m${index}`, tokenId: 'Multi', dependencies: ['Multi'] });
  }
  return members;
}
