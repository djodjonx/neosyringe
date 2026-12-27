import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { app } from '../app.container';
import { OrderRepository } from './orders';
import { PriceList } from './prices';
import { ProductRepository } from './products';
import { CatalogSearch } from './search';
import { StockService } from './stock';

// -- Shared helpers --
type __NeoSharedSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type __NeoSharedController = { readonly signal: __NeoSharedSignal; abort(reason?: unknown): void };
function __neoSharedController(): __NeoSharedController {
    const n = (globalThis as { AbortController?: new () => __NeoSharedController }).AbortController;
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
function __neoSharedFormatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
  }
function __neoSharedInstallAsyncDispose<T extends new (...args: never[]) => { destroy: () => Promise<void> }>(ctor: T): T {
  const key = (Symbol as SymbolConstructor & { asyncDispose?: symbol }).asyncDispose;
  if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
    Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value(this: { destroy: () => Promise<void> }): Promise<void> { return this.destroy(); } });
  }
  return ctor;
}

/** What the shop sells and what it sold. */

import * as __neo_Import_0 from '../shared/clock';
import * as __neo_Import_1 from '../shared/database';
import * as __neo_Import_2 from '../shared/mailer';


type __NeoToken_f90420df3e07775e9f87cde3<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_f90420df3e07775e9f87cde3<T extends readonly __NeoToken_f90420df3e07775e9f87cde3<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_f90420df3e07775e9f87cde3<infer V> ? V : never;
};
type __NeoOverrideEntry_f90420df3e07775e9f87cde3 = readonly [__NeoToken_f90420df3e07775e9f87cde3<unknown>, () => unknown];
type __NeoOverrideInvalid_f90420df3e07775e9f87cde3<E> = E extends __NeoOverrideEntry_f90420df3e07775e9f87cde3
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_f90420df3e07775e9f87cde3<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_f90420df3e07775e9f87cde3<E extends readonly __NeoOverrideEntry_f90420df3e07775e9f87cde3[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_f90420df3e07775e9f87cde3<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_f90420df3e07775e9f87cde3 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_f90420df3e07775e9f87cde3 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_f90420df3e07775e9f87cde3 {
  static __neoInstalled?: typeof NeoContainer_f90420df3e07775e9f87cde3;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_f90420df3e07775e9f87cde3.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_f90420df3e07775e9f87cde3.__neoNoListeners;
  private _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: NeoContainer_f90420df3e07775e9f87cde3Controller | undefined; signal?: NeoContainer_f90420df3e07775e9f87cde3Signal | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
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
  

  // -- Accessors --
  
  private $a(): InstanceType<typeof ProductRepository> {
    let __neoValue: InstanceType<typeof ProductRepository> = this.instances.get(ProductRepository) as InstanceType<typeof ProductRepository>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof ProductRepository>[0]>(__neo_Import_1.Database); const __neoBuilt = new ProductRepository(__neoArg0); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(ProductRepository, __neoValue); if (this._initRunning) this._initJournal.push(ProductRepository);
    }
    this.notifyResolve(ProductRepository, __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof PriceList> {
    let __neoValue: InstanceType<typeof PriceList> = this.instances.get(PriceList) as InstanceType<typeof PriceList>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg1 = this._neoCtorArg<ConstructorParameters<typeof PriceList>[1]>("Config_59a01271"); const __neoBuilt = new PriceList(this.$a(), __neoArg1); if ((__neoBuilt as unknown) === __neoArg1) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(PriceList, __neoValue); if (this._initRunning) this._initJournal.push(PriceList);
    }
    this.notifyResolve(PriceList, __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof StockService> {
    let __neoValue: InstanceType<typeof StockService> = this.instances.get(StockService) as InstanceType<typeof StockService>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof StockService>[0]>(__neo_Import_1.Database); const __neoBuilt = new StockService(__neoArg0, this.$a()); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(StockService, __neoValue); if (this._initRunning) this._initJournal.push(StockService);
    }
    this.notifyResolve(StockService, __neoValue);
    return __neoValue;
  }
  
  private $d(): InstanceType<typeof OrderRepository> {
    let __neoValue: InstanceType<typeof OrderRepository> = this.instances.get(OrderRepository) as InstanceType<typeof OrderRepository>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof OrderRepository>[0]>(__neo_Import_1.Database); const __neoArg1 = this._neoCtorArg<ConstructorParameters<typeof OrderRepository>[1]>(__neo_Import_0.Clock); const __neoBuilt = new OrderRepository(__neoArg0, __neoArg1); if ((__neoBuilt as unknown) === __neoArg0 || (__neoBuilt as unknown) === __neoArg1) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(OrderRepository, __neoValue); if (this._initRunning) this._initJournal.push(OrderRepository);
    }
    this.notifyResolve(OrderRepository, __neoValue);
    return __neoValue;
  }
  
  private $e(): InstanceType<typeof CatalogSearch> {
    let __neoValue: InstanceType<typeof CatalogSearch> = this.instances.get(CatalogSearch) as InstanceType<typeof CatalogSearch>;
    if (__neoValue === undefined) {
      __neoValue = new CatalogSearch(this.$a(), this.$b(), this.$c());
      this.instances.set(CatalogSearch, __neoValue); if (this._initRunning) this._initJournal.push(CatalogSearch);
    }
    this.notifyResolve(CatalogSearch, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_f90420df3e07775e9f87cde3[],
    private name: string = 'NeoContainer'
  ) {}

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

  private static __neoIdleSignal?: NeoContainer_f90420df3e07775e9f87cde3Signal;

  private static __neoIdle(): NeoContainer_f90420df3e07775e9f87cde3Signal {
    return NeoContainer_f90420df3e07775e9f87cde3.__neoIdleSignal ??= __neoSharedController().signal;
  }

  private _neoSignal(): NeoContainer_f90420df3e07775e9f87cde3Signal {
    if (!this._initRunning) return NeoContainer_f90420df3e07775e9f87cde3.__neoIdle();
    const __neoSlot = this._ic ??= {};
    let __neoController = __neoSlot.controller;
    if (__neoController === undefined) {
      __neoController = __neoSharedController();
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
    let __neoKeys = NeoContainer_f90420df3e07775e9f87cde3.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ProductRepository_7658d98a", ProductRepository, "PriceList_64b6e5fa", PriceList, "StockService_5e455e64", StockService, "OrderRepository_f2857eaf", OrderRepository, "CatalogSearch_8834f655", CatalogSearch, "Clock_5768b4b0", __neo_Import_0.Clock, "Database_0712bfbf", __neo_Import_1.Database, "Mailer_b7a05bec", __neo_Import_2.Mailer];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_f90420df3e07775e9f87cde3.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: NeoContainer_f90420df3e07775e9f87cde3Signal }): Promise<void> {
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

  private _startInitialize(__neoUser: NeoContainer_f90420df3e07775e9f87cde3Signal | undefined): Promise<void> {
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
      throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)), this._failure);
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

  public createScope(): NeoContainer_f90420df3e07775e9f87cde3 {
    if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)));
  }
  if (this._state === 'initializing' || this._state === 'cancelling') {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
    return new NeoContainer_f90420df3e07775e9f87cde3(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_f90420df3e07775e9f87cde3<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_f90420df3e07775e9f87cde3<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_f90420df3e07775e9f87cde3<E>): Promise<void>;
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
   * caught and ignored.
   */
  public on<K>(event: 'resolve', listener: (token: K, instance: unknown) => void): () => void;
  public on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void {
    if (this.resolveListeners === NeoContainer_f90420df3e07775e9f87cde3.__neoNoListeners) this.resolveListeners = new Set();
    this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
    if (this.resolveListeners.size === 0) return;
    for (const listener of this.resolveListeners) {
      try {
        listener(token, instance);
      } catch {
        // A listener's own bug must never break the resolution it's observing.
      }
    }
  }

  public resolve<T>(token: __NeoToken_f90420df3e07775e9f87cde3<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._guardPublic();
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === ProductRepository) return this.$a();
    if (token === PriceList) return this.$b();
    if (token === StockService) return this.$c();
    if (token === OrderRepository) return this.$d();
    if (token === CatalogSearch) return this.$e();
    const __neoPrimary = NeoContainer_f90420df3e07775e9f87cde3.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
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

    throw new NeoServiceNotFoundError_f90420df3e07775e9f87cde3(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
        this._close();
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

  private _close(): void {
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
  }

  public resolveAll<T>(token: __NeoToken_f90420df3e07775e9f87cde3<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  private _neoCtorArg<T>(token: unknown): T;
  private _neoCtorArg(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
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

    throw new NeoServiceNotFoundError_f90420df3e07775e9f87cde3(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken_f90420df3e07775e9f87cde3<unknown>[]>(tokens: T): __NeoValues_f90420df3e07775e9f87cde3<T>;
  public resolveMany(tokens: readonly __NeoToken_f90420df3e07775e9f87cde3<unknown>[]): unknown[] {
    this._guardPublic('resolveMany()');
    this._assertParents();
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    const __neoPrimary = NeoContainer_f90420df3e07775e9f87cde3.__neoKey(token);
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

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_f90420df3e07775e9f87cde3AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_f90420df3e07775e9f87cde3 extends NeoContainer_f90420df3e07775e9f87cde3AsyncDisposal {}
type NeoContainer_f90420df3e07775e9f87cde3Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_f90420df3e07775e9f87cde3Controller = { readonly signal: NeoContainer_f90420df3e07775e9f87cde3Signal; abort(reason?: unknown): void };

export const store = /* @__PURE__ */ new (NeoContainer_f90420df3e07775e9f87cde3.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_f90420df3e07775e9f87cde3))([app], "Store");
