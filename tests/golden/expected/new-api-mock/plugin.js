import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region containers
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

interface Logger {
  name(): string;
}

class RealLogger implements Logger {
  name(): string {
    return 'real';
  }
}

class FakeLogger implements Logger {
  name(): string {
    return 'fake';
  }
}

// The consumer under test: it keeps the Logger it was built with.
export class Service {
  constructor(readonly logger: Logger) {}
}

const logger = "Logger_c9b9fb08";





type __NeoToken_5b37ff69941ea2399d0b923a<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_5b37ff69941ea2399d0b923a<T extends readonly __NeoToken_5b37ff69941ea2399d0b923a<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_5b37ff69941ea2399d0b923a<infer V> ? V : never;
};
type __NeoOverrideEntry_5b37ff69941ea2399d0b923a = readonly [__NeoToken_5b37ff69941ea2399d0b923a<unknown>, () => unknown];
type __NeoOverrideInvalid_5b37ff69941ea2399d0b923a<E> = E extends __NeoOverrideEntry_5b37ff69941ea2399d0b923a
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_5b37ff69941ea2399d0b923a<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_5b37ff69941ea2399d0b923a<E extends readonly __NeoOverrideEntry_5b37ff69941ea2399d0b923a[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_5b37ff69941ea2399d0b923a<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_5b37ff69941ea2399d0b923a extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_5b37ff69941ea2399d0b923a {
  static __neoInstalled?: typeof NeoContainer_5b37ff69941ea2399d0b923a;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_5b37ff69941ea2399d0b923a.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_5b37ff69941ea2399d0b923a.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof RealLogger> {
    let __neoValue: InstanceType<typeof RealLogger> = this.instances.get("Logger_c9b9fb08") as InstanceType<typeof RealLogger>;
    if (__neoValue === undefined) {
      __neoValue = new RealLogger();
      this.instances.set("Logger_c9b9fb08", __neoValue);
    }
    this.notifyResolve("Logger_c9b9fb08", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof Service> {
    let __neoValue: InstanceType<typeof Service> = this.instances.get(Service) as InstanceType<typeof Service>;
    if (__neoValue === undefined) {
      __neoValue = new Service(this.$a());
      this.instances.set(Service, __neoValue);
    }
    this.notifyResolve(Service, __neoValue);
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

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_5b37ff69941ea2399d0b923a.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Service_a55d9ed4", Service];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_5b37ff69941ea2399d0b923a.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_5b37ff69941ea2399d0b923a {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_5b37ff69941ea2399d0b923a(this.name);
  }

  public override<T>(token: __NeoToken_5b37ff69941ea2399d0b923a<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_5b37ff69941ea2399d0b923a<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_5b37ff69941ea2399d0b923a<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_5b37ff69941ea2399d0b923a.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_5b37ff69941ea2399d0b923a<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Logger_c9b9fb08") return this.$a();
    if (token === Service) return this.$b();
    const __neoPrimary = NeoContainer_5b37ff69941ea2399d0b923a.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_5b37ff69941ea2399d0b923a(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_5b37ff69941ea2399d0b923a<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_5b37ff69941ea2399d0b923a<unknown>[]>(tokens: T): __NeoValues_5b37ff69941ea2399d0b923a<T>;
  public resolveMany(tokens: readonly __NeoToken_5b37ff69941ea2399d0b923a<unknown>[]): unknown[] {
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
type NeoContainer_5b37ff69941ea2399d0b923aAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_5b37ff69941ea2399d0b923a extends NeoContainer_5b37ff69941ea2399d0b923aAsyncDisposal {}

export const parent = /* @__PURE__ */ new (NeoContainer_5b37ff69941ea2399d0b923a.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_5b37ff69941ea2399d0b923a))("Parent");

// Shadow the Logger AND register the consumer here: only a Service built by
// this container sees the fake.




type __NeoToken_2b577af492505b37d3294e98<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_2b577af492505b37d3294e98<T extends readonly __NeoToken_2b577af492505b37d3294e98<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_2b577af492505b37d3294e98<infer V> ? V : never;
};
type __NeoOverrideEntry_2b577af492505b37d3294e98 = readonly [__NeoToken_2b577af492505b37d3294e98<unknown>, () => unknown];
type __NeoOverrideInvalid_2b577af492505b37d3294e98<E> = E extends __NeoOverrideEntry_2b577af492505b37d3294e98
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_2b577af492505b37d3294e98<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_2b577af492505b37d3294e98<E extends readonly __NeoOverrideEntry_2b577af492505b37d3294e98[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_2b577af492505b37d3294e98<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_2b577af492505b37d3294e98 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_2b577af492505b37d3294e98 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_2b577af492505b37d3294e98 {
  static __neoInstalled?: typeof NeoContainer_2b577af492505b37d3294e98;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_2b577af492505b37d3294e98.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_2b577af492505b37d3294e98.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof FakeLogger> {
    let __neoValue: InstanceType<typeof FakeLogger> = this.instances.get("Logger_c9b9fb08") as InstanceType<typeof FakeLogger>;
    if (__neoValue === undefined) {
      __neoValue = new FakeLogger();
      this.instances.set("Logger_c9b9fb08", __neoValue);
    }
    this.notifyResolve("Logger_c9b9fb08", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof Service> {
    let __neoValue: InstanceType<typeof Service> = this.instances.get(Service) as InstanceType<typeof Service>;
    if (__neoValue === undefined) {
      __neoValue = new Service(this.$a());
      this.instances.set(Service, __neoValue);
    }
    this.notifyResolve(Service, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_2b577af492505b37d3294e98[],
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

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_2b577af492505b37d3294e98.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Service_a55d9ed4", Service];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_2b577af492505b37d3294e98.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_2b577af492505b37d3294e98 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_2b577af492505b37d3294e98(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_2b577af492505b37d3294e98<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_2b577af492505b37d3294e98<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_2b577af492505b37d3294e98<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_2b577af492505b37d3294e98.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_2b577af492505b37d3294e98<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === "Logger_c9b9fb08") return this.$a();
    if (token === Service) return this.$b();
    const __neoPrimary = NeoContainer_2b577af492505b37d3294e98.__neoKey(token);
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

    throw new NeoServiceNotFoundError_2b577af492505b37d3294e98(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_2b577af492505b37d3294e98<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_2b577af492505b37d3294e98<unknown>[]>(tokens: T): __NeoValues_2b577af492505b37d3294e98<T>;
  public resolveMany(tokens: readonly __NeoToken_2b577af492505b37d3294e98<unknown>[]): unknown[] {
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
    
    const __neoPrimary = NeoContainer_2b577af492505b37d3294e98.__neoKey(token);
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
type NeoContainer_2b577af492505b37d3294e98AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_2b577af492505b37d3294e98 extends NeoContainer_2b577af492505b37d3294e98AsyncDisposal {}

export const child = /* @__PURE__ */ new (NeoContainer_2b577af492505b37d3294e98.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_2b577af492505b37d3294e98))([parent], "Child");





type __NeoToken_451af8e72b5d4b23e55200b4<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_451af8e72b5d4b23e55200b4<T extends readonly __NeoToken_451af8e72b5d4b23e55200b4<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_451af8e72b5d4b23e55200b4<infer V> ? V : never;
};
type __NeoOverrideEntry_451af8e72b5d4b23e55200b4 = readonly [__NeoToken_451af8e72b5d4b23e55200b4<unknown>, () => unknown];
type __NeoOverrideInvalid_451af8e72b5d4b23e55200b4<E> = E extends __NeoOverrideEntry_451af8e72b5d4b23e55200b4
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_451af8e72b5d4b23e55200b4<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_451af8e72b5d4b23e55200b4<E extends readonly __NeoOverrideEntry_451af8e72b5d4b23e55200b4[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_451af8e72b5d4b23e55200b4<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_451af8e72b5d4b23e55200b4 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_451af8e72b5d4b23e55200b4 {
  static __neoInstalled?: typeof NeoContainer_451af8e72b5d4b23e55200b4;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_451af8e72b5d4b23e55200b4.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_451af8e72b5d4b23e55200b4.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof RealLogger> {
    let __neoValue: InstanceType<typeof RealLogger> = this.instances.get("Logger_c9b9fb08") as InstanceType<typeof RealLogger>;
    if (__neoValue === undefined) {
      __neoValue = new RealLogger();
      this.instances.set("Logger_c9b9fb08", __neoValue);
    }
    this.notifyResolve("Logger_c9b9fb08", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof Service> {
    let __neoValue: InstanceType<typeof Service> = this.instances.get(Service) as InstanceType<typeof Service>;
    if (__neoValue === undefined) {
      __neoValue = new Service(this.$a());
      this.instances.set(Service, __neoValue);
    }
    this.notifyResolve(Service, __neoValue);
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

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_451af8e72b5d4b23e55200b4.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Service_a55d9ed4", Service];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_451af8e72b5d4b23e55200b4.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_451af8e72b5d4b23e55200b4 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_451af8e72b5d4b23e55200b4(this.name);
  }

  public override<T>(token: __NeoToken_451af8e72b5d4b23e55200b4<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_451af8e72b5d4b23e55200b4<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_451af8e72b5d4b23e55200b4<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_451af8e72b5d4b23e55200b4.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_451af8e72b5d4b23e55200b4<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Logger_c9b9fb08") return this.$a();
    if (token === Service) return this.$b();
    const __neoPrimary = NeoContainer_451af8e72b5d4b23e55200b4.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_451af8e72b5d4b23e55200b4(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_451af8e72b5d4b23e55200b4<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_451af8e72b5d4b23e55200b4<unknown>[]>(tokens: T): __NeoValues_451af8e72b5d4b23e55200b4<T>;
  public resolveMany(tokens: readonly __NeoToken_451af8e72b5d4b23e55200b4<unknown>[]): unknown[] {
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
type NeoContainer_451af8e72b5d4b23e55200b4AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_451af8e72b5d4b23e55200b4 extends NeoContainer_451af8e72b5d4b23e55200b4AsyncDisposal {}

export const app = /* @__PURE__ */ new (NeoContainer_451af8e72b5d4b23e55200b4.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_451af8e72b5d4b23e55200b4))("App");
// #endregion containers

// `override` needs the plugin option `testOverrides: true`. It is awaited, and it
// rebuilds every cache of this container: Service is built again around the mock.
export async function run() {
  const fromChild = child.resolve(Service).logger.name();
  const fromParent = parent.resolve(Service).logger.name();

  const before = app.resolve(Service);
  await app.override(logger, () => new FakeLogger());
  const during = app.resolve(Service);
  await app.clearOverrides();
  const after = app.resolve(Service);

  const result = {
    fromChild,
    fromParent,
    seen: [before.logger.name(), during.logger.name(), after.logger.name()],
    consumerRebuilt: before !== during && during !== after,
  };
  await child.destroy();
  await app.destroy();
  await parent.destroy();
  return result;
}
