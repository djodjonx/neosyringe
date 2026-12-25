import 'reflect-metadata';
import { container as legacyContainer } from 'tsyringe';
import { declareContainerTokens, defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// -- Shared helpers --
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

class ServiceA {
  readonly origin = 'ServiceA';
}
class ServiceB {
  readonly origin = 'ServiceB';
}

legacyContainer.registerSingleton(ServiceA);
legacyContainer.registerSingleton(ServiceB);

interface BPort {
  readonly origin: string;
}

class NewServiceD {
  constructor(readonly b: BPort) {}
}

// #region phase-1
// Phase 1: bridge everything. Nothing moves yet.
const everything = declareContainerTokens<{
  ServiceA: ServiceA;
  ServiceB: ServiceB;
}>(legacyContainer);





type __NeoToken_b599a65b9d3157c50e71eb5b<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_b599a65b9d3157c50e71eb5b<T extends readonly __NeoToken_b599a65b9d3157c50e71eb5b<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_b599a65b9d3157c50e71eb5b<infer V> ? V : never;
};
type __NeoOverrideEntry_b599a65b9d3157c50e71eb5b = readonly [__NeoToken_b599a65b9d3157c50e71eb5b<unknown>, () => unknown];
type __NeoOverrideInvalid_b599a65b9d3157c50e71eb5b<E> = E extends __NeoOverrideEntry_b599a65b9d3157c50e71eb5b
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_b599a65b9d3157c50e71eb5b<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_b599a65b9d3157c50e71eb5b<E extends readonly __NeoOverrideEntry_b599a65b9d3157c50e71eb5b[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_b599a65b9d3157c50e71eb5b<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_b599a65b9d3157c50e71eb5b = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_b599a65b9d3157c50e71eb5b extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_b599a65b9d3157c50e71eb5b {
  static __neoInstalled?: typeof NeoContainer_b599a65b9d3157c50e71eb5b;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_b599a65b9d3157c50e71eb5b.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_b599a65b9d3157c50e71eb5b.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = undefined;
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  

  // -- Accessors --
  

  constructor(
    private legacy?: NeoLegacyParent_b599a65b9d3157c50e71eb5b[],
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
  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_b599a65b9d3157c50e71eb5b {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_b599a65b9d3157c50e71eb5b(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_b599a65b9d3157c50e71eb5b<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_b599a65b9d3157c50e71eb5b<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_b599a65b9d3157c50e71eb5b<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_b599a65b9d3157c50e71eb5b.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_b599a65b9d3157c50e71eb5b<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    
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

    throw new NeoServiceNotFoundError_b599a65b9d3157c50e71eb5b(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public destroy(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    return Promise.resolve();
  }

  public resolveAll<T>(token: __NeoToken_b599a65b9d3157c50e71eb5b<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_b599a65b9d3157c50e71eb5b<unknown>[]>(tokens: T): __NeoValues_b599a65b9d3157c50e71eb5b<T>;
  public resolveMany(tokens: readonly __NeoToken_b599a65b9d3157c50e71eb5b<unknown>[]): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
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
type NeoContainer_b599a65b9d3157c50e71eb5bAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_b599a65b9d3157c50e71eb5b extends NeoContainer_b599a65b9d3157c50e71eb5bAsyncDisposal {}

export const phase1 = /* @__PURE__ */ new (NeoContainer_b599a65b9d3157c50e71eb5b.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_b599a65b9d3157c50e71eb5b))([everything], "Phase1");
// #endregion phase-1

// #region phase-2
// Phase 2: a new service lives in NeoSyringe and reads ServiceB through a factory.
const legacyForD = declareContainerTokens<{
  ServiceA: ServiceA;
  ServiceB: ServiceB;
}>(legacyContainer);





type __NeoToken_09a41ced3a10d6c4967fc1bb<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_09a41ced3a10d6c4967fc1bb<T extends readonly __NeoToken_09a41ced3a10d6c4967fc1bb<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_09a41ced3a10d6c4967fc1bb<infer V> ? V : never;
};
type __NeoOverrideEntry_09a41ced3a10d6c4967fc1bb = readonly [__NeoToken_09a41ced3a10d6c4967fc1bb<unknown>, () => unknown];
type __NeoOverrideInvalid_09a41ced3a10d6c4967fc1bb<E> = E extends __NeoOverrideEntry_09a41ced3a10d6c4967fc1bb
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_09a41ced3a10d6c4967fc1bb<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_09a41ced3a10d6c4967fc1bb<E extends readonly __NeoOverrideEntry_09a41ced3a10d6c4967fc1bb[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_09a41ced3a10d6c4967fc1bb<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_09a41ced3a10d6c4967fc1bb = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_09a41ced3a10d6c4967fc1bb extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_09a41ced3a10d6c4967fc1bb {
  static __neoInstalled?: typeof NeoContainer_09a41ced3a10d6c4967fc1bb;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_09a41ced3a10d6c4967fc1bb.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_09a41ced3a10d6c4967fc1bb.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = undefined;
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  
  private $O(): unknown {
    const userFactory: () => BPort | PromiseLike<BPort> = () => legacyContainer.resolve(ServiceB);
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "BPort" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private $a(): BPort {
    let __neoValue: BPort;
    if (this.instances.has("BPort_8354411e")) __neoValue = this.instances.get("BPort_8354411e") as BPort;
    else {
      __neoValue = this.$O() as BPort;
      this.instances.set("BPort_8354411e", __neoValue);
    }
    this.notifyResolve("BPort_8354411e", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof NewServiceD> {
    let __neoValue: InstanceType<typeof NewServiceD> = this.instances.get(NewServiceD) as InstanceType<typeof NewServiceD>;
    if (__neoValue === undefined) {
      __neoValue = new NewServiceD(this.$a());
      this.instances.set(NewServiceD, __neoValue);
    }
    this.notifyResolve(NewServiceD, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_09a41ced3a10d6c4967fc1bb[],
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
  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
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

  private static __neoIdleSignal?: NeoContainer_09a41ced3a10d6c4967fc1bbSignal;

  private _neoSignal(): NeoContainer_09a41ced3a10d6c4967fc1bbSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_09a41ced3a10d6c4967fc1bbSignal } }).AbortController;
    return NeoContainer_09a41ced3a10d6c4967fc1bb.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_09a41ced3a10d6c4967fc1bb {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_09a41ced3a10d6c4967fc1bb(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_09a41ced3a10d6c4967fc1bb<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_09a41ced3a10d6c4967fc1bb<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_09a41ced3a10d6c4967fc1bb<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_09a41ced3a10d6c4967fc1bb.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_09a41ced3a10d6c4967fc1bb<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === "BPort_8354411e") return this.$a();
    if (token === NewServiceD) return this.$b();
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

    throw new NeoServiceNotFoundError_09a41ced3a10d6c4967fc1bb(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public async destroy(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    const __neoRun = this._runDestroy();
    this._destroyWork = __neoRun;
    try {
      await __neoRun;
    } finally {
      this._destroyWork = undefined;
    }
  }

  private async _runDestroy(): Promise<void> {
    const __neoSeen = new Set();
    const __neoErrors: unknown[] = [];
    const __neoLost: unknown[] = [];
    let __neoK: unknown;
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "BPort_8354411e", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(__neoSharedFormatToken).join(', ')); throw __neoDisposeFailure; }
  }

  private _neoMiss(__neoErrors: unknown[], __neoLost: unknown[], __neoError: unknown, __neoKey: unknown): void { __neoErrors.push(__neoError); __neoLost.push(__neoKey); }
  private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>): unknown {
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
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

  public resolveAll<T>(token: __NeoToken_09a41ced3a10d6c4967fc1bb<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_09a41ced3a10d6c4967fc1bb<unknown>[]>(tokens: T): __NeoValues_09a41ced3a10d6c4967fc1bb<T>;
  public resolveMany(tokens: readonly __NeoToken_09a41ced3a10d6c4967fc1bb<unknown>[]): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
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
type NeoContainer_09a41ced3a10d6c4967fc1bbAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_09a41ced3a10d6c4967fc1bb extends NeoContainer_09a41ced3a10d6c4967fc1bbAsyncDisposal {}
type NeoContainer_09a41ced3a10d6c4967fc1bbSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_09a41ced3a10d6c4967fc1bbFactoryContext = { readonly signal: NeoContainer_09a41ced3a10d6c4967fc1bbSignal; resolve<T>(token: __NeoToken_09a41ced3a10d6c4967fc1bb<T>): T; resolveAll<T>(token: __NeoToken_09a41ced3a10d6c4967fc1bb<T>): T[]; resolveMany<const T extends readonly __NeoToken_09a41ced3a10d6c4967fc1bb<unknown>[]>(tokens: T): __NeoValues_09a41ced3a10d6c4967fc1bb<T>; };

export const phase2 = /* @__PURE__ */ new (NeoContainer_09a41ced3a10d6c4967fc1bb.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_09a41ced3a10d6c4967fc1bb))([legacyForD], "Phase2");
// #endregion phase-2

// #region phase-3
// Phase 3: move ServiceA. Drop it from the declaration, register it here.
const remaining = declareContainerTokens<{
  ServiceB: ServiceB;
}>(legacyContainer);





type __NeoToken_f84846bb281c9648a5131812<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_f84846bb281c9648a5131812<T extends readonly __NeoToken_f84846bb281c9648a5131812<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_f84846bb281c9648a5131812<infer V> ? V : never;
};
type __NeoOverrideEntry_f84846bb281c9648a5131812 = readonly [__NeoToken_f84846bb281c9648a5131812<unknown>, () => unknown];
type __NeoOverrideInvalid_f84846bb281c9648a5131812<E> = E extends __NeoOverrideEntry_f84846bb281c9648a5131812
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_f84846bb281c9648a5131812<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_f84846bb281c9648a5131812<E extends readonly __NeoOverrideEntry_f84846bb281c9648a5131812[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_f84846bb281c9648a5131812<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_f84846bb281c9648a5131812 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_f84846bb281c9648a5131812 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_f84846bb281c9648a5131812 {
  static __neoInstalled?: typeof NeoContainer_f84846bb281c9648a5131812;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_f84846bb281c9648a5131812.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_f84846bb281c9648a5131812.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = undefined;
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  
  private $O(): unknown {
    const userFactory: () => BPort | PromiseLike<BPort> = () => legacyContainer.resolve(ServiceB);
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "BPort" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private $b(): InstanceType<typeof ServiceA> {
    let __neoValue: InstanceType<typeof ServiceA> = this.instances.get(ServiceA) as InstanceType<typeof ServiceA>;
    if (__neoValue === undefined) {
      __neoValue = new ServiceA();
      this.instances.set(ServiceA, __neoValue);
    }
    this.notifyResolve(ServiceA, __neoValue);
    return __neoValue;
  }
  
  private $a(): BPort {
    let __neoValue: BPort;
    if (this.instances.has("BPort_8354411e")) __neoValue = this.instances.get("BPort_8354411e") as BPort;
    else {
      __neoValue = this.$O() as BPort;
      this.instances.set("BPort_8354411e", __neoValue);
    }
    this.notifyResolve("BPort_8354411e", __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof NewServiceD> {
    let __neoValue: InstanceType<typeof NewServiceD> = this.instances.get(NewServiceD) as InstanceType<typeof NewServiceD>;
    if (__neoValue === undefined) {
      __neoValue = new NewServiceD(this.$a());
      this.instances.set(NewServiceD, __neoValue);
    }
    this.notifyResolve(NewServiceD, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_f84846bb281c9648a5131812[],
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
  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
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

  private static __neoIdleSignal?: NeoContainer_f84846bb281c9648a5131812Signal;

  private _neoSignal(): NeoContainer_f84846bb281c9648a5131812Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_f84846bb281c9648a5131812Signal } }).AbortController;
    return NeoContainer_f84846bb281c9648a5131812.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_f84846bb281c9648a5131812 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_f84846bb281c9648a5131812(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_f84846bb281c9648a5131812<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_f84846bb281c9648a5131812<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_f84846bb281c9648a5131812<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_f84846bb281c9648a5131812.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_f84846bb281c9648a5131812<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === ServiceA) return this.$b();
    if (token === "BPort_8354411e") return this.$a();
    if (token === NewServiceD) return this.$c();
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

    throw new NeoServiceNotFoundError_f84846bb281c9648a5131812(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public async destroy(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    const __neoRun = this._runDestroy();
    this._destroyWork = __neoRun;
    try {
      await __neoRun;
    } finally {
      this._destroyWork = undefined;
    }
  }

  private async _runDestroy(): Promise<void> {
    const __neoSeen = new Set();
    const __neoErrors: unknown[] = [];
    const __neoLost: unknown[] = [];
    let __neoK: unknown;
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "BPort_8354411e", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(__neoSharedFormatToken).join(', ')); throw __neoDisposeFailure; }
  }

  private _neoMiss(__neoErrors: unknown[], __neoLost: unknown[], __neoError: unknown, __neoKey: unknown): void { __neoErrors.push(__neoError); __neoLost.push(__neoKey); }
  private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>): unknown {
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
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

  public resolveAll<T>(token: __NeoToken_f84846bb281c9648a5131812<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_f84846bb281c9648a5131812<unknown>[]>(tokens: T): __NeoValues_f84846bb281c9648a5131812<T>;
  public resolveMany(tokens: readonly __NeoToken_f84846bb281c9648a5131812<unknown>[]): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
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
type NeoContainer_f84846bb281c9648a5131812AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_f84846bb281c9648a5131812 extends NeoContainer_f84846bb281c9648a5131812AsyncDisposal {}
type NeoContainer_f84846bb281c9648a5131812Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_f84846bb281c9648a5131812FactoryContext = { readonly signal: NeoContainer_f84846bb281c9648a5131812Signal; resolve<T>(token: __NeoToken_f84846bb281c9648a5131812<T>): T; resolveAll<T>(token: __NeoToken_f84846bb281c9648a5131812<T>): T[]; resolveMany<const T extends readonly __NeoToken_f84846bb281c9648a5131812<unknown>[]>(tokens: T): __NeoValues_f84846bb281c9648a5131812<T>; };

export const phase3 = /* @__PURE__ */ new (NeoContainer_f84846bb281c9648a5131812.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_f84846bb281c9648a5131812))([remaining], "Phase3");
// #endregion phase-3

// #region phase-4
// Phase 4: ServiceB moved too. No bridge left.




type __NeoToken_045c69c9185730fd68b64308<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_045c69c9185730fd68b64308<T extends readonly __NeoToken_045c69c9185730fd68b64308<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_045c69c9185730fd68b64308<infer V> ? V : never;
};
type __NeoOverrideEntry_045c69c9185730fd68b64308 = readonly [__NeoToken_045c69c9185730fd68b64308<unknown>, () => unknown];
type __NeoOverrideInvalid_045c69c9185730fd68b64308<E> = E extends __NeoOverrideEntry_045c69c9185730fd68b64308
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_045c69c9185730fd68b64308<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_045c69c9185730fd68b64308<E extends readonly __NeoOverrideEntry_045c69c9185730fd68b64308[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_045c69c9185730fd68b64308<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_045c69c9185730fd68b64308 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_045c69c9185730fd68b64308 {
  static __neoInstalled?: typeof NeoContainer_045c69c9185730fd68b64308;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_045c69c9185730fd68b64308.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_045c69c9185730fd68b64308.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = undefined;
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  

  // -- Accessors --
  
  private $b(): InstanceType<typeof ServiceA> {
    let __neoValue: InstanceType<typeof ServiceA> = this.instances.get(ServiceA) as InstanceType<typeof ServiceA>;
    if (__neoValue === undefined) {
      __neoValue = new ServiceA();
      this.instances.set(ServiceA, __neoValue);
    }
    this.notifyResolve(ServiceA, __neoValue);
    return __neoValue;
  }
  
  private $a(): InstanceType<typeof ServiceB> {
    let __neoValue: InstanceType<typeof ServiceB> = this.instances.get("BPort_8354411e") as InstanceType<typeof ServiceB>;
    if (__neoValue === undefined) {
      __neoValue = new ServiceB();
      this.instances.set("BPort_8354411e", __neoValue);
    }
    this.notifyResolve("BPort_8354411e", __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof NewServiceD> {
    let __neoValue: InstanceType<typeof NewServiceD> = this.instances.get(NewServiceD) as InstanceType<typeof NewServiceD>;
    if (__neoValue === undefined) {
      __neoValue = new NewServiceD(this.$a());
      this.instances.set(NewServiceD, __neoValue);
    }
    this.notifyResolve(NewServiceD, __neoValue);
    return __neoValue;
  }

  constructor(
    private name: string = 'NeoContainer'
  ) {}

  private _touchClosed(mark: boolean): boolean {
    if (mark) this._closed = true;
    return this._closed;
  }
  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_045c69c9185730fd68b64308 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_045c69c9185730fd68b64308(this.name);
  }

  public override<T>(token: __NeoToken_045c69c9185730fd68b64308<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_045c69c9185730fd68b64308<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_045c69c9185730fd68b64308<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_045c69c9185730fd68b64308.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_045c69c9185730fd68b64308<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === ServiceA) return this.$b();
    if (token === "BPort_8354411e") return this.$a();
    if (token === NewServiceD) return this.$c();
    throw new NeoServiceNotFoundError_045c69c9185730fd68b64308(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public destroy(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    return Promise.resolve();
  }

  public resolveAll<T>(token: __NeoToken_045c69c9185730fd68b64308<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_045c69c9185730fd68b64308<unknown>[]>(tokens: T): __NeoValues_045c69c9185730fd68b64308<T>;
  public resolveMany(tokens: readonly __NeoToken_045c69c9185730fd68b64308<unknown>[]): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    return [];
  }

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_045c69c9185730fd68b64308AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_045c69c9185730fd68b64308 extends NeoContainer_045c69c9185730fd68b64308AsyncDisposal {}

export const phase4 = /* @__PURE__ */ new (NeoContainer_045c69c9185730fd68b64308.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_045c69c9185730fd68b64308))("Phase4");
// #endregion phase-4

export function run() {
  return {
    phase1: phase1.resolve(ServiceA) === legacyContainer.resolve(ServiceA),
    phase2: phase2.resolve(NewServiceD).b === legacyContainer.resolve(ServiceB),
    phase3Moved: phase3.resolve(ServiceA) !== legacyContainer.resolve(ServiceA),
    phase3Legacy: phase3.resolve(NewServiceD).b === legacyContainer.resolve(ServiceB),
    phase4: phase4.resolve(NewServiceD).b.origin,
  };
}
