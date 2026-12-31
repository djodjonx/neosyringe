
import * as Import_0 from '../../sources/production-http-src-container/shared/kit.ts';
import * as Import_1 from '../../sources/production-http-src-container/domain.ts';
import type { Probe as __neo_Type_Probe } from '../../sources/production-http-src-container/domain.ts';
import type { Pool as __neo_Type_Pool } from '../../sources/production-http-src-container/domain.ts';
const __neoCapture_Container_5772bfd8_0: __neo_Type_Probe = pilotPorts.probe;

type __NeoToken<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues<T extends readonly __NeoToken<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken<infer V> ? V : never;
};
type __NeoOverrideEntry = readonly [__NeoToken<unknown>, () => unknown];
type __NeoOverrideInvalid<E> = E extends __NeoOverrideEntry
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard<E extends readonly __NeoOverrideEntry[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

function NeoContainerInstallAsyncDispose<T extends new (...args: never[]) => { destroy: () => Promise<void> }>(ctor: T): T {
  const key = (Symbol as SymbolConstructor & { asyncDispose?: symbol }).asyncDispose;
  if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
    Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value(this: { destroy: () => Promise<void> }): Promise<void> { return this.destroy(); } });
  }
  return ctor;
}

// -- Container --
class NeoContainer {
  static __neoInstalled?: typeof NeoContainer;
  private instances = new Map<unknown, unknown>();
  private overrides = new Map<unknown, () => unknown>();
  private resolveListeners = new Set<(token: unknown, instance: unknown) => void>();
  private _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: NeoContainerController | undefined; signal?: NeoContainerSignal | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
  private _failure: unknown;
  private _neoFailedAt: unknown;
  private _initRunning = false;
  private _initJournal: unknown[] = [];
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = new WeakSet<object>(((__neoSeeds: readonly unknown[]) => __neoSeeds.filter((__neoHeld): __neoHeld is object => (typeof __neoHeld === 'object' && __neoHeld !== null) || typeof __neoHeld === 'function'))([__neoCapture_Container_5772bfd8_0]));
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;
  declare private _syncInit: number;

  // -- Factories --
  
  private create_Probe_ed58426c(): __neo_Type_Probe {
    return __neoCapture_Container_5772bfd8_0;
  }
  
  private create_Audit_3c589a3c(): InstanceType<typeof Import_0.MemoryAudit> {
    return new Import_0.MemoryAudit();
  }
  
  private create_Logger_066208f4(): InstanceType<typeof Import_1.AppLogger> {
    return new Import_1.AppLogger(this._resolveInternal("Probe_ed58426c"));
  }
  
  private create_AppCounter_daaa873c(): InstanceType<typeof Import_1.AppCounter> {
    return new Import_1.AppCounter(this._resolveInternal("Probe_ed58426c"));
  }
  
  private create_AppAuditor_59308011(): InstanceType<typeof Import_1.AppAuditor> {
    return new Import_1.AppAuditor(this._resolveInternal("Logger_066208f4"), this._resolveInternal("Audit_3c589a3c"));
  }
  
  private create_Pool_51384877(): unknown {
    const userFactory: () => __neo_Type_Pool | PromiseLike<__neo_Type_Pool> = async (): Promise<Pool> => {
        await Promise.resolve();
        return new MockPool(pilotPorts);
      };
    
    this._syncInit = (this._syncInit ?? 0) + 1;
    try {
      const __neoResult = userFactory();
      if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
        return Promise.resolve(__neoResult);
      }
      return __neoResult;
    } finally {
      this._syncInit = (this._syncInit ?? 0) - 1;
    }
  }

  constructor(
    private name: string = 'NeoContainer'
  ) {}

  private _touchClosed(mark: boolean): boolean {
    if (mark) this._closed = true;
    return this._closed;
  }
  

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private static __neoController(): NeoContainerController {
    const n = (globalThis as { AbortController?: new () => NeoContainerController }).AbortController;
    if (n !== undefined) return new n();
    const l = new Set<() => void>();
    let a = false;
    let r: unknown;
    return {
      signal: {
        get aborted() { return a; },
        get reason() { return r; },
        addEventListener(_t, f) { l.add(f); },
        removeEventListener(_t, f) { l.delete(f); },
      },
      abort(x) {
        if (a) return;
        a = true;
        r = x;
        const c = [...l];
        l.clear();
        for (const f of c) {
          try { f(); } catch (e) { void Promise.reject(e); }
        }
      },
    };
  }

  private static __neoIdle(): NeoContainerSignal {
    return NeoContainer.__neoIdleSignal ??= NeoContainer.__neoController().signal;
  }

  private _neoSignal(): NeoContainerSignal {
    if (!this._initRunning) return NeoContainer.__neoIdle();
    const __neoSlot = this._ic ??= {};
    let __neoController = __neoSlot.controller;
    if (__neoController === undefined) {
      __neoController = NeoContainer.__neoController();
      __neoSlot.controller = __neoController;
      if (__neoSlot.aborted !== undefined) __neoController.abort(__neoSlot.aborted.reason);
    }
    return __neoController.signal;
  }

  private _neoAbort(reason: unknown): void {
    const __neoSlot = this._ic ??= {};
    __neoSlot.aborted ??= { reason };
    __neoSlot.controller?.abort(reason);
  }

  private _neoCheck(): boolean {
    const __neoCancel = this._ic?.cancel;
    if (__neoCancel !== undefined) throw __neoCancel.reason;
    return this._state === 'destroying';
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["AppCounter_daaa873c", Import_1.AppCounter, "AppAuditor_59308011", Import_1.AppAuditor];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: NeoContainerSignal }): Promise<void> {
    if ((this._state === 'initializing' || this._state === 'cancelling') && this._syncInit > 0) return Promise.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));
    const __neoUser = options?.signal;
    if (this._state === 'initializing' || this._state === 'cancelling') {
      if (__neoUser !== undefined && __neoUser !== this._ic?.signal) return Promise.reject(this._neoFail('NEO_INIT_OPTIONS_CONFLICT', 'initialize() is running with another signal'));
      return this._initObserved ?? this._neoEarlyJoin();
    }
    if (this._state === 'ready') return Promise.resolve();
    if (this._state === 'failed') return Promise.reject(this._failure);
    if (this._state === 'destroying' || this._state === 'destroyed') {
      return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    }
    if (__neoUser !== undefined && (__neoUser === null || typeof __neoUser.addEventListener !== 'function' || typeof __neoUser.removeEventListener !== 'function')) return Promise.reject(new TypeError('initialize() needs an AbortSignal in options.signal'));
    return this._startInitialize(__neoUser);
  }

  private _startInitialize(__neoUser: NeoContainerSignal | undefined): Promise<void> {
    this._state = 'initializing';
    if (__neoUser !== undefined) {
      const __neoSlot = this._ic ??= {};
      __neoSlot.signal = __neoUser;
      __neoSlot.cancel = undefined;
      __neoSlot.aborted = undefined;
      __neoSlot.early = undefined;
    } else if (this._ic !== undefined) {
      this._ic.signal = undefined;
      this._ic.cancel = undefined;
      this._ic.aborted = undefined;
      this._ic.early = undefined;
    }
    if (__neoUser === undefined) {
      this._initObserved = undefined; const __neoRun = this._runInitialize();
      this._initWork = __neoRun;
      const __neoEarly = this._ic?.early;
      if (__neoEarly === undefined) {
        this._initObserved = __neoRun;
        return __neoRun;
      }
      if (this._ic !== undefined) this._ic.early = undefined;
      void __neoRun.then(__neoEarly.resolve, __neoEarly.reject);
      this._initObserved = __neoEarly.promise;
      return __neoEarly.promise;
    }
    let __neoResolve: () => void = () => {};
    let __neoReject: (reason: unknown) => void = () => {};
    const __neoObserved = new Promise<void>((resolve, reject) => {
      __neoResolve = resolve;
      __neoReject = reject;
    });
    this._initObserved = __neoObserved;
    const __neoRelay = (): void => {
      if (!this._initRunning && this._state !== 'initializing') return;
      const __neoReason: unknown = __neoUser?.reason;
      const __neoSlot = this._ic ??= {};
      __neoSlot.cancel = { reason: __neoReason };
      if (this._state === 'initializing') this._state = 'cancelling';
      __neoReject(__neoReason);
      this._neoAbort(__neoReason);
    };
    if (__neoUser.aborted) __neoRelay();
    else __neoUser.addEventListener('abort', __neoRelay, { once: true });
    const __neoWork = this._runInitialize();
    this._initWork = __neoWork;
    const __neoSettle = (): void => {
      __neoUser?.removeEventListener('abort', __neoRelay);
      const __neoSlot = this._ic;
      if (__neoSlot !== undefined && __neoSlot.signal === __neoUser) __neoSlot.signal = undefined;
    };
    void __neoWork.then(
      () => { __neoSettle(); __neoResolve(); },
      (__neoError: unknown) => { __neoSettle(); __neoReject(__neoError); },
    );
    return __neoObserved;
  }

  private _neoEarlyJoin(): Promise<void> {
    const __neoSlot = this._ic ??= {};
    let __neoEarly = __neoSlot.early;
    if (__neoEarly === undefined) {
      let __neoResolve: () => void = () => {};
      let __neoReject: (reason: unknown) => void = () => {};
      const __neoPromise = new Promise<void>((resolve, reject) => {
        __neoResolve = resolve;
        __neoReject = reject;
      });
      __neoEarly = { promise: __neoPromise, resolve: __neoResolve, reject: __neoReject };
      __neoSlot.early = __neoEarly;
    }
    return __neoEarly.promise;
  }

  private async _runInitialize(): Promise<void> {
    this._initRunning = true;
    this._neoFailedAt = undefined;
    try {
      this._neoCheck();
      if (this._neoCheck()) return;
      if (!this.overrides.has("Pool_51384877")) { try { const __neoValue = await this.create_Pool_51384877(); this.instances.set("Pool_51384877", __neoValue); if (this._initRunning) this._initJournal.push("Pool_51384877"); } catch (__neoThrown) { this._neoFailedAt ??= "Pool_51384877"; throw __neoThrown; } }
      if (this._neoCheck()) return;
      if (this._state === 'initializing') this._state = 'ready';
    } catch (__neoInitError) {
      this._failure = __neoInitError;
      if (this._state === 'destroying') throw __neoInitError;
      const __neoCleanup: unknown[] = [];
      const __neoSeen = new Set();
      for (const __neoKey of [...this._initJournal].reverse()) {
        const __neoInst = this.instances.get(__neoKey) as { dispose?: () => unknown } | null | undefined;
        this.instances.delete(__neoKey);
        if (__neoInst == null || this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) continue;
        __neoSeen.add(__neoInst);
        try {
          const __neoRun = this._neoDisposer(__neoInst);
          if (__neoRun) {
            const __neoResult = __neoRun();
            if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') await __neoResult;
          }
        } catch (__neoDisposeError) {
          __neoCleanup.push(__neoDisposeError);
        }
      }
      if (__neoCleanup.length === 0) {
        if ((this._state as string) !== 'destroying') this._state = 'failed';
        throw __neoInitError;
      }
      const __neoWrapped = new Error(__neoInitError instanceof Error ? __neoInitError.message : String(__neoInitError)) as Error & { cause?: unknown; cleanupErrors?: unknown[] };
      __neoWrapped.cause = __neoInitError;
      __neoWrapped.cleanupErrors = __neoCleanup;
      this._failure = __neoWrapped;
      if ((this._state as string) !== 'destroying') this._state = 'failed';
      throw __neoWrapped;
    } finally {
      this._initRunning = false;
      if (this._ic !== undefined) this._ic.controller = undefined;
    }
  }

  private _guardPublic(op: string = 'resolve()'): void {
    if (this._state !== 'ready') this._neoRefuse(op);
  }

  private _neoRefuse(op: string): void {
    if (this._state === 'created' || this._state === 'initializing' || this._state === 'cancelling') {
      throw this._neoFail('NEO_NOT_INITIALIZED', 'call await container.initialize() before ' + op);
    }
    if (this._state === 'failed') {
      throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + NeoContainer.formatToken(this._neoFailedAt)), this._failure);
    }
    if (this._state === 'destroying' || this._state === 'destroyed') {
      throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    }
  }

  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }

  public createScope(): NeoContainer {
    if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + NeoContainer.formatToken(this._neoFailedAt)));
  }
  if (this._state === 'initializing' || this._state === 'cancelling') {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
    return new NeoContainer(this.name);
  }

  public override<T>(token: __NeoToken<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard<E>): Promise<void>;
  public overrideMany(_entries: unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public clearOverrides(): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  /**
   * Subscribes to container events — currently only 'resolve', fired with the
   * token and the resolved instance every time resolve() succeeds (whether
   * served from cache, freshly created, an override, or a parent/legacy
   * container). Returns an unsubscribe function. A listener that throws is
   * caught and ignored — a bug in an observability hook must never break the
   * actual resolution it's observing.
   */
  public on<K>(event: 'resolve', listener: (token: K, instance: unknown) => void): () => void;
  public on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void {
    this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
    for (const listener of this.resolveListeners) {
      try {
        listener(token, instance);
      } catch {
        // A listener's own bug must never break the resolution it's observing.
      }
    }
  }

  public resolve<T>(token: __NeoToken<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._guardPublic();
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    // 0. An overridden token always wins, even over a cached real instance.
    if (this.overrides.has(token)) {
      if (!this.instances.has(token)) {
        const __neoMock = this.overrides.get(token)!();
        this.instances.set(token, __neoMock);
        this._neoBorrow(__neoMock);
      }
      const overridden = this.instances.get(token);
      this.notifyResolve(token, overridden);
      return overridden;
    }

    // 1. Try to resolve locally (or create if singleton)
    const result = this.resolveLocal(token);
    // A stored undefined is a value. A missing token still falls through.
    if (result !== undefined || this.instances.has(token)) {
      this.notifyResolve(token, result);
      return result;
    }
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);

    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  /**
   * Formats a token for error messages: a class token becomes its declared
   * name (not its entire stringified source), and a string token has its
   * trailing content-hash suffix stripped (not the raw hashed id).
   */
  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
  }

  public destroy(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    if (this._state === 'destroyed') return Promise.resolve();
    if (this._state === 'created') {
      this._state = 'destroyed';
      return Promise.resolve();
    }
    this._state = 'destroying';
    const __neoRun = (async () => {
      if (this._initWork) {
        try { await this._initWork; } catch { /* initialization failure stays on _failure */ }
      }
      try {
        await this._close();
      } finally {
        if (this._state === 'destroying') this._state = 'destroyed';
      }
    })();
    this._destroyWork = __neoRun;
    const __neoClear = () => { if (this._destroyWork === __neoRun) this._destroyWork = undefined; };
    void __neoRun.then(__neoClear, __neoClear);
    // The terminal state and the work are installed: a listener that calls destroy() or resolve() sees both.
    if (this._initRunning) this._neoAbort(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    return __neoRun;
  }

  private async _close(): Promise<void> {
    const __neoSeen = new Set();
    const __neoErrors: unknown[] = [];
    const __neoLost: unknown[] = [];
    let __neoK: unknown;
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "Pool_51384877", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
  }

  private _neoMiss(__neoErrors: unknown[], __neoLost: unknown[], __neoError: unknown, __neoKey: unknown): void { __neoErrors.push(__neoError); __neoLost.push(__neoKey); }
  private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>): unknown {
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst === undefined && !this.instances.has(__neoKey)) return __neoSeen;
    if (__neoInst != null) {
      const __neoN = __neoSeen.size;
      if (this._borrowed?.has(__neoInst) || __neoSeen.add(__neoInst).size === __neoN) return __neoSeen;
    }
    return __neoInst;
  }

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    return [];
  }

  public resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
  public resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
    this._guardPublic('resolveMany()');
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private resolveLocal(token: unknown): unknown {
    if (token === "Probe_ed58426c") { 
            if (!this.instances.has("Probe_ed58426c")) {
                const instance = this.create_Probe_ed58426c();
                this.instances.set("Probe_ed58426c", instance); this._neoBorrow(instance); if (this._initRunning) this._initJournal.push("Probe_ed58426c");
                return instance;
            }
            return this.instances.get("Probe_ed58426c");
           }
    if (token === "Audit_3c589a3c") { 
            if (!this.instances.has("Audit_3c589a3c")) {
                const instance = this.create_Audit_3c589a3c();
                this.instances.set("Audit_3c589a3c", instance); if (this._initRunning) this._initJournal.push("Audit_3c589a3c");
                return instance;
            }
            return this.instances.get("Audit_3c589a3c");
           }
    if (token === "Logger_066208f4") { 
            if (!this.instances.has("Logger_066208f4")) {
                const instance = this.create_Logger_066208f4();
                this.instances.set("Logger_066208f4", instance); if (this._initRunning) this._initJournal.push("Logger_066208f4");
                return instance;
            }
            return this.instances.get("Logger_066208f4");
           }
    if (token === Import_1.AppCounter) { 
            if (!this.instances.has(Import_1.AppCounter)) {
                const instance = this.create_AppCounter_daaa873c();
                this.instances.set(Import_1.AppCounter, instance); if (this._initRunning) this._initJournal.push(Import_1.AppCounter);
                return instance;
            }
            return this.instances.get(Import_1.AppCounter);
           }
    if (token === Import_1.AppAuditor) { 
            if (!this.instances.has(Import_1.AppAuditor)) {
                const instance = this.create_AppAuditor_59308011();
                this.instances.set(Import_1.AppAuditor, instance); if (this._initRunning) this._initJournal.push(Import_1.AppAuditor);
                return instance;
            }
            return this.instances.get(Import_1.AppAuditor);
           }
    if (token === "Pool_51384877") { 
            if (!this.instances.has("Pool_51384877")) {
                throw new Error('async singleton is not prepared: ' + NeoContainer.formatToken(token));
            }
            return this.instances.get("Pool_51384877");
           }
    return undefined;
  }

  // For debugging/inspection — token IDs are stripped by DCE in production
  public get _graph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return ["Probe_ed58426c","Audit_3c589a3c","Logger_066208f4","AppCounter_daaa873c","AppAuditor_59308011","Pool_51384877"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"Probe_ed58426c","dependencies":[]},{"token":"Audit_3c589a3c","dependencies":[]},{"token":"Logger_066208f4","dependencies":["Probe_ed58426c"]},{"token":"AppCounter_daaa873c","dependencies":["Probe_ed58426c"]},{"token":"AppAuditor_59308011","dependencies":["Logger_066208f4","Audit_3c589a3c"]},{"token":"Pool_51384877","dependencies":[]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerController = { readonly signal: NeoContainerSignal; abort(reason?: unknown): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const app = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("PilotApp");


import * as Import_0 from '../../sources/production-http-src-container/domain.ts';
import type { Transaction as __neo_Type_Transaction } from '../../sources/production-http-src-container/domain.ts';


type __NeoToken<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues<T extends readonly __NeoToken<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken<infer V> ? V : never;
};
type __NeoOverrideEntry = readonly [__NeoToken<unknown>, () => unknown];
type __NeoOverrideInvalid<E> = E extends __NeoOverrideEntry
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard<E extends readonly __NeoOverrideEntry[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

function NeoContainerInstallAsyncDispose<T extends new (...args: never[]) => { destroy: () => Promise<void> }>(ctor: T): T {
  const key = (Symbol as SymbolConstructor & { asyncDispose?: symbol }).asyncDispose;
  if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
    Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value(this: { destroy: () => Promise<void> }): Promise<void> { return this.destroy(); } });
  }
  return ctor;
}

// -- Container --
class NeoContainer {
  static __neoInstalled?: typeof NeoContainer;
  private instances = new Map<unknown, unknown>();
  private overrides = new Map<unknown, () => unknown>();
  private resolveListeners = new Set<(token: unknown, instance: unknown) => void>();
  private _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: NeoContainerController | undefined; signal?: NeoContainerSignal | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
  private _failure: unknown;
  private _neoFailedAt: unknown;
  private _initRunning = false;
  private _initJournal: unknown[] = [];
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = undefined;
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;
  declare private _syncInit: number;

  // -- Factories --
  
  private create_TenantRequest_abaafea3(): unknown {
    return this._readInput(0);
  }
  
  private create_Logger_066208f4(): InstanceType<typeof Import_0.RequestLogger> {
    const __neoArg1 = this._neoCtorArg<ConstructorParameters<typeof Import_0.RequestLogger>[1]>("Probe_ed58426c");
    const __neoBuilt = new Import_0.RequestLogger(this._resolveInternal("TenantRequest_abaafea3"), __neoArg1);
    if ((__neoBuilt as unknown) === __neoArg1) this._neoBorrow(__neoBuilt);
    return __neoBuilt;
  }
  
  private create_RequestService_9d6c6a36(): InstanceType<typeof Import_0.RequestService> {
    const __neoArg1 = this._neoCtorArg<ConstructorParameters<typeof Import_0.RequestService>[1]>("Probe_ed58426c");
    const __neoBuilt = new Import_0.RequestService(this._resolveInternal("TenantRequest_abaafea3"), __neoArg1);
    if ((__neoBuilt as unknown) === __neoArg1) this._neoBorrow(__neoBuilt);
    return __neoBuilt;
  }
  
  private create_Transaction_1d978695(): unknown {
    const userFactory: (context: NeoContainerFactoryContext) => __neo_Type_Transaction | PromiseLike<__neo_Type_Transaction> = (context): Promise<Transaction> => (
        context.resolve(pool).acquire(context.resolve(tenantRequest), context.signal)
      );
    const __neoLease = NeoContainer.__neoLease(NeoContainer.__neoPolicy_create_Transaction_1d978695Get(), "Transaction", this, NeoContainer.__neoRead_create_Transaction_1d978695);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._resolveInternal("Pool_51384877");
    this._resolveInternal("TenantRequest_abaafea3");
    this._syncInit = (this._syncInit ?? 0) + 1;
    try {
      const __neoResult = userFactory(__neoContext);
      if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
        return Promise.resolve(__neoResult).then(
          (value) => { __neoExpire();  return value; },
          (err) => { __neoExpire();  throw err; },
        );
      }
      __neoExpire();
      
      return __neoResult;
    } finally {
      this._syncInit = (this._syncInit ?? 0) - 1;
    }
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static __neoPolicy_create_Transaction_1d978695: ReturnType<typeof NeoContainer.__neoPolicyOf> | undefined;
  private static __neoPolicy_create_Transaction_1d978695Get(): ReturnType<typeof NeoContainer.__neoPolicyOf> {
    const __neoStored = NeoContainer.__neoPolicy_create_Transaction_1d978695;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["Pool_51384877", "simple"], ["TenantRequest_abaafea3", "simple"]];
    const __neoPolicy = NeoContainer.__neoPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer.__neoPolicy_create_Transaction_1d978695 = __neoPolicy;
    return __neoPolicy;
  }
  private static __neoRead_create_Transaction_1d978695(host: NeoContainer, token: unknown, all: boolean): unknown {
    if (all) return host._resolveAllInternal(token);
    return host._resolveInternal(token);
  }
  
  private create_OrderService_c7ba961e(): InstanceType<typeof Import_0.OrderService> {
    const __neoArg2 = this._neoCtorArg<ConstructorParameters<typeof Import_0.OrderService>[2]>(Import_0.AppCounter);
    const __neoArg3 = this._neoCtorArg<ConstructorParameters<typeof Import_0.OrderService>[3]>(Import_0.AppAuditor);
    const __neoBuilt = new Import_0.OrderService(this._resolveInternal("Transaction_1d978695"), this._resolveInternal(Import_0.RequestService), __neoArg2, __neoArg3, this._resolveInternal("Logger_066208f4"));
    if ((__neoBuilt as unknown) === __neoArg2 || (__neoBuilt as unknown) === __neoArg3) this._neoBorrow(__neoBuilt);
    return __neoBuilt;
  }
  
  private create_RequestHook_ab114bd0_0(): InstanceType<typeof Import_0.TenantHook> {
    return new Import_0.TenantHook(this._resolveInternal("TenantRequest_abaafea3"));
  }
  
  private create_RequestHook_ab114bd0_1(): InstanceType<typeof Import_0.TraceHook> {
    return new Import_0.TraceHook(this._resolveInternal("TenantRequest_abaafea3"));
  }

  private static __neoPolicyOf(entries: ReadonlyArray<readonly [unknown, 'simple' | 'all']>): { readonly mode: (token: unknown) => 'simple' | 'all' | undefined } {
    const allowed = new Map<unknown, 'simple' | 'all'>();
    for (const [token, mode] of entries) allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token: unknown) => allowed.get(token) });
  }

  private static __neoLease(
    policy: ReturnType<typeof NeoContainer.__neoPolicyOf>,
    label: string,
    host: NeoContainer,
    read: (host: NeoContainer, token: unknown, all: boolean) => unknown,
  ): { readonly context: NeoContainerFactoryContext; readonly expire: () => void } {
    let expired = false;
    const fail = (code: string, detail: string): never => {
      const error = new Error(code + ': factory ' + label + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };
    const resolve = <T,>(token: __NeoToken<T>): T => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const mode = policy.mode(token);
      if (mode !== 'simple' && mode !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, false) as T;
    };
    const resolveAll = <T,>(token: __NeoToken<T>): T[] => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      if (policy.mode(token) !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, true) as T[];
    };
    function resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
    function resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const __neoTokens = [...tokens];
      const __neoValues: unknown[] = [];
      for (const __neoToken of __neoTokens) __neoValues.push(resolve(__neoToken));
      return __neoValues;
    }
    const readSignal = (): NeoContainerSignal => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      return host._neoSignal();
    };
    return {
      context: new NeoContainer.__neoContext(readSignal, resolve, resolveAll, resolveMany),
      expire: () => { expired = true; },
    };
  }

  private static readonly __neoContext = class {
    constructor(
      private readonly __neoRead: () => NeoContainerSignal,
      readonly resolve: NeoContainerFactoryContext['resolve'],
      readonly resolveAll: NeoContainerFactoryContext['resolveAll'],
      readonly resolveMany: NeoContainerFactoryContext['resolveMany'],
    ) {}

    get signal(): NeoContainerSignal {
      return this.__neoRead();
    }
  };

  constructor(
    private legacy?: NeoLegacyParent[],
    private name: string = 'NeoContainer',
    private _inputs?: ReadonlyMap<number, unknown>
  ) {
    this._scope = _inputs !== undefined;
  }

  private _touchClosed(mark: boolean): boolean {
    if (mark) this._closed = true;
    return this._closed;
  }

  private _assertParents(): void {
    if (!this.legacy) return;
    for (const legacyContainer of this.legacy) {
      if (legacyContainer && (legacyContainer as { _closed?: boolean; name?: string })._closed) {
        throw this._neoFail('NEO_SCOPE_PARENT_DESTROYED', 'parent is destroyed: ' + (legacyContainer as { _closed?: boolean; name?: string }).name);
      }
    }
  }
  

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private static __neoController(): NeoContainerController {
    const n = (globalThis as { AbortController?: new () => NeoContainerController }).AbortController;
    if (n !== undefined) return new n();
    const l = new Set<() => void>();
    let a = false;
    let r: unknown;
    return {
      signal: {
        get aborted() { return a; },
        get reason() { return r; },
        addEventListener(_t, f) { l.add(f); },
        removeEventListener(_t, f) { l.delete(f); },
      },
      abort(x) {
        if (a) return;
        a = true;
        r = x;
        const c = [...l];
        l.clear();
        for (const f of c) {
          try { f(); } catch (e) { void Promise.reject(e); }
        }
      },
    };
  }

  private static __neoIdle(): NeoContainerSignal {
    return NeoContainer.__neoIdleSignal ??= NeoContainer.__neoController().signal;
  }

  private _neoSignal(): NeoContainerSignal {
    if (!this._initRunning) return NeoContainer.__neoIdle();
    const __neoSlot = this._ic ??= {};
    let __neoController = __neoSlot.controller;
    if (__neoController === undefined) {
      __neoController = NeoContainer.__neoController();
      __neoSlot.controller = __neoController;
      if (__neoSlot.aborted !== undefined) __neoController.abort(__neoSlot.aborted.reason);
    }
    return __neoController.signal;
  }

  private _neoAbort(reason: unknown): void {
    const __neoSlot = this._ic ??= {};
    __neoSlot.aborted ??= { reason };
    __neoSlot.controller?.abort(reason);
  }

  private _neoCheck(): boolean {
    const __neoCancel = this._ic?.cancel;
    if (__neoCancel !== undefined) throw __neoCancel.reason;
    return this._state === 'destroying';
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["RequestService_9d6c6a36", Import_0.RequestService, "OrderService_c7ba961e", Import_0.OrderService, "AppCounter_daaa873c", Import_0.AppCounter, "AppAuditor_59308011", Import_0.AppAuditor];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  private readonly _scope: boolean;

  private static readonly _inputPlan = NeoContainer._createInputPlan([{ token: "TenantRequest_abaafea3", slot: 0 }]);

  private static _createInputPlan(schema: readonly { readonly token: string; readonly slot: number }[]) {
    const slots = new Map<string, number>(schema.map((rule) => [rule.token, rule.slot]));
    return {
      names: schema.map((rule) => NeoContainer.formatToken(rule.token)).join(', '),
      bind(options: unknown, fail: (code: string, detail: string) => Error): ReadonlyMap<number, unknown> {
        let list: unknown = [];
        if (options !== undefined) {
          if (typeof options !== 'object' || options === null) throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
          list = Reflect.get(options, 'values') ?? [];
        }
        if (!Array.isArray(list)) throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
        const entries: (readonly [unknown, unknown])[] = [];
        for (const entry of [...list]) {
          if (typeof entry !== 'object' || entry === null) throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
          entries.push([Reflect.get(entry, 'token'), Reflect.get(entry, 'useValue')]);
        }
        const values = new Map<number, unknown>();
        for (const [token, value] of entries) {
          const slot = typeof token === 'string' ? slots.get(token) : undefined;
          if (slot === undefined) throw fail('NEO_SCOPE_INPUT_UNKNOWN', "scope input '" + NeoContainer.formatToken(token) + "' is not declared");
          if (values.has(slot)) throw fail('NEO_SCOPE_INPUT_DUPLICATE', "scope input '" + NeoContainer.formatToken(token) + "' is given twice");
          values.set(slot, value);
        }
        const missing = schema.filter((rule) => !values.has(rule.slot)).map((rule) => NeoContainer.formatToken(rule.token));
        if (missing.length > 0) throw fail('NEO_SCOPE_INPUT_MISSING', 'scope inputs missing: ' + missing.join(', '));
        return values;
      },
    };
  }

  private _unbound(operation: string): Error {
    return this._neoFail('NEO_SCOPE_INPUTS_UNBOUND', operation + ' needs scope inputs: ' + NeoContainer._inputPlan.names + '; call createScope({ values })');
  }

  private _assertBound(operation: string): void {
    if (!this._scope) throw this._unbound(operation);
  }

  private _readInput(slot: number): unknown {
    return this._inputs?.get(slot);
  }

  public initialize(options?: { readonly signal?: NeoContainerSignal }): Promise<void> {
    if (!this._scope) return Promise.reject(this._unbound('initialize()'));
    if ((this._state === 'initializing' || this._state === 'cancelling') && this._syncInit > 0) return Promise.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));
    const __neoUser = options?.signal;
    if (this._state === 'initializing' || this._state === 'cancelling') {
      if (__neoUser !== undefined && __neoUser !== this._ic?.signal) return Promise.reject(this._neoFail('NEO_INIT_OPTIONS_CONFLICT', 'initialize() is running with another signal'));
      return this._initObserved ?? this._neoEarlyJoin();
    }
    if (this._state === 'ready') return Promise.resolve();
    if (this._state === 'failed') return Promise.reject(this._failure);
    if (this._state === 'destroying' || this._state === 'destroyed') {
      return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    }
    if (__neoUser !== undefined && (__neoUser === null || typeof __neoUser.addEventListener !== 'function' || typeof __neoUser.removeEventListener !== 'function')) return Promise.reject(new TypeError('initialize() needs an AbortSignal in options.signal'));
    return this._startInitialize(__neoUser);
  }

  private _startInitialize(__neoUser: NeoContainerSignal | undefined): Promise<void> {
    this._state = 'initializing';
    if (__neoUser !== undefined) {
      const __neoSlot = this._ic ??= {};
      __neoSlot.signal = __neoUser;
      __neoSlot.cancel = undefined;
      __neoSlot.aborted = undefined;
      __neoSlot.early = undefined;
    } else if (this._ic !== undefined) {
      this._ic.signal = undefined;
      this._ic.cancel = undefined;
      this._ic.aborted = undefined;
      this._ic.early = undefined;
    }
    if (__neoUser === undefined) {
      this._initObserved = undefined; const __neoRun = this._runInitialize();
      this._initWork = __neoRun;
      const __neoEarly = this._ic?.early;
      if (__neoEarly === undefined) {
        this._initObserved = __neoRun;
        return __neoRun;
      }
      if (this._ic !== undefined) this._ic.early = undefined;
      void __neoRun.then(__neoEarly.resolve, __neoEarly.reject);
      this._initObserved = __neoEarly.promise;
      return __neoEarly.promise;
    }
    let __neoResolve: () => void = () => {};
    let __neoReject: (reason: unknown) => void = () => {};
    const __neoObserved = new Promise<void>((resolve, reject) => {
      __neoResolve = resolve;
      __neoReject = reject;
    });
    this._initObserved = __neoObserved;
    const __neoRelay = (): void => {
      if (!this._initRunning && this._state !== 'initializing') return;
      const __neoReason: unknown = __neoUser?.reason;
      const __neoSlot = this._ic ??= {};
      __neoSlot.cancel = { reason: __neoReason };
      if (this._state === 'initializing') this._state = 'cancelling';
      __neoReject(__neoReason);
      this._neoAbort(__neoReason);
    };
    if (__neoUser.aborted) __neoRelay();
    else __neoUser.addEventListener('abort', __neoRelay, { once: true });
    const __neoWork = this._runInitialize();
    this._initWork = __neoWork;
    const __neoSettle = (): void => {
      __neoUser?.removeEventListener('abort', __neoRelay);
      const __neoSlot = this._ic;
      if (__neoSlot !== undefined && __neoSlot.signal === __neoUser) __neoSlot.signal = undefined;
    };
    void __neoWork.then(
      () => { __neoSettle(); __neoResolve(); },
      (__neoError: unknown) => { __neoSettle(); __neoReject(__neoError); },
    );
    return __neoObserved;
  }

  private _neoEarlyJoin(): Promise<void> {
    const __neoSlot = this._ic ??= {};
    let __neoEarly = __neoSlot.early;
    if (__neoEarly === undefined) {
      let __neoResolve: () => void = () => {};
      let __neoReject: (reason: unknown) => void = () => {};
      const __neoPromise = new Promise<void>((resolve, reject) => {
        __neoResolve = resolve;
        __neoReject = reject;
      });
      __neoEarly = { promise: __neoPromise, resolve: __neoResolve, reject: __neoReject };
      __neoSlot.early = __neoEarly;
    }
    return __neoEarly.promise;
  }

  private async _runInitialize(): Promise<void> {
    this._initRunning = true;
    this._neoFailedAt = undefined;
    try {
      this._neoCheck();
      if (this.legacy) { for (const c of this.legacy) { if (typeof c?.initialize === 'function') { await c.initialize(); } } }
      if (this._neoCheck()) return;
      if (!this.overrides.has("Transaction_1d978695")) { try { const __neoValue = await this.create_Transaction_1d978695(); this.instances.set("Transaction_1d978695", __neoValue); if (this._initRunning) this._initJournal.push("Transaction_1d978695"); } catch (__neoThrown) { this._neoFailedAt ??= "Transaction_1d978695"; throw __neoThrown; } }
      if (this._neoCheck()) return;
      if (this._state === 'initializing') this._state = 'ready';
    } catch (__neoInitError) {
      this._failure = __neoInitError;
      if (this._state === 'destroying') throw __neoInitError;
      const __neoCleanup: unknown[] = [];
      const __neoSeen = new Set();
      for (const __neoKey of [...this._initJournal].reverse()) {
        const __neoInst = this.instances.get(__neoKey) as { dispose?: () => unknown } | null | undefined;
        this.instances.delete(__neoKey);
        if (__neoInst == null || this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) continue;
        __neoSeen.add(__neoInst);
        try {
          const __neoRun = this._neoDisposer(__neoInst);
          if (__neoRun) {
            const __neoResult = __neoRun();
            if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') await __neoResult;
          }
        } catch (__neoDisposeError) {
          __neoCleanup.push(__neoDisposeError);
        }
      }
      if (__neoCleanup.length === 0) {
        if ((this._state as string) !== 'destroying') this._state = 'failed';
        throw __neoInitError;
      }
      const __neoWrapped = new Error(__neoInitError instanceof Error ? __neoInitError.message : String(__neoInitError)) as Error & { cause?: unknown; cleanupErrors?: unknown[] };
      __neoWrapped.cause = __neoInitError;
      __neoWrapped.cleanupErrors = __neoCleanup;
      this._failure = __neoWrapped;
      if ((this._state as string) !== 'destroying') this._state = 'failed';
      throw __neoWrapped;
    } finally {
      this._initRunning = false;
      if (this._ic !== undefined) this._ic.controller = undefined;
    }
  }

  private _guardPublic(op: string = 'resolve()'): void {
    if (this._state !== 'ready') this._neoRefuse(op);
  }

  private _neoRefuse(op: string): void {
    if (this._state === 'created' || this._state === 'initializing' || this._state === 'cancelling') {
      throw this._neoFail('NEO_NOT_INITIALIZED', 'call await container.initialize() before ' + op);
    }
    if (this._state === 'failed') {
      throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + NeoContainer.formatToken(this._neoFailedAt)), this._failure);
    }
    if (this._state === 'destroying' || this._state === 'destroyed') {
      throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    }
  }

  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }

  public createScope(options: { readonly values: readonly { readonly token: unknown; readonly useValue: unknown }[] }): NeoContainer {
    if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + NeoContainer.formatToken(this._neoFailedAt)));
  }
  if (this._state === 'initializing' || this._state === 'cancelling') {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
    this._assertParents();
    const __neoValues = NeoContainer._inputPlan.bind(options, (code, detail) => this._neoFail(code, detail));
    return new NeoContainer(this.legacy, this.name, __neoValues);
  }

  public override<T>(token: __NeoToken<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard<E>): Promise<void>;
  public overrideMany(_entries: unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public clearOverrides(): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  /**
   * Subscribes to container events — currently only 'resolve', fired with the
   * token and the resolved instance every time resolve() succeeds (whether
   * served from cache, freshly created, an override, or a parent/legacy
   * container). Returns an unsubscribe function. A listener that throws is
   * caught and ignored — a bug in an observability hook must never break the
   * actual resolution it's observing.
   */
  public on<K>(event: 'resolve', listener: (token: K, instance: unknown) => void): () => void;
  public on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void {
    this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
    for (const listener of this.resolveListeners) {
      try {
        listener(token, instance);
      } catch {
        // A listener's own bug must never break the resolution it's observing.
      }
    }
  }

  private _neoCtorArg<T>(token: unknown): T;
  private _neoCtorArg(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    if (token === "RequestHook_ab114bd0") { throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll'); }
    if (this.overrides.has(token)) {
      if (!this.instances.has(token)) {
        const __neoStandIn = this.overrides.get(token)!();
        this.instances.set(token, __neoStandIn);
        this._neoBorrow(__neoStandIn);
      }
      const overridden = this.instances.get(token);
      this.notifyResolve(token, overridden);
      return overridden;
    }
    if (this.legacy) {
        for (const legacyContainer of this.legacy) {
            try {
                if (legacyContainer.resolve) {
                    const legacyResult = legacyContainer.resolve(token);
                    this.notifyResolve(token, legacyResult);
                    return legacyResult;
                }
            } catch (e) {
                if (!(e instanceof Error && e.name === 'NeoServiceNotFoundError')) throw e;
            }
        }
    }

    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  public resolve<T>(token: __NeoToken<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._assertBound('resolve()');
    this._guardPublic();
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    if (token === "RequestHook_ab114bd0") { throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll'); }
    // 0. An overridden token always wins, even over a cached real instance.
    if (this.overrides.has(token)) {
      if (!this.instances.has(token)) {
        const __neoMock = this.overrides.get(token)!();
        this.instances.set(token, __neoMock);
        this._neoBorrow(__neoMock);
      }
      const overridden = this.instances.get(token);
      this.notifyResolve(token, overridden);
      return overridden;
    }

    // 1. Try to resolve locally (or create if singleton)
    const result = this.resolveLocal(token);
    // A stored undefined is a value. A missing token still falls through.
    if (result !== undefined || this.instances.has(token)) {
      this.notifyResolve(token, result);
      return result;
    }
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);

    // 2. Delegate to parent/legacy containers (useContainer's target, whether a
    // NeoSyringe container or a declareContainerTokens() legacy adapter, always
    // ends up here)
    if (this.legacy) {
        for (const legacyContainer of this.legacy) {
            try {
                if (legacyContainer.resolve) {
                    const legacyResult = legacyContainer.resolve(token);
                    this._neoBorrow(legacyResult);
                    this.notifyResolve(token, legacyResult);
                    return legacyResult;
                }
            } catch (e) {
                if (!(e instanceof Error && e.name === 'NeoServiceNotFoundError')) throw e;
            }
        }
    }

    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  /**
   * Formats a token for error messages: a class token becomes its declared
   * name (not its entire stringified source), and a string token has its
   * trailing content-hash suffix stripped (not the raw hashed id).
   */
  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
  }

  public destroy(): Promise<void> {
    const __neoWork = this._destroyScope();
    const __neoRelease = (): void => {
      if (!this._touchClosed(false)) return;
      for (const __neoValue of this._inputs?.values() ?? []) this._borrowed?.delete(__neoValue);
      this._inputs = undefined;
    };
    void __neoWork.then(__neoRelease, __neoRelease);
    return __neoWork;
  }

  private _destroyScope(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    if (this._state === 'destroyed') return Promise.resolve();
    if (this._state === 'created') {
      this._state = 'destroyed';
      return Promise.resolve();
    }
    this._state = 'destroying';
    const __neoRun = (async () => {
      if (this._initWork) {
        try { await this._initWork; } catch { /* initialization failure stays on _failure */ }
      }
      try {
        await this._close();
      } finally {
        if (this._state === 'destroying') this._state = 'destroyed';
      }
    })();
    this._destroyWork = __neoRun;
    const __neoClear = () => { if (this._destroyWork === __neoRun) this._destroyWork = undefined; };
    void __neoRun.then(__neoClear, __neoClear);
    // The terminal state and the work are installed: a listener that calls destroy() or resolve() sees both.
    if (this._initRunning) this._neoAbort(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    return __neoRun;
  }

  private async _close(): Promise<void> {
    const __neoSeen = new Set();
    const __neoErrors: unknown[] = [];
    const __neoLost: unknown[] = [];
    let __neoK: unknown;
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "Transaction_1d978695", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
  }

  private _neoMiss(__neoErrors: unknown[], __neoLost: unknown[], __neoError: unknown, __neoKey: unknown): void { __neoErrors.push(__neoError); __neoLost.push(__neoKey); }
  private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>): unknown {
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst === undefined && !this.instances.has(__neoKey)) return __neoSeen;
    if (__neoInst != null) {
      const __neoN = __neoSeen.size;
      if (this._borrowed?.has(__neoInst) || __neoSeen.add(__neoInst).size === __neoN) return __neoSeen;
    }
    return __neoInst;
  }

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._assertBound('resolveAll()');
    this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    if (token === "RequestHook_ab114bd0") { const __neoAll = [(() => { const k = "sources/production-http-src-container/container.ts:2494#0"; if (!this.instances.has(k)) { const inst = this.create_RequestHook_ab114bd0_0(); this.instances.set(k, inst); if (this._initRunning) this._initJournal.push(k); } return this.instances.get(k); })(), (() => { const k = "sources/production-http-src-container/container.ts:2550#1"; if (!this.instances.has(k)) { const inst = this.create_RequestHook_ab114bd0_1(); this.instances.set(k, inst); if (this._initRunning) this._initJournal.push(k); } return this.instances.get(k); })()]; for (const __neoNoted of __neoAll) this.notifyResolve(token, __neoNoted); return __neoAll.slice(); }
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveAllInternal(__neoPrimary);
    if (this.legacy) {
      for (const __neoLegacy of this.legacy) {
        if (typeof __neoLegacy?.resolveAll === 'function') {
          const __neoListed = __neoLegacy.resolveAll(token);
          if (Array.isArray(__neoListed)) { for (const __neoItem of __neoListed) this._neoBorrow(__neoItem); for (const __neoItem of __neoListed) this.notifyResolve(token, __neoItem); return __neoListed.slice(); }
        }
      }
    }
    return [];
  }

  public resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
  public resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
    this._assertBound('resolveMany()');
    this._guardPublic('resolveMany()');
    this._assertParents();
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private resolveLocal(token: unknown): unknown {
    if (token === "TenantRequest_abaafea3") { 
            if (!this.instances.has("TenantRequest_abaafea3")) {
                const instance = this.create_TenantRequest_abaafea3();
                this.instances.set("TenantRequest_abaafea3", instance); this._neoBorrow(instance); if (this._initRunning) this._initJournal.push("TenantRequest_abaafea3");
                return instance;
            }
            return this.instances.get("TenantRequest_abaafea3");
           }
    if (token === "Logger_066208f4") { 
            if (!this.instances.has("Logger_066208f4")) {
                const instance = this.create_Logger_066208f4();
                this.instances.set("Logger_066208f4", instance); if (this._initRunning) this._initJournal.push("Logger_066208f4");
                return instance;
            }
            return this.instances.get("Logger_066208f4");
           }
    if (token === Import_0.RequestService) { 
            if (!this.instances.has(Import_0.RequestService)) {
                const instance = this.create_RequestService_9d6c6a36();
                this.instances.set(Import_0.RequestService, instance); if (this._initRunning) this._initJournal.push(Import_0.RequestService);
                return instance;
            }
            return this.instances.get(Import_0.RequestService);
           }
    if (token === "Transaction_1d978695") { 
            if (!this.instances.has("Transaction_1d978695")) {
                throw new Error('async singleton is not prepared: ' + NeoContainer.formatToken(token));
            }
            return this.instances.get("Transaction_1d978695");
           }
    if (token === Import_0.OrderService) { 
            if (!this.instances.has(Import_0.OrderService)) {
                const instance = this.create_OrderService_c7ba961e();
                this.instances.set(Import_0.OrderService, instance); if (this._initRunning) this._initJournal.push(Import_0.OrderService);
                return instance;
            }
            return this.instances.get(Import_0.OrderService);
           }
    return undefined;
  }

  // For debugging/inspection — token IDs are stripped by DCE in production
  public get _graph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return ["TenantRequest_abaafea3","Logger_066208f4","RequestService_9d6c6a36","Transaction_1d978695","OrderService_c7ba961e"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"TenantRequest_abaafea3","dependencies":[]},{"token":"Logger_066208f4","dependencies":["TenantRequest_abaafea3","Probe_ed58426c"]},{"token":"RequestService_9d6c6a36","dependencies":["TenantRequest_abaafea3","Probe_ed58426c"]},{"token":"Transaction_1d978695","dependencies":["Pool_51384877","TenantRequest_abaafea3"]},{"token":"OrderService_c7ba961e","dependencies":["Transaction_1d978695","RequestService_9d6c6a36","AppCounter_daaa873c","AppAuditor_59308011","Logger_066208f4"]},{"token":"RequestHook_ab114bd0","dependencies":["TenantRequest_abaafea3"],"multi":true},{"token":"RequestHook_ab114bd0","dependencies":["TenantRequest_abaafea3"],"multi":true}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerController = { readonly signal: NeoContainerSignal; abort(reason?: unknown): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const requests = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))([app], "PilotRequest");
