import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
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

class Clock { now() { return 1; } }
class Report { constructor(public clock: Clock) {} }




type __NeoToken_00fbdbc2281318c4bbe6b20f<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_00fbdbc2281318c4bbe6b20f<T extends readonly __NeoToken_00fbdbc2281318c4bbe6b20f<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_00fbdbc2281318c4bbe6b20f<infer V> ? V : never;
};
type __NeoOverrideEntry_00fbdbc2281318c4bbe6b20f = readonly [__NeoToken_00fbdbc2281318c4bbe6b20f<unknown>, () => unknown];
type __NeoOverrideInvalid_00fbdbc2281318c4bbe6b20f<E> = E extends __NeoOverrideEntry_00fbdbc2281318c4bbe6b20f
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_00fbdbc2281318c4bbe6b20f<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_00fbdbc2281318c4bbe6b20f<E extends readonly __NeoOverrideEntry_00fbdbc2281318c4bbe6b20f[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_00fbdbc2281318c4bbe6b20f<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_00fbdbc2281318c4bbe6b20f extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_00fbdbc2281318c4bbe6b20f {
  static __neoInstalled?: typeof NeoContainer_00fbdbc2281318c4bbe6b20f;
  private instances = new Map<unknown, unknown>();
  private overrides = new Map<unknown, () => unknown>();
  private resolveListeners = new Set<(token: unknown, instance: unknown) => void>();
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
  private readonly _singleRoots: ReadonlySet<unknown> = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoReadRootSets()[0];
  private readonly _multiRoots: ReadonlySet<unknown> = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoReadRootSets()[1];

  // -- Factories --
  
  private $O(): InstanceType<typeof Clock> {
    return new Clock();
  }
  
  private $P(): InstanceType<typeof Report> {
    return new Report(this.$a());
  }

  // -- Accessors --
  
  private $u(): InstanceType<typeof Clock> {
    if (this.instances.has(Clock)) return this.instances.get(Clock) as InstanceType<typeof Clock>;
    const instance = this.$O();
    this.instances.set(Clock, instance);
    return instance;
  }
  
  private $a(): InstanceType<typeof Clock> {
    const __neoValue = this.$u();
    this.notifyResolve(Clock, __neoValue);
    return __neoValue;
  }
  
  private $v(): InstanceType<typeof Report> {
    if (this.instances.has(Report)) return this.instances.get(Report) as InstanceType<typeof Report>;
    const instance = this.$P();
    this.instances.set(Report, instance);
    return instance;
  }
  
  private $b(): InstanceType<typeof Report> {
    const __neoValue = this.$v();
    this.notifyResolve(Report, __neoValue);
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

  private static __neoRootSets?: readonly [ReadonlySet<unknown>, ReadonlySet<unknown>];

  private static __neoReadRootSets(): readonly [ReadonlySet<unknown>, ReadonlySet<unknown>] {
    let __neoSets = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoRootSets;
    if (__neoSets === undefined) {
      const __neoSingle = new Set<unknown>();
      const __neoMulti = new Set<unknown>();
      __neoSingle.add(Report);
      __neoSingle.add("Report_f3e69b5c");
      __neoSets = [__neoSingle, __neoMulti];
      if (!__neoSingle.has(undefined) && !__neoMulti.has(undefined)) NeoContainer_00fbdbc2281318c4bbe6b20f.__neoRootSets = __neoSets;
    }
    return __neoSets;
  }

  private _assertRoot(token: unknown, all: boolean): void {
    if ((all ? this._multiRoots : this._singleRoots).has(token)) return;
    const error = new Error('NEO_ROOT_NOT_EXPORTED: [' + this.name + '] token is not an exported root') as Error & { code: string };
    error.code = 'NEO_ROOT_NOT_EXPORTED';
    throw error;
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Clock_d614bff7", Clock, "Report_f3e69b5c", Report];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_00fbdbc2281318c4bbe6b20f.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_00fbdbc2281318c4bbe6b20f {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_00fbdbc2281318c4bbe6b20f(this.name);
  }

  public override<T>(token: __NeoToken_00fbdbc2281318c4bbe6b20f<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_00fbdbc2281318c4bbe6b20f<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_00fbdbc2281318c4bbe6b20f<E>): Promise<void>;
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

  public resolve<T>(token: __NeoToken_00fbdbc2281318c4bbe6b20f<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._assertRoot(token, false);
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Report) return this.$b();
    const __neoPrimary = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoKey(token);
    if (__neoPrimary !== undefined) return this.resolve(__neoPrimary);
    throw new NeoServiceNotFoundError_00fbdbc2281318c4bbe6b20f(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_00fbdbc2281318c4bbe6b20f<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._assertRoot(token, true);
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    return [];
  }

  public resolveMany<const T extends readonly __NeoToken_00fbdbc2281318c4bbe6b20f<unknown>[]>(tokens: T): __NeoValues_00fbdbc2281318c4bbe6b20f<T>;
  public resolveMany(tokens: readonly __NeoToken_00fbdbc2281318c4bbe6b20f<unknown>[]): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_00fbdbc2281318c4bbe6b20fAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_00fbdbc2281318c4bbe6b20f extends NeoContainer_00fbdbc2281318c4bbe6b20fAsyncDisposal {}

export const report = /* @__PURE__ */ new (NeoContainer_00fbdbc2281318c4bbe6b20f.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_00fbdbc2281318c4bbe6b20f))("GoldenClosedMode");
