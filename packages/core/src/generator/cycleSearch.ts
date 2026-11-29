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

const HASH_MASK = (1n << 53n) - 1n;
const FNV_PRIME = 1099511628211n;
const HASH_SEED_A = (14695981039346656037n & HASH_MASK) || 1n;
const HASH_SEED_B = (0x6c62272e07bb0142n & HASH_MASK) || 1n;

/** FNV-1a folded into 53 bits and never zero, so a path sum cannot overflow a bigint step or vanish. */
function tokenHash(text: string, seed: bigint): bigint {
  let hash = seed;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * FNV_PRIME) & HASH_MASK;
  }
  return hash === 0n ? 1n : hash;
}

function fenwickAdd(tree: (bigint | undefined)[], index: number, delta: bigint): void {
  for (let at = index; at < tree.length; at += at & -at) tree[at] = (tree[at] ?? 0n) + delta;
}

function fenwickSum(tree: readonly (bigint | undefined)[], index: number): bigint {
  let total = 0n;
  for (let at = index; at > 0; at -= at & -at) total += tree[at] ?? 0n;
  return total;
}

function fenwickAddCount(tree: (number | undefined)[], index: number, delta: number): void {
  for (let at = index; at < tree.length; at += at & -at) tree[at] = (tree[at] ?? 0) + delta;
}

function fenwickSumCount(tree: readonly (number | undefined)[], index: number): number {
  let total = 0;
  for (let at = index; at > 0; at -= at & -at) total += tree[at] ?? 0;
  return total;
}

/**
 * One report per token set, from a single streaming search.
 * A group keeps its first path. When a back edge starts from a contribution of a multi token, that
 * contribution gets its own report, so every registration that closes a cycle is reported once and a
 * contribution outside the cycle is not. The path is copied once per distinct source, never per back edge.
 * The token set of a back edge is a prefix difference of two Fenwick trees (a 53-bit hash and a distinct
 * count). `tokenOf` runs once when a node is entered. The sorted key is built the first time a hash is
 * seen, and checked once on the next hit, so a later back edge does not walk the cycle.
 */
export function cycleGroups(
  graph: ReadonlyMap<string, readonly string[]>,
  tokenOf: (id: string) => string,
  multiTokens: ReadonlySet<string>,
): CycleGrouping {
  const groups = new Map<string, OpenGroup>();
  const hashToExact = new Map<string, string>();
  const hashConfirmed = new Set<string>();
  const poisoned = new Set<string>();
  const width = graph.size + 1;
  const fenwickA: (bigint | undefined)[] = new Array(width);
  const fenwickB: (bigint | undefined)[] = new Array(width);
  const fenwickCount: (number | undefined)[] = new Array(width);
  const tokenAt: string[] = [];
  const hashAtA: bigint[] = [];
  const hashAtB: bigint[] = [];
  const prevAt: number[] = [];
  const last = new Map<string, number>();
  const state = new Map<string, 1 | 2>();
  const path: string[] = [];
  const position = new Map<string, number>();
  const frames: Frame[] = [];

  const move = (index: number, delta: 1 | -1): void => {
    const hashA = hashAtA[index] as bigint;
    const hashB = hashAtB[index] as bigint;
    const signedA = delta === 1 ? hashA : -hashA;
    const signedB = delta === 1 ? hashB : -hashB;
    fenwickAdd(fenwickA, index + 1, signedA);
    fenwickAdd(fenwickB, index + 1, signedB);
    fenwickAddCount(fenwickCount, index + 1, delta);
  };

  const enter = (id: string): void => {
    state.set(id, 1);
    const index = path.length;
    position.set(id, index);
    path.push(id);
    frames.push({ id, next: 0, dependencies: graph.get(id) ?? [] });
    const token = tokenOf(id);
    const previous = last.get(token) ?? -1;
    tokenAt[index] = token;
    hashAtA[index] = tokenHash(token, HASH_SEED_A);
    hashAtB[index] = tokenHash(token, HASH_SEED_B);
    prevAt[index] = previous;
    if (previous >= 0) move(previous, -1);
    move(index, 1);
    last.set(token, index);
  };

  const leave = (): void => {
    const index = path.length - 1;
    const token = tokenAt[index] as string;
    const previous = prevAt[index] as number;
    move(index, -1);
    if (previous >= 0) {
      move(previous, 1);
      last.set(token, previous);
    } else last.delete(token);
    path.pop();
  };

  const sortedKey = (start: number): string => {
    const tokens = new Set<string>();
    for (let index = start; index < path.length; index += 1) tokens.add(tokenAt[index] as string);
    return [...tokens].sort().join('\0');
  };

  const cycleSetKey = (start: number): string => {
    const hashA = fenwickSum(fenwickA, path.length) - fenwickSum(fenwickA, start);
    const hashB = fenwickSum(fenwickB, path.length) - fenwickSum(fenwickB, start);
    const distinct = fenwickSumCount(fenwickCount, path.length) - fenwickSumCount(fenwickCount, start);
    const hashKey = `${hashA}:${hashB}:${distinct}`;
    if (poisoned.has(hashKey)) return sortedKey(start);
    const known = hashToExact.get(hashKey);
    if (known === undefined) {
      const exact = sortedKey(start);
      hashToExact.set(hashKey, exact);
      return exact;
    }
    if (!hashConfirmed.has(hashKey)) {
      hashConfirmed.add(hashKey);
      const exact = sortedKey(start);
      if (exact !== known) {
        poisoned.add(hashKey);
        hashToExact.delete(hashKey);
        return exact;
      }
    }
    return known;
  };

  for (const root of graph.keys()) {
    if (state.has(root)) continue;
    enter(root);
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      if (!frame) break;
      if (frame.next === frame.dependencies.length) {
        frames.pop();
        leave();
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
        const distinct = fenwickSumCount(fenwickCount, path.length) - fenwickSumCount(fenwickCount, start);
        const key = cycleSetKey(start);
        let group = groups.get(key);
        const created = group === undefined;
        if (!group) {
          group = {
            first: path.slice(start).concat(path[start] as string),
            single: distinct === 1 && multiTokens.has(tokenAt[start] as string),
            sources: new Map(),
          };
          groups.set(key, group);
        }
        const source = path[path.length - 1] as string;
        if (!multiTokens.has(tokenAt[path.length - 1] as string) || group.sources.has(source)) continue;
        // The back edge that opens a group has already been copied as `first`: the source shares it.
        group.sources.set(source, group.single ? undefined : created ? group.first : path.slice(start).concat(path[start] as string));
      }
    }
  }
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
