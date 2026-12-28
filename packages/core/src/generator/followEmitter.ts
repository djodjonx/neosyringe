import type { EmitContext } from './emitContext';
import { realm } from './fragments';

/**
 * A mock set or cleared on a parent reaches its children (#584). Every text of this file is for a build with test
 * overrides (`context.reconfigurable`): another build writes none of it.
 *
 * A container with a `useContainer` parent registers itself in it from its constructor. The parent keeps a `WeakRef`, so
 * it never keeps a dropped or destroyed child alive, and the call is optional, so a `declareContainerTokens` adapter or a
 * container of another build stays accepted and `new` stays pure for a bundler.
 *
 * `override`, `overrideMany` and `clearOverrides` of a container with children wait, unarmed, until no container of the
 * tree is busy: a child that initializes can still read its parent. Then every container of the tree is armed, each
 * child resets its caches, the deepest first, and the parent runs its own transition. A version number read by the child
 * before its cache was refused: a child would dispose late, after its parent, from a `resolve` that cannot await.
 *
 * The members named without `private` are called across containers, through {@link PEER}.
 */

/** What one container reads of another of its tree. */
const PEER = '{ _neoCollect(found: Set<unknown>): void; _neoBusy(root: unknown): Promise<unknown> | undefined; _neoArm(): boolean; _neoReset(errors: unknown[]): Promise<void>; _closed?: boolean; _destroyWork?: Promise<void> | undefined }';

/** The statement of a constructor that registers the new container in its parents. Empty when there is nothing to follow. */
export function followStatement(context: Pick<EmitContext, 'reconfigurable' | 'parents'>): string {
  if (!context.reconfigurable || !context.parents) return '';
  return ' this.legacy?.forEach((__neoParent) => (__neoParent as { _neoFollow?(child: object): void } | null | undefined)?._neoFollow?.(this)); ';
}

/** The statement that arms this container: its reads and calls answer `NEO_CONTAINER_BUSY` until `_reconfigure` ends. */
function armStatement(hasAsync: boolean): string {
  return hasAsync ? `this._state = 'reconfiguring';` : 'this._reconfiguring = true;';
}

/** The children of a container, and what a parent call asks of each container of the tree. */
function treeMembers(context: EmitContext): string {
  const { hasAsync, minimal } = context;
  const failed = hasAsync ? `this._state === 'failed' || this._failure !== undefined` : 'this._failure !== undefined';
  const moving = minimal ? '' : '\n    if (this !== __neoRoot && this._neoMoving) return this._neoMoving;';
  const lifecycle = hasAsync
    ? `if (this._state === 'initializing' || this._state === 'cancelling') return this._initWork ?? ${realm('Promise')}.resolve();
    if (this._state === 'reconfiguring') return this._neoWork ?? ${realm('Promise')}.resolve();`
    : `if (this._reconfiguring) return this._neoWork ?? ${realm('Promise')}.resolve();`;
  return `private _neoRefs?: Set<WeakRef<object>> | undefined;
  private _neoRoom = 8;
  private _neoWork?: Promise<unknown> | undefined;
  private _neoResetDone?: (() => void) | undefined;

  _neoFollow(__neoChild: object): void {
    const __neoRefs = this._neoRefs ??= new ${realm('Set')}<WeakRef<object>>();
    if (__neoRefs.size >= this._neoRoom) {
      for (const __neoRef of __neoRefs) if (__neoRef.deref() === undefined) __neoRefs.delete(__neoRef);
      this._neoRoom = __neoRefs.size * 2 + 8;
    }
    __neoRefs.add(new ${realm('WeakRef')}(__neoChild));
  }

  _neoCollect(__neoFound: Set<unknown>): void {
    if (__neoFound.has(this)) return;
    for (const __neoRef of this._neoRefs ?? []) {
      const __neoChild = __neoRef.deref() as ${PEER} | undefined;
      if (__neoChild === undefined || (__neoChild._closed && !__neoChild._destroyWork)) this._neoRefs?.delete(__neoRef);
      else __neoChild._neoCollect(__neoFound);
    }
    __neoFound.add(this);
  }

  _neoBusy(__neoRoot: unknown): Promise<unknown> | undefined {
    if (this._destroyWork) return this._destroyWork;${moving}
    ${lifecycle}
    return undefined;
  }

  _neoArm(): boolean {
    if (this._touchClosed(false) || ${failed}) return false;
    ${armStatement(hasAsync)}
    this._neoWork = new ${realm('Promise')}<void>((resolve) => { this._neoResetDone = resolve; });
    return true;
  }

  async _neoReset(__neoChildFailures: unknown[]): Promise<void> {
    try {
      await this._reconfigure(() => {});
    } catch (__neoChildError) {
      __neoChildFailures.push(__neoChildError);
    }
    this._neoResetDone?.();
  }`;
}

/**
 * The transition of `override`, `overrideMany` and `clearOverrides`: alone, it is `_reconfigure` armed at once. Every
 * failure of a child is the `AggregateError` of a disposal: the first one is thrown and holds the others, so a container
 * with nothing to dispose still names no `AggregateError`.
 */
function transitionMembers(context: EmitContext): string {
  const { hasAsync } = context;
  const failed = hasAsync ? `this._state === 'failed'` : 'this._failure !== undefined';
  return `private _neoMoving?: Promise<void> | undefined;

  private _neoTransition(__neoApply: () => void): Promise<void> {
    const __neoTree = new ${realm('Set')}<unknown>();
    this._neoCollect(__neoTree);
    if (__neoTree.size === 1) {
      ${armStatement(hasAsync)}
      const __neoRun = this._reconfigure(__neoApply);
      this._neoWork = __neoRun;
      return __neoRun;
    }
    const __neoMove = this._neoSpread(__neoApply);
    this._neoMoving = __neoMove;
    this._neoWork = __neoMove;
    const __neoClear = (): void => { if (this._neoMoving === __neoMove) this._neoMoving = undefined; };
    void __neoMove.then(__neoClear, __neoClear);
    return __neoMove;
  }

  private async _neoSpread(__neoApply: () => void): Promise<void> {
    let __neoTree: Set<unknown>;
    for (;;) {
      __neoTree = new ${realm('Set')}<unknown>();
      this._neoCollect(__neoTree);
      const __neoWaits: Promise<unknown>[] = [];
      for (const __neoNode of __neoTree) {
        const __neoWait = (__neoNode as ${PEER})._neoBusy(this);
        if (__neoWait) __neoWaits.push(__neoWait);
      }
      if (__neoWaits.length === 0) break;
      await ${realm('Promise')}.allSettled(__neoWaits);
    }
    if (${failed}) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    ${armStatement(hasAsync)}
    __neoTree.delete(this);
    const __neoArmed = ([...__neoTree] as ${PEER}[]).filter((__neoNode) => __neoNode._neoArm());
    const __neoChildFailures: unknown[] = [];
    for (const __neoChild of __neoArmed) await __neoChild._neoReset(__neoChildFailures);
    try {
      await this._reconfigure(__neoApply);
    } catch (__neoOwnError) {
      if (__neoChildFailures.length === 0) throw __neoOwnError;
      __neoChildFailures.push(__neoOwnError);
    }
    if (__neoChildFailures.length === 0) return;
    const __neoFirst = __neoChildFailures[0] as { errors?: unknown[] };
    __neoFirst.errors?.push(...__neoChildFailures.slice(1));
    throw __neoFirst;
  }`;
}

/**
 * The members of a container that has test overrides or follows a parent. A minimal container has no `override`: it only
 * follows, and forwards a parent call to its own children.
 */
export function followMembers(context: EmitContext): string {
  return context.minimal ? treeMembers(context) : `${treeMembers(context)}\n\n  ${transitionMembers(context)}`;
}
