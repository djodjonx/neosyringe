import { resolveTokenKey } from './tokenKeys';
import type { DependencyGraph, TokenId } from '../model/graph';
import { multiRegistrationKey } from './FactoryEmitter';
import type { EmitContext } from './emitContext';
import { MinIndexQueue } from './minHeap';
import { afterStore, isBorrowedInstance } from './ResolveEmitter';
import { aliasPlanOf, orderingDependencies } from '../model/aliasPlan';
import { observeBegin } from './observationEmitter';

/** The order of the asynchronous initialization steps, and the stable sort the disposal slots share. */

interface OrderedStep {
  id: string;
  line: string;
}

/**
 * Ready steps leave in initial-index order. A constraint cycle is not a
 * service cycle: the steps that never become ready keep their source order.
 */
export function stableOrder<T extends { id: string }>(
  steps: readonly T[],
  before: ReadonlyMap<string, ReadonlySet<string>>,
  stats?: { visits: number; heapOps: number; comparisons: number },
): T[] {
  const visit = (): void => {
    if (stats) stats.visits += 1;
  };
  const heapOp = (): void => {
    if (stats) stats.heapOps += 1;
  };
  const ranks = new Map<string, number>();
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    if (!step || ranks.has(step.id)) throw new Error('duplicate step id');
    ranks.set(step.id, index);
  }
  const pending = Array.from({ length: steps.length }, () => 0);
  const successors: number[][] = [];
  for (let index = 0; index < steps.length; index += 1) successors.push([]);
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    if (!step) continue;
    visit();
    for (const predecessor of before.get(step.id) ?? []) {
      visit();
      const rank = ranks.get(predecessor);
      if (rank === undefined) continue;
      pending[index] = (pending[index] ?? 0) + 1;
      successors[rank]?.push(index);
    }
  }
  const ready = new MinIndexQueue(stats);
  for (let index = 0; index < pending.length; index += 1) {
    if ((pending[index] ?? 0) === 0) {
      ready.push(index);
      heapOp();
    }
  }
  const emitted = new Set<number>();
  const result: T[] = [];
  while (ready.size > 0) {
    const index = ready.pop();
    heapOp();
    emitted.add(index);
    const step = steps[index];
    if (step) result.push(step);
    visit();
    for (const next of successors[index] ?? []) {
      visit();
      const count = (pending[next] ?? 0) - 1;
      pending[next] = count;
      if (count === 0) {
        ready.push(next);
        heapOp();
      }
    }
  }
  steps.forEach((step, index) => {
    if (!emitted.has(index)) result.push(step);
  });
  return result;
}

function collectMultiAsyncLines(
  context: EmitContext,
  add: (id: string, line: string) => void,
  multiIds: Map<string, string[]>,
): void {
  const { graph, observation, members } = context;
  if (!graph.multiNodes) return;
  for (const [tokenId, nodes] of graph.multiNodes) {
    const ids: string[] = [];
    nodes.forEach((node, index) => {
      if (!node.service.isAsync || node.service.lifecycle !== 'singleton') return;
      const id = `multi:${tokenId}:${index}`;
      const key = multiRegistrationKey(node, tokenId, index);
      const factoryId = members.factory(tokenId, index);
      add(id, `{ ${observedStep(observation, id, `const __neoValue = await this.${factoryId}(); ${afterStore('__neoValue', key, true, isBorrowedInstance(node.service))}`, key)} }`);
      ids.push(id);
    });
    multiIds.set(tokenId, ids);
  }
}

function linkAsyncConsumers(
  graph: DependencyGraph,
  multiIds: Map<string, string[]>,
  needs: (id: string, pred: string) => void,
): void {
  for (const [tokenId, node] of graph.nodes) {
    for (const dep of node.service.factoryDependencies ?? []) {
      if (!dep.all) continue;
      for (const pred of multiIds.get(dep.tokenId) ?? []) needs(`node:${tokenId}`, pred);
    }
  }
}

function linkNodeOrder(
  sorted: TokenId[],
  graph: DependencyGraph,
  needs: (id: string, pred: string) => void,
): void {
  const plan = aliasPlanOf(graph);
  for (const tokenId of sorted) {
    const node = graph.nodes.get(tokenId);
    if (!node) continue;
    for (const dep of orderingDependencies(plan, node.dependencies)) needs(`node:${tokenId}`, `node:${dep}`);
  }
}

/**
 * The async initialization steps of a graph, in the stable topological order, with the steps each multi token stands
 * for. A step is an async singleton registration or an async singleton multi contribution. A transient one is never a
 * step: the analyzer refuses it, and a hand-built graph that has one gets none.
 */
export function asyncSteps(context: EmitContext): OrderedStep[] {
  const { graph, sorted, getImport, minimal, observation, members } = context;
  const steps: OrderedStep[] = [];
  const ids = new Set<string>();
  const multiIds = new Map<string, string[]>();
  const add = (id: string, line: string) => {
    if (ids.has(id)) return;
    ids.add(id);
    steps.push({ id, line });
  };

  for (const tokenId of sorted) {
    const node = graph.nodes.get(tokenId);
    if (!node?.service.isAsync || node.service.lifecycle !== 'singleton') continue;
    const factoryId = members.factory(tokenId);
    const tokenKey = resolveTokenKey(node.service, getImport);
    const create = observedStep(observation, tokenId, `const __neoValue = await this.${factoryId}(); ${afterStore('__neoValue', tokenKey, true, isBorrowedInstance(node.service))}`, tokenKey);
    // The minimal profile has no override table to consult.
    add(`node:${tokenId}`, minimal ? `{ ${create} }` : `if (!this.overrides.has(${tokenKey})) { ${create} }`);
  }

  collectMultiAsyncLines(context, add, multiIds);

  const before = new Map<string, Set<string>>();
  const needs = (id: string, pred: string) => {
    if (!ids.has(id) || !ids.has(pred) || id === pred) return;
    const set = before.get(id) ?? new Set<string>();
    set.add(pred);
    before.set(id, set);
  };

  if (graph.multiNodes) {
    for (const [tokenId, nodes] of graph.multiNodes) {
      nodes.forEach((node, index) => {
        const id = `multi:${tokenId}:${index}`;
        for (const dep of orderingDependencies(aliasPlanOf(graph), node.dependencies)) {
          needs(id, `node:${dep}`);
          for (const pred of multiIds.get(dep) ?? []) needs(id, pred);
        }
      });
    }
  }
  linkNodeOrder(sorted, graph, needs);
  linkAsyncConsumers(graph, multiIds, needs);
  return stableOrder(steps, before);
}

export function orderedAsyncLines(context: EmitContext): string[] {
  return asyncSteps(context).map((step) => step.line);
}

/**
 * One initialization step, observed when the build asks for it (topic 22): `initialize` begins before the step and ends
 * once, when its construct and its store have settled, or with the error that stops it. `registration` is the token id of
 * the graph, or `multi:<id>:<index>` for a contribution.
 */
function observedStep(observation: boolean, registration: string, step: string, failedAt: string): string {
  const remember = `this._neoFailedAt ??= ${failedAt};`;
  if (!observation) return `try { ${step} } catch (__neoThrown) { ${remember} throw __neoThrown; }`;
  return `const __neoOp = ${observeBegin('initialize', registration)}; try { ${step} __neoOp('ok'); } catch (__neoThrown) { ${remember} __neoOp('error', __neoThrown); throw __neoThrown; }`;
}
