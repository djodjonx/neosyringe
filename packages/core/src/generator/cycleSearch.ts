export interface CycleMember {
  id: string;
  tokenId: string;
  dependencies: readonly string[];
}

/**
 * Registration graph. A dependency that is not a local member is left out, a token a parent provides
 * included: a local registration of the same token (`scoped: true`) is a member and keeps its edges.
 * A set per member drops a repeated target and keeps the first-seen order.
 */
export function cycleEdges(members: readonly CycleMember[]): Map<string, readonly string[]> {
  const byToken = new Map<string, string[]>();
  for (const member of members) {
    const list = byToken.get(member.tokenId);
    if (list) list.push(member.id);
    else byToken.set(member.tokenId, [member.id]);
  }
  const graph = new Map<string, string[]>();
  for (const member of members) graph.set(member.id, []);
  for (const member of members) {
    const edges = graph.get(member.id);
    if (!edges) continue;
    const seen = new Set<string>();
    for (const dep of member.dependencies) {
      const targets = byToken.get(dep);
      if (!targets) continue;
      for (const target of targets) {
        if (seen.has(target)) continue;
        seen.add(target);
        edges.push(target);
      }
    }
  }
  return graph;
}

interface Frame {
  id: string;
  next: number;
  dependencies: readonly string[];
}

/**
 * Iterative depth-first search. Calls `visit` once per back edge with the live
 * stack and the index where the cycle starts. The cycle is `path.slice(start)`
 * followed by `path[start]`. The array is reused: copy it to keep it.
 */
export function forEachCycle(
  graph: ReadonlyMap<string, readonly string[]>,
  visit: (path: readonly string[], start: number) => void,
): void {
  const state = new Map<string, 1 | 2>();
  const path: string[] = [];
  const position = new Map<string, number>();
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
        visit(path, start);
      }
    }
  }
}

/** What one token-set group keeps: its first path and the multi contributions that closed a cycle. */
export interface CycleGroup {
  /** The first path of the group, copied once. It repeats its start at the end. */
  readonly first: readonly string[];
  /** Contribution ids of a multi token that were the source of a back edge, in first-seen order. Empty when none. */
  readonly contributions: readonly string[];
}

export interface CycleGrouping {
  /**
   * One report per token set, or one per multi contribution that closes a cycle of the set.
   * The last id before the repeated start is the anchor. A set made of one multi token reports `[id, id]`.
   */
  readonly reports: { ids: string[] }[];
  /** The only data kept from the search: one path per group, plus the multi contributions that closed a cycle. */
  readonly groups: readonly CycleGroup[];
}

interface OpenGroup {
  first: string[];
  /** A group made of one multi token: a contribution needs no path, it reads `[id, id]`. */
  single: boolean;
  /** Multi contribution that is the source of a back edge -> the first path closed by it, or undefined when `single`. */
  sources: Map<string, string[] | undefined>;
}

/**
 * One report per token set, from a single streaming search.
 * A group keeps its first path. When a back edge starts from a contribution of a multi token, that
 * contribution gets its own report, so every registration that closes a cycle is reported once and a
 * contribution outside the cycle is not. The path is copied once per distinct source, never per back edge.
 * The time per back edge stays linear in the cycle length: the token set is rebuilt from the live stack.
 */
export function cycleGroups(
  graph: ReadonlyMap<string, readonly string[]>,
  tokenOf: (id: string) => string,
  multiTokens: ReadonlySet<string>,
): CycleGrouping {
  const groups = new Map<string, OpenGroup>();
  forEachCycle(graph, (path, start) => {
    const tokens = new Set<string>();
    for (let index = start; index < path.length; index += 1) tokens.add(tokenOf(path[index] as string));
    const sorted = [...tokens].sort();
    const key = sorted.join('\0');
    let group = groups.get(key);
    const created = group === undefined;
    if (!group) {
      group = {
        first: path.slice(start).concat(path[start] as string),
        single: sorted.length === 1 && multiTokens.has(sorted[0] as string),
        sources: new Map(),
      };
      groups.set(key, group);
    }
    const source = path[path.length - 1] as string;
    if (!multiTokens.has(tokenOf(source)) || group.sources.has(source)) return;
    // The back edge that opens a group has already been copied as `first`: the source shares it.
    group.sources.set(source, group.single ? undefined : created ? group.first : path.slice(start).concat(path[start] as string));
  });
  const reports: { ids: string[] }[] = [];
  const kept: CycleGroup[] = [];
  for (const group of groups.values()) {
    kept.push({ first: group.first, contributions: [...group.sources.keys()] });
    if (group.sources.size === 0) {
      reports.push({ ids: [...group.first] });
      continue;
    }
    for (const [id, copy] of group.sources) reports.push({ ids: copy ? [...copy] : [id, id] });
  }
  return { reports, groups: kept };
}
