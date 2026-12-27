import { defineBuilderConfig, type Container, type CoreContainer } from '@djodjonx/neosyringe';

// #region profiles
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

class Counter {
  value = 0;
}

// Default: the full profile. `override`, `clearOverrides` and `on` are in the type.




type __NeoToken_92f6b135943658c122946ae8<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_92f6b135943658c122946ae8<T extends readonly __NeoToken_92f6b135943658c122946ae8<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_92f6b135943658c122946ae8<infer V> ? V : never;
};
type __NeoOverrideEntry_92f6b135943658c122946ae8 = readonly [__NeoToken_92f6b135943658c122946ae8<unknown>, () => unknown];
type __NeoOverrideInvalid_92f6b135943658c122946ae8<E> = E extends __NeoOverrideEntry_92f6b135943658c122946ae8
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_92f6b135943658c122946ae8<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_92f6b135943658c122946ae8<E extends readonly __NeoOverrideEntry_92f6b135943658c122946ae8[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_92f6b135943658c122946ae8<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_92f6b135943658c122946ae8 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_92f6b135943658c122946ae8 {
  static __neoInstalled?: typeof NeoContainer_92f6b135943658c122946ae8;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_92f6b135943658c122946ae8.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_92f6b135943658c122946ae8.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof Counter> {
    let __neoValue: InstanceType<typeof Counter> = this.instances.get(Counter) as InstanceType<typeof Counter>;
    if (__neoValue === undefined) {
      __neoValue = new Counter();
      this.instances.set(Counter, __neoValue);
    }
    this.notifyResolve(Counter, __neoValue);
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
    let __neoKeys = NeoContainer_92f6b135943658c122946ae8.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Counter_d961c78a", Counter];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_92f6b135943658c122946ae8.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_92f6b135943658c122946ae8 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_92f6b135943658c122946ae8(this.name);
  }

  public override<T>(token: __NeoToken_92f6b135943658c122946ae8<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_92f6b135943658c122946ae8<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_92f6b135943658c122946ae8<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_92f6b135943658c122946ae8.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_92f6b135943658c122946ae8<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Counter) return this.$a();
    const __neoPrimary = NeoContainer_92f6b135943658c122946ae8.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_92f6b135943658c122946ae8(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_92f6b135943658c122946ae8<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_92f6b135943658c122946ae8<unknown>[]>(tokens: T): __NeoValues_92f6b135943658c122946ae8<T>;
  public resolveMany(tokens: readonly __NeoToken_92f6b135943658c122946ae8<unknown>[]): unknown[] {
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
type NeoContainer_92f6b135943658c122946ae8AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_92f6b135943658c122946ae8 extends NeoContainer_92f6b135943658c122946ae8AsyncDisposal {}

export const full: Container = /* @__PURE__ */ new (NeoContainer_92f6b135943658c122946ae8.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_92f6b135943658c122946ae8))("FullProfile");

// Opt-in: `runtime.profile` must be the literal 'minimal'. The type is CoreContainer.




type __NeoToken_bdffb5b56577c9c4b3869bac<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_bdffb5b56577c9c4b3869bac<T extends readonly __NeoToken_bdffb5b56577c9c4b3869bac<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_bdffb5b56577c9c4b3869bac<infer V> ? V : never;
};

class NeoServiceNotFoundError_bdffb5b56577c9c4b3869bac extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_bdffb5b56577c9c4b3869bac {
  static __neoInstalled?: typeof NeoContainer_bdffb5b56577c9c4b3869bac;
  private instances = new Map<unknown, unknown>();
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
  
  private $u(): InstanceType<typeof Counter> {
    const cached = this.instances.get(Counter) as InstanceType<typeof Counter>;
    if (cached !== undefined) return cached;
    const instance = new Counter();
    this.instances.set(Counter, instance);
    return instance;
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
    let __neoKeys = NeoContainer_bdffb5b56577c9c4b3869bac.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Counter_d961c78a", Counter];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_bdffb5b56577c9c4b3869bac.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_bdffb5b56577c9c4b3869bac {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_bdffb5b56577c9c4b3869bac(this.name);
  }

  public resolve<T>(token: __NeoToken_bdffb5b56577c9c4b3869bac<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Counter) return this.$u();
    const __neoPrimary = NeoContainer_bdffb5b56577c9c4b3869bac.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_bdffb5b56577c9c4b3869bac(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public destroy(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    this.instances.clear();
    return Promise.resolve();
  }

  public resolveAll<T>(token: __NeoToken_bdffb5b56577c9c4b3869bac<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_bdffb5b56577c9c4b3869bac<unknown>[]>(tokens: T): __NeoValues_bdffb5b56577c9c4b3869bac<T>;
  public resolveMany(tokens: readonly __NeoToken_bdffb5b56577c9c4b3869bac<unknown>[]): unknown[] {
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
type NeoContainer_bdffb5b56577c9c4b3869bacAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_bdffb5b56577c9c4b3869bac extends NeoContainer_bdffb5b56577c9c4b3869bacAsyncDisposal {}

export const minimal: CoreContainer = /* @__PURE__ */ new (NeoContainer_bdffb5b56577c9c4b3869bac.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_bdffb5b56577c9c4b3869bac))("MinimalProfile");
// #endregion profiles

export async function run() {
  await minimal.initialize();
  const sameInstance = minimal.resolve(Counter) === minimal.resolve(Counter);
  const scope = minimal.createScope();
  await scope.initialize();
  await scope.destroy();
  await minimal.destroy();
  const lean = minimal as Partial<Container>;
  const result = {
    sameInstance,
    fullHasOverride: typeof full.override,
    fullHasOn: typeof full.on,
    minimalHasOverride: typeof lean.override,
    minimalHasOn: typeof lean.on,
  };
  await full.destroy();
  return result;
}
