import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import {
  AppAuditor,
  AppCounter,
  AppLogger,
  OrderService,
  RequestLogger,
  RequestService,
  TenantHook,
  TraceHook,
  type Logger,
  type Pool,
  type Probe,
  type RequestHook,
  type RequestServices,
  type TenantRequest,
  type Transaction,
} from './domain';
import { createPorts, MockPool } from './ports';
import type { ObservationTarget } from './observation';
import type { ManagedScope } from './scope';
import { auditToken, MemoryAudit } from './shared/kit';

// #region app
// The I/O of this process: one probe, one set of holds. A bundle holds one pilot, so this module-level value is the pilot's.
// -- Shared helpers --
type __NeoSharedSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type __NeoSharedController = { readonly signal: __NeoSharedSignal; abort(reason?: unknown): void };
type __NeoSharedToken<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoSharedValues<T extends readonly __NeoSharedToken<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoSharedToken<infer V> ? V : never;
};
type __NeoSharedContext = { readonly signal: __NeoSharedSignal; resolve<T>(token: __NeoSharedToken<T>): T; resolveAll<T>(token: __NeoSharedToken<T>): T[]; resolveMany<const T extends readonly __NeoSharedToken<unknown>[]>(tokens: T): __NeoSharedValues<T>; };
type __NeoSharedPolicy = { readonly mode: (token: unknown) => 'simple' | 'all' | undefined };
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
function __neoSharedPolicyOf(entries: ReadonlyArray<readonly [unknown, 'simple' | 'all']>): __NeoSharedPolicy {
    const allowed = new Map<unknown, 'simple' | 'all'>();
    for (const [token, mode] of entries) allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token: unknown) => allowed.get(token) });
  }
class __neoSharedContext {
    constructor(
      private readonly __neoRead: () => __NeoSharedSignal,
      readonly resolve: __NeoSharedContext['resolve'],
      readonly resolveAll: __NeoSharedContext['resolveAll'],
      readonly resolveMany: __NeoSharedContext['resolveMany'],
    ) {}

    get signal(): __NeoSharedSignal {
      return this.__neoRead();
    }
  }
function __neoSharedLease<H>(
    policy: __NeoSharedPolicy,
    label: string,
    host: H,
    read: (host: H, token: unknown, all: boolean) => unknown,
    hostSignal: (this: H) => __NeoSharedSignal,
  ): { readonly context: __NeoSharedContext; readonly expire: () => void } {
    let expired = false;
    const fail = (code: string, detail: string): never => {
      const error = new Error(code + ': factory ' + label + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };
    const resolve = <T,>(token: __NeoSharedToken<T>): T => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const mode = policy.mode(token);
      if (mode !== 'simple' && mode !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + __neoSharedFormatToken(token));
      return read(host, token, false) as T;
    };
    const resolveAll = <T,>(token: __NeoSharedToken<T>): T[] => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      if (policy.mode(token) !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + __neoSharedFormatToken(token));
      return read(host, token, true) as T[];
    };
    function resolveMany<const T extends readonly __NeoSharedToken<unknown>[]>(tokens: T): __NeoSharedValues<T>;
    function resolveMany(tokens: readonly __NeoSharedToken<unknown>[]): unknown[] {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const __neoTokens = [...tokens];
      const __neoValues: unknown[] = [];
      for (const __neoToken of __neoTokens) __neoValues.push(resolve(__neoToken));
      return __neoValues;
    }
    const readSignal = (): __NeoSharedSignal => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      return hostSignal.call(host);
    };
    return {
      context: new __neoSharedContext(readSignal, resolve, resolveAll, resolveMany),
      expire: () => { expired = true; },
    };
  }

export const pilotPorts = createPorts();

const tenantRequest = "TenantRequest_abaafea3";
const logger = "Logger_066208f4";
const probe = "Probe_ed58426c";
const pool = "Pool_51384877";
const transaction = "Transaction_1d978695";
const hook = "RequestHook_ab114bd0";

// The application: built once, shared by every request. Its pool is an async factory, so `initialize()` waits for it.

import type { Probe as __neo_Type_Probe } from './domain';
import type { Pool as __neo_Type_Pool } from './domain';
const __neoCapture_Container_5772bfd8_0: __neo_Type_Probe = pilotPorts.probe;

type __NeoToken_da10a1e7c649912d19847a19<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_da10a1e7c649912d19847a19<T extends readonly __NeoToken_da10a1e7c649912d19847a19<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_da10a1e7c649912d19847a19<infer V> ? V : never;
};
type __NeoOverrideEntry_da10a1e7c649912d19847a19 = readonly [__NeoToken_da10a1e7c649912d19847a19<unknown>, () => unknown];
type __NeoOverrideInvalid_da10a1e7c649912d19847a19<E> = E extends __NeoOverrideEntry_da10a1e7c649912d19847a19
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_da10a1e7c649912d19847a19<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_da10a1e7c649912d19847a19<E extends readonly __NeoOverrideEntry_da10a1e7c649912d19847a19[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_da10a1e7c649912d19847a19<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_da10a1e7c649912d19847a19 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_da10a1e7c649912d19847a19 {
  static __neoInstalled?: typeof NeoContainer_da10a1e7c649912d19847a19;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_da10a1e7c649912d19847a19.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_da10a1e7c649912d19847a19.__neoNoListeners;
  private _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: NeoContainer_da10a1e7c649912d19847a19Controller | undefined; signal?: NeoContainer_da10a1e7c649912d19847a19Signal | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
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
  
  private $O(): __neo_Type_Probe {
    return __neoCapture_Container_5772bfd8_0;
  }
  
  private $P(): unknown {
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

  // -- Accessors --
  
  private $a(): __neo_Type_Probe {
    let __neoValue: __neo_Type_Probe;
    if (this.instances.has("Probe_ed58426c")) __neoValue = this.instances.get("Probe_ed58426c") as __neo_Type_Probe;
    else {
      __neoValue = this.$O();
      this.instances.set("Probe_ed58426c", __neoValue); this._neoBorrow(__neoValue); if (this._initRunning) this._initJournal.push("Probe_ed58426c");
    }
    this.notifyResolve("Probe_ed58426c", __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof MemoryAudit> {
    let __neoValue: InstanceType<typeof MemoryAudit> = this.instances.get("Audit_3c589a3c") as InstanceType<typeof MemoryAudit>;
    if (__neoValue === undefined) {
      __neoValue = new MemoryAudit();
      this.instances.set("Audit_3c589a3c", __neoValue); if (this._initRunning) this._initJournal.push("Audit_3c589a3c");
    }
    this.notifyResolve("Audit_3c589a3c", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof AppLogger> {
    let __neoValue: InstanceType<typeof AppLogger> = this.instances.get("Logger_066208f4") as InstanceType<typeof AppLogger>;
    if (__neoValue === undefined) {
      __neoValue = new AppLogger(this.$a());
      this.instances.set("Logger_066208f4", __neoValue); if (this._initRunning) this._initJournal.push("Logger_066208f4");
    }
    this.notifyResolve("Logger_066208f4", __neoValue);
    return __neoValue;
  }
  
  private $d(): InstanceType<typeof AppCounter> {
    let __neoValue: InstanceType<typeof AppCounter> = this.instances.get(AppCounter) as InstanceType<typeof AppCounter>;
    if (__neoValue === undefined) {
      __neoValue = new AppCounter(this.$a());
      this.instances.set(AppCounter, __neoValue); if (this._initRunning) this._initJournal.push(AppCounter);
    }
    this.notifyResolve(AppCounter, __neoValue);
    return __neoValue;
  }
  
  private $e(): InstanceType<typeof AppAuditor> {
    let __neoValue: InstanceType<typeof AppAuditor> = this.instances.get(AppAuditor) as InstanceType<typeof AppAuditor>;
    if (__neoValue === undefined) {
      __neoValue = new AppAuditor(this.$b(), this.$c());
      this.instances.set(AppAuditor, __neoValue); if (this._initRunning) this._initJournal.push(AppAuditor);
    }
    this.notifyResolve(AppAuditor, __neoValue);
    return __neoValue;
  }
  
  private $f(): __neo_Type_Pool {
    if (!this.instances.has("Pool_51384877")) throw new Error('async singleton is not prepared: ' + __neoSharedFormatToken("Pool_51384877"));
    const __neoValue: __neo_Type_Pool = this.instances.get("Pool_51384877") as __neo_Type_Pool;
    this.notifyResolve("Pool_51384877", __neoValue);
    return __neoValue;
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

  private static __neoIdleSignal?: NeoContainer_da10a1e7c649912d19847a19Signal;

  private static __neoIdle(): NeoContainer_da10a1e7c649912d19847a19Signal {
    return NeoContainer_da10a1e7c649912d19847a19.__neoIdleSignal ??= __neoSharedController().signal;
  }

  private _neoSignal(): NeoContainer_da10a1e7c649912d19847a19Signal {
    if (!this._initRunning) return NeoContainer_da10a1e7c649912d19847a19.__neoIdle();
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
    let __neoKeys = NeoContainer_da10a1e7c649912d19847a19.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["AppCounter_daaa873c", AppCounter, "AppAuditor_59308011", AppAuditor];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_da10a1e7c649912d19847a19.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: NeoContainer_da10a1e7c649912d19847a19Signal }): Promise<void> {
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

  private _startInitialize(__neoUser: NeoContainer_da10a1e7c649912d19847a19Signal | undefined): Promise<void> {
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
      if (!this.overrides.has("Pool_51384877")) { try { const __neoValue = await this.$P(); this.instances.set("Pool_51384877", __neoValue); if (this._initRunning) this._initJournal.push("Pool_51384877"); } catch (__neoThrown) { this._neoFailedAt ??= "Pool_51384877"; throw __neoThrown; } }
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

  public createScope(): NeoContainer_da10a1e7c649912d19847a19 {
    if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)));
  }
  if (this._state === 'initializing' || this._state === 'cancelling') {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
    return new NeoContainer_da10a1e7c649912d19847a19(this.name);
  }

  public override<T>(token: __NeoToken_da10a1e7c649912d19847a19<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_da10a1e7c649912d19847a19<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_da10a1e7c649912d19847a19<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_da10a1e7c649912d19847a19.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_da10a1e7c649912d19847a19<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._guardPublic();
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Probe_ed58426c") return this.$a();
    if (token === "Audit_3c589a3c") return this.$c();
    if (token === "Logger_066208f4") return this.$b();
    if (token === AppCounter) return this.$d();
    if (token === AppAuditor) return this.$e();
    if (token === "Pool_51384877") return this.$f();
    const __neoPrimary = NeoContainer_da10a1e7c649912d19847a19.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_da10a1e7c649912d19847a19(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(__neoSharedFormatToken).join(', ')); throw __neoDisposeFailure; }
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

  public resolveAll<T>(token: __NeoToken_da10a1e7c649912d19847a19<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_da10a1e7c649912d19847a19<unknown>[]>(tokens: T): __NeoValues_da10a1e7c649912d19847a19<T>;
  public resolveMany(tokens: readonly __NeoToken_da10a1e7c649912d19847a19<unknown>[]): unknown[] {
    this._guardPublic('resolveMany()');
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    return [];
  }

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_da10a1e7c649912d19847a19AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_da10a1e7c649912d19847a19 extends NeoContainer_da10a1e7c649912d19847a19AsyncDisposal {}
type NeoContainer_da10a1e7c649912d19847a19Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_da10a1e7c649912d19847a19Controller = { readonly signal: NeoContainer_da10a1e7c649912d19847a19Signal; abort(reason?: unknown): void };
type NeoContainer_da10a1e7c649912d19847a19FactoryContext = { readonly signal: NeoContainer_da10a1e7c649912d19847a19Signal; resolve<T>(token: __NeoToken_da10a1e7c649912d19847a19<T>): T; resolveAll<T>(token: __NeoToken_da10a1e7c649912d19847a19<T>): T[]; resolveMany<const T extends readonly __NeoToken_da10a1e7c649912d19847a19<unknown>[]>(tokens: T): __NeoValues_da10a1e7c649912d19847a19<T>; };

export const app = /* @__PURE__ */ new (NeoContainer_da10a1e7c649912d19847a19.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_da10a1e7c649912d19847a19))("PilotApp");
// #endregion app

// #region requests
// The request model: a scope per request, bound to the request it serves. It owns what its scopes build (the transaction,
// the request service) and borrows the request and everything the application owns. `AppAuditor` is not registered here:
// it stays the application's, with the application's logger, even though this container has a logger of its own.

import * as __neo_Import_0 from './domain';
import type { Transaction as __neo_Type_Transaction } from './domain';


type __NeoToken_2a19e8b1b4ca69a48500c1cd<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_2a19e8b1b4ca69a48500c1cd<T extends readonly __NeoToken_2a19e8b1b4ca69a48500c1cd<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_2a19e8b1b4ca69a48500c1cd<infer V> ? V : never;
};
type __NeoOverrideEntry_2a19e8b1b4ca69a48500c1cd = readonly [__NeoToken_2a19e8b1b4ca69a48500c1cd<unknown>, () => unknown];
type __NeoOverrideInvalid_2a19e8b1b4ca69a48500c1cd<E> = E extends __NeoOverrideEntry_2a19e8b1b4ca69a48500c1cd
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_2a19e8b1b4ca69a48500c1cd<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_2a19e8b1b4ca69a48500c1cd<E extends readonly __NeoOverrideEntry_2a19e8b1b4ca69a48500c1cd[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_2a19e8b1b4ca69a48500c1cd<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_2a19e8b1b4ca69a48500c1cd = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_2a19e8b1b4ca69a48500c1cd extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_2a19e8b1b4ca69a48500c1cd {
  static __neoInstalled?: typeof NeoContainer_2a19e8b1b4ca69a48500c1cd;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoNoListeners;
  private _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: NeoContainer_2a19e8b1b4ca69a48500c1cdController | undefined; signal?: NeoContainer_2a19e8b1b4ca69a48500c1cdSignal | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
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
  
  private $O(): unknown {
    return this._readInput(0);
  }
  
  private $P(): unknown {
    const userFactory: (context: NeoContainer_2a19e8b1b4ca69a48500c1cdFactoryContext) => __neo_Type_Transaction | PromiseLike<__neo_Type_Transaction> = (context): Promise<Transaction> => (
        context.resolve(pool).acquire(context.resolve(tenantRequest), context.signal)
      );
    const __neoLease = __neoSharedLease(NeoContainer_2a19e8b1b4ca69a48500c1cd.$P$g(), "Transaction", this, NeoContainer_2a19e8b1b4ca69a48500c1cd.$P$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._resolveInternal("Pool_51384877");
    this.$a();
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
  private static $P$p: __NeoSharedPolicy | undefined;
  private static $P$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_2a19e8b1b4ca69a48500c1cd.$P$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["Pool_51384877", "simple"], ["TenantRequest_abaafea3", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_2a19e8b1b4ca69a48500c1cd.$P$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $P$r(host: NeoContainer_2a19e8b1b4ca69a48500c1cd, token: unknown, all: boolean): unknown {
    if (all) return [];
    if (token === "TenantRequest_abaafea3") return host.$a();
    return host._resolveInternal(token);
  }
  
  private $Q(): InstanceType<typeof TenantHook> {
    return new TenantHook(this.$a() as ConstructorParameters<typeof TenantHook>[0]);
  }
  
  private $R(): InstanceType<typeof TraceHook> {
    return new TraceHook(this.$a() as ConstructorParameters<typeof TraceHook>[0]);
  }

  // -- Accessors --
  
  private $a(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("TenantRequest_abaafea3")) __neoValue = this.instances.get("TenantRequest_abaafea3");
    else {
      __neoValue = this.$O();
      this.instances.set("TenantRequest_abaafea3", __neoValue); this._neoBorrow(__neoValue); if (this._initRunning) this._initJournal.push("TenantRequest_abaafea3");
    }
    this.notifyResolve("TenantRequest_abaafea3", __neoValue);
    return __neoValue;
  }
  
  private $d(): InstanceType<typeof RequestLogger> {
    let __neoValue: InstanceType<typeof RequestLogger> = this.instances.get("Logger_066208f4") as InstanceType<typeof RequestLogger>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg1 = this._neoCtorArg<ConstructorParameters<typeof RequestLogger>[1]>("Probe_ed58426c"); const __neoBuilt = new RequestLogger(this.$a() as ConstructorParameters<typeof RequestLogger>[0], __neoArg1); if ((__neoBuilt as unknown) === __neoArg1) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set("Logger_066208f4", __neoValue); if (this._initRunning) this._initJournal.push("Logger_066208f4");
    }
    this.notifyResolve("Logger_066208f4", __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof RequestService> {
    let __neoValue: InstanceType<typeof RequestService> = this.instances.get(RequestService) as InstanceType<typeof RequestService>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg1 = this._neoCtorArg<ConstructorParameters<typeof RequestService>[1]>("Probe_ed58426c"); const __neoBuilt = new RequestService(this.$a() as ConstructorParameters<typeof RequestService>[0], __neoArg1); if ((__neoBuilt as unknown) === __neoArg1) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(RequestService, __neoValue); if (this._initRunning) this._initJournal.push(RequestService);
    }
    this.notifyResolve(RequestService, __neoValue);
    return __neoValue;
  }
  
  private $b(): __neo_Type_Transaction {
    if (!this.instances.has("Transaction_1d978695")) throw new Error('async singleton is not prepared: ' + __neoSharedFormatToken("Transaction_1d978695"));
    const __neoValue: __neo_Type_Transaction = this.instances.get("Transaction_1d978695") as __neo_Type_Transaction;
    this.notifyResolve("Transaction_1d978695", __neoValue);
    return __neoValue;
  }
  
  private $e(): InstanceType<typeof OrderService> {
    let __neoValue: InstanceType<typeof OrderService> = this.instances.get(OrderService) as InstanceType<typeof OrderService>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg2 = this._neoCtorArg<ConstructorParameters<typeof OrderService>[2]>(__neo_Import_0.AppCounter); const __neoArg3 = this._neoCtorArg<ConstructorParameters<typeof OrderService>[3]>(__neo_Import_0.AppAuditor); const __neoBuilt = new OrderService(this.$b(), this.$c(), __neoArg2, __neoArg3, this.$d()); if ((__neoBuilt as unknown) === __neoArg2 || (__neoBuilt as unknown) === __neoArg3) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(OrderService, __neoValue); if (this._initRunning) this._initJournal.push(OrderService);
    }
    this.notifyResolve(OrderService, __neoValue);
    return __neoValue;
  }
  
  private $u(): InstanceType<typeof TenantHook> {
    const k = "sources/production-http-src-container/container.ts:2494#0";
    if (this.instances.has(k)) return this.instances.get(k) as InstanceType<typeof TenantHook>;
    const inst = this.$Q();
    this.instances.set(k, inst); if (this._initRunning) this._initJournal.push(k);
    return inst;
  }
  
  private $v(): InstanceType<typeof TraceHook> {
    const k = "sources/production-http-src-container/container.ts:2550#1";
    if (this.instances.has(k)) return this.instances.get(k) as InstanceType<typeof TraceHook>;
    const inst = this.$R();
    this.instances.set(k, inst); if (this._initRunning) this._initJournal.push(k);
    return inst;
  }

  constructor(
    private legacy?: NeoLegacyParent_2a19e8b1b4ca69a48500c1cd[],
    private name: string = 'NeoContainer',
    private _inputs?: ReadonlyMap<number, unknown>
  ) {
    this._scope = _inputs !== undefined;
  }

  private readonly _scope: boolean;

  private static readonly _inputPlan = NeoContainer_2a19e8b1b4ca69a48500c1cd._createInputPlan([{ token: "TenantRequest_abaafea3", slot: 0 }]);

  private static _createInputPlan(schema: readonly { readonly token: string; readonly slot: number }[]) {
    const slots = new Map<string, number>(schema.map((rule) => [rule.token, rule.slot]));
    return {
      names: schema.map((rule) => __neoSharedFormatToken(rule.token)).join(', '),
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
          if (slot === undefined) throw fail('NEO_SCOPE_INPUT_UNKNOWN', "scope input '" + __neoSharedFormatToken(token) + "' is not declared");
          if (values.has(slot)) throw fail('NEO_SCOPE_INPUT_DUPLICATE', "scope input '" + __neoSharedFormatToken(token) + "' is given twice");
          values.set(slot, value);
        }
        const missing = schema.filter((rule) => !values.has(rule.slot)).map((rule) => __neoSharedFormatToken(rule.token));
        if (missing.length > 0) throw fail('NEO_SCOPE_INPUT_MISSING', 'scope inputs missing: ' + missing.join(', '));
        return values;
      },
    };
  }

  private _unbound(operation: string): Error {
    return this._neoFail('NEO_SCOPE_INPUTS_UNBOUND', operation + ' needs scope inputs: ' + NeoContainer_2a19e8b1b4ca69a48500c1cd._inputPlan.names + '; call createScope({ values })');
  }

  private _assertBound(operation: string): void {
    if (!this._scope) throw this._unbound(operation);
  }

  private _readInput(slot: number): unknown {
    return this._inputs?.get(slot);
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

  private static __neoIdleSignal?: NeoContainer_2a19e8b1b4ca69a48500c1cdSignal;

  private static __neoIdle(): NeoContainer_2a19e8b1b4ca69a48500c1cdSignal {
    return NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoIdleSignal ??= __neoSharedController().signal;
  }

  private _neoSignal(): NeoContainer_2a19e8b1b4ca69a48500c1cdSignal {
    if (!this._initRunning) return NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoIdle();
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
    let __neoKeys = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["RequestService_9d6c6a36", RequestService, "OrderService_c7ba961e", OrderService, "AppCounter_daaa873c", __neo_Import_0.AppCounter, "AppAuditor_59308011", __neo_Import_0.AppAuditor];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: NeoContainer_2a19e8b1b4ca69a48500c1cdSignal }): Promise<void> {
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

  private _startInitialize(__neoUser: NeoContainer_2a19e8b1b4ca69a48500c1cdSignal | undefined): Promise<void> {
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
      if (!this.overrides.has("Transaction_1d978695")) { try { const __neoValue = await this.$P(); this.instances.set("Transaction_1d978695", __neoValue); if (this._initRunning) this._initJournal.push("Transaction_1d978695"); } catch (__neoThrown) { this._neoFailedAt ??= "Transaction_1d978695"; throw __neoThrown; } }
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

  public createScope(options: { readonly values: readonly { readonly token: unknown; readonly useValue: unknown }[] }): NeoContainer_2a19e8b1b4ca69a48500c1cd {
    if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)));
  }
  if (this._state === 'initializing' || this._state === 'cancelling') {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
    this._assertParents();
    const __neoValues = NeoContainer_2a19e8b1b4ca69a48500c1cd._inputPlan.bind(options, (code, detail) => this._neoFail(code, detail));
    return new NeoContainer_2a19e8b1b4ca69a48500c1cd(this.legacy, this.name, __neoValues);
  }

  public override<T>(token: __NeoToken_2a19e8b1b4ca69a48500c1cd<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_2a19e8b1b4ca69a48500c1cd<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_2a19e8b1b4ca69a48500c1cd<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_2a19e8b1b4ca69a48500c1cd<T>): T;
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
    
    if (token === "TenantRequest_abaafea3") return this.$a();
    if (token === "Logger_066208f4") return this.$d();
    if (token === RequestService) return this.$c();
    if (token === "Transaction_1d978695") return this.$b();
    if (token === OrderService) return this.$e();
    const __neoPrimary = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoKey(token);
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

    throw new NeoServiceNotFoundError_2a19e8b1b4ca69a48500c1cd(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(__neoSharedFormatToken).join(', ')); throw __neoDisposeFailure; }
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

  public resolveAll<T>(token: __NeoToken_2a19e8b1b4ca69a48500c1cd<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._assertBound('resolveAll()');
    this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  private _neoCtorArg<T>(token: unknown): T;
  private _neoCtorArg(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    if (token === "RequestHook_ab114bd0") { throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll'); }
    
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

    throw new NeoServiceNotFoundError_2a19e8b1b4ca69a48500c1cd(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken_2a19e8b1b4ca69a48500c1cd<unknown>[]>(tokens: T): __NeoValues_2a19e8b1b4ca69a48500c1cd<T>;
  public resolveMany(tokens: readonly __NeoToken_2a19e8b1b4ca69a48500c1cd<unknown>[]): unknown[] {
    this._assertBound('resolveMany()');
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
    if (token === "RequestHook_ab114bd0") { const __neoAll = [this.$u(), this.$v()]; for (const __neoNoted of __neoAll) this.notifyResolve(token, __neoNoted); return __neoAll.slice(); }
    const __neoPrimary = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoKey(token);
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
type NeoContainer_2a19e8b1b4ca69a48500c1cdAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_2a19e8b1b4ca69a48500c1cd extends NeoContainer_2a19e8b1b4ca69a48500c1cdAsyncDisposal {}
type NeoContainer_2a19e8b1b4ca69a48500c1cdSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_2a19e8b1b4ca69a48500c1cdController = { readonly signal: NeoContainer_2a19e8b1b4ca69a48500c1cdSignal; abort(reason?: unknown): void };
type NeoContainer_2a19e8b1b4ca69a48500c1cdFactoryContext = { readonly signal: NeoContainer_2a19e8b1b4ca69a48500c1cdSignal; resolve<T>(token: __NeoToken_2a19e8b1b4ca69a48500c1cd<T>): T; resolveAll<T>(token: __NeoToken_2a19e8b1b4ca69a48500c1cd<T>): T[]; resolveMany<const T extends readonly __NeoToken_2a19e8b1b4ca69a48500c1cd<unknown>[]>(tokens: T): __NeoValues_2a19e8b1b4ca69a48500c1cd<T>; };

export const requests = /* @__PURE__ */ new (NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_2a19e8b1b4ca69a48500c1cd))([app], "PilotRequest");
// #endregion requests

/** A request scope with the services of the request. */
export interface RequestHandle extends ManagedScope {
  readonly request: TenantRequest;
  services(): RequestServices;
}

/** A scope that only watches: its `observe` and `stateSnapshot` exist when the build asked for observation. */
export interface ObserverHandle extends ManagedScope, ObservationTarget {}

// #region bind
/** Binds a scope to `request`. The scope is created, not initialized: the caller initializes and destroys it. */
export function bindRequest(request: TenantRequest): RequestHandle {
  const scope = requests.createScope({ values: [{ token: tenantRequest, useValue: request }] });
  return {
    request,
    initialize: (options) => scope.initialize(options),
    destroy: () => scope.destroy(),
    services: () => ({
      request,
      orders: scope.resolve(OrderService),
      requestService: scope.resolve(RequestService),
      hooks: scope.resolveAll(hook),
      auditor: scope.resolve(AppAuditor),
    }),
  };
}
// #endregion bind

/**
 * The scope the observation hangs on. A sink taken through a scope sees the whole tree, and the scope lets the sink go
 * when it is destroyed, so it lives as long as the pilot. It counts itself among the active scopes.
 */
export function bindObserver(request: TenantRequest): ObserverHandle {
  const scope = requests.createScope({ values: [{ token: tenantRequest, useValue: request }] });
  return {
    initialize: (options) => scope.initialize(options),
    destroy: () => scope.destroy(),
    observe: scope.observe?.bind(scope),
    stateSnapshot: scope.stateSnapshot?.bind(scope),
  };
}
