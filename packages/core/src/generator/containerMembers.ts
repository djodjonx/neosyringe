import type { DependencyGraph, DependencyNode } from '../model/graph';
import type { EmitContext, GetImport } from './emitContext';
import { resolveTokenKey } from './FactoryEmitter';
import { realm } from './fragments';
import { visitServices } from './graphReading';
import { assertParentsMethod, disposerMember, initializationJobs, initSchedulerMember, syncNeoFailMethod, touchClosedMethod } from './LifecycleEmitter';
import { READABLE_NAMES, type MemberNames } from './memberNames';
import { observationMembers, type ObservationInput } from './observationEmitter';
import { afterStore, isBorrowedInstance } from './ResolveEmitter';
import { controllerTypeName, idleSignalMember, signalMembers, signalTypeName } from './signalEmitter';

/** The members of the container class that both emitters write: its state fields, runtime helpers and eager lines. */

/** An object or a function can be marked borrowed. A primitive has no disposer. */
const BORROWED_OBJECT = "typeof __neoHeld === 'object' && __neoHeld !== null";
const BORROWED_HELD = `(${BORROWED_OBJECT}) || typeof __neoHeld === 'function'`;

/** Scope and lifecycle fields shared by both emitters. */
export function containerState(context: EmitContext, eagerLines: string[], hoistLife = false): { stateFields: string; eagerField: string } {
  const { graph, hasAsync, className, reconfigurable } = context;
  const seeds = borrowedSeeds(graph);
  // No seed: the key exists and holds `undefined`, the set is created by the first `_neoBorrow`. A seed creates it here.
  const initial = seeds.length === 0
    ? 'undefined'
    : `new ${realm('WeakSet')}<object>(((__neoSeeds: readonly unknown[]) => __neoSeeds.filter((__neoHeld): __neoHeld is object => ${BORROWED_HELD}))([${seeds.join(', ')}]))`;
  const borrowed = `private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = ${initial};
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (${BORROWED_OBJECT})) {
      if (this._borrowed === undefined) this._borrowed = new ${realm('WeakSet')}<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }`;
  const scopeFields = `private _closed = false;
  ${borrowed}
  private _destroyWork?: Promise<void> | undefined;`;
  const eagerField = !hasAsync && eagerLines.length > 0 ? '\n  private _eagerOnce = false;' : '';
  // The life base declares these six and has no constructor: the container initialises them as class fields, so its constructor assigns only `name`.
  const lifeFields = `protected _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  protected _initWork: Promise<void> | undefined = undefined;
  protected _failure: unknown = undefined;
  protected _initRunning = false;
  protected _closed = false;
  protected _destroyWork: Promise<void> | undefined = undefined;`;
  if (hoistLife) return { stateFields: `${lifeFields}\n  private _initJournal: unknown[] = [];\n  ${borrowed}`, eagerField: '' };
  const stateFields = hasAsync
    ? `private _state: 'created' | 'initializing' | 'cancelling' ${reconfigurable ? "| 'reconfiguring' " : ''}| 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: ${controllerTypeName(className)} | undefined; signal?: ${signalTypeName(className)} | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
  private _failure: unknown;
  private _neoFailedAt: unknown;
  private _initRunning = false;
  private _initJournal: unknown[] = [];
  ${scopeFields}
  declare private _syncInit: number;`
    : `${reconfigurable ? 'private _reconfiguring = false;\n  ' : ''}private _failure?: unknown;
  ${scopeFields}`;
  return { stateFields, eagerField };
}

/** Leading text of every generated container. Empty: the container imports nothing from Node. */
export function generatedContainerHeader(): string {
  return '';
}

/**
 * True when `initialize()` runs its steps as jobs: the container has async steps of its own and a bounded concurrency
 * above 1 meets at least two of them. Only then is `__neoRunJobs` a member. `minimal` is the profile `initialize()` is
 * emitted for: it changes the text of a step, never how many there are.
 */
export function runsJobs(context: EmitContext): boolean {
  return context.hasAsync && initializationJobs(context) !== undefined;
}

export function runtimeHelpers(context: EmitContext, disposer: boolean, jobs: boolean, signalClass?: string, hoistLife = false): string {
  const { hasAsync, shared, parents } = context;
  const observation: ObservationInput | undefined = context.observation
    ? { className: context.className, containerId: context.containerId, hasAsync, minimal: context.minimal, reconfigurable: context.reconfigurable }
    : undefined;
  if (hoistLife) {
    const parts: string[] = [];
    if (jobs) parts.push(initSchedulerMember());
    if (signalClass !== undefined && shared !== undefined) parts.push(idleSignalMember(signalClass, shared.refs().controller));
    if (parents) parts.push(assertParentsMethod());
    return parts.join('\n\n  ');
  }
  const parentMethod = parents ? `\n\n  ${assertParentsMethod()}` : '';
  return `${touchClosedMethod(observation !== undefined)}${parentMethod}
  ${hasAsync ? '' : syncNeoFailMethod()}${disposer ? `\n\n  ${disposerMember()}` : ''}${jobs ? `\n\n  ${initSchedulerMember()}` : ''}${signalClass === undefined ? '' : `\n\n  ${signalMembers(signalClass, hasAsync, shared)}`}${observation === undefined ? '' : `\n\n  ${observationMembers(observation)}`}`;
}

function borrowedSeeds(graph: DependencyGraph): string[] {
  const seeds: string[] = [];
  visitServices(graph, (node) => {
    if (node.service.type !== 'value' || !isBorrowedInstance(node.service)) return;
    if (node.service.valueCapture) seeds.push(node.service.valueCapture);
  });
  return seeds;
}

/** Absent and explicit open emit the same text. ADR006 line 9. */
export function openModeMark(mode: 'open' | 'closed' | undefined): string {
  return mode === 'closed' ? '' : '';
}

export function eagerSyncLines(graph: DependencyGraph, getImport: GetImport, hasAsync: boolean, members: MemberNames = READABLE_NAMES): string[] {
  if (graph.optimizationMode !== 'closed') return [];
  const lines: string[] = [];
  const pushNode = (node: DependencyNode, factoryId: string) => {
    // An alias builds nothing (the analyzer refuses it as an eager root): its target is what an eager list names.
    if (node.service.isAsync || node.service.type === 'alias') return;
    const tokenKey = resolveTokenKey(node.service, getImport);
    if (node.service.lifecycle === 'transient') {
      lines.push(`{ this.${factoryId}(); }`);
      return;
    }
    const stored = afterStore('__neoEager', tokenKey, hasAsync, isBorrowedInstance(node.service));
    lines.push(`{ if (!this.instances.has(${tokenKey})) { const __neoEager = this.${factoryId}(); ${stored} } }`);
  };
  for (const id of graph.eagerRoots ?? []) {
    const node = graph.nodes.get(id);
    if (node) pushNode(node, members.factory(id));
    graph.multiNodes?.get(id)?.forEach((item, index) => {
      pushNode(item, members.factory(id, index));
    });
  }
  return lines;
}
