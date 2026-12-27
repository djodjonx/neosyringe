import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region container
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

class Logger {
  readonly kind = 'logger';
}

class RequestContext {
  readonly kind = 'context';
}





type __NeoToken_9584d00a4387f433d897b13c<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_9584d00a4387f433d897b13c<T extends readonly __NeoToken_9584d00a4387f433d897b13c<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_9584d00a4387f433d897b13c<infer V> ? V : never;
};
type __NeoOverrideEntry_9584d00a4387f433d897b13c = readonly [__NeoToken_9584d00a4387f433d897b13c<unknown>, () => unknown];
type __NeoOverrideInvalid_9584d00a4387f433d897b13c<E> = E extends __NeoOverrideEntry_9584d00a4387f433d897b13c
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_9584d00a4387f433d897b13c<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_9584d00a4387f433d897b13c<E extends readonly __NeoOverrideEntry_9584d00a4387f433d897b13c[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_9584d00a4387f433d897b13c<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_9584d00a4387f433d897b13c extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_9584d00a4387f433d897b13c {
  static __neoInstalled?: typeof NeoContainer_9584d00a4387f433d897b13c;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_9584d00a4387f433d897b13c.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_9584d00a4387f433d897b13c.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof Logger> {
    let __neoValue: InstanceType<typeof Logger> = this.instances.get(Logger) as InstanceType<typeof Logger>;
    if (__neoValue === undefined) {
      __neoValue = new Logger();
      this.instances.set(Logger, __neoValue);
    }
    this.notifyResolve(Logger, __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof RequestContext> {
    const __neoValue: InstanceType<typeof RequestContext> = new RequestContext();
    this.notifyResolve(RequestContext, __neoValue);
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
    let __neoKeys = NeoContainer_9584d00a4387f433d897b13c.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Logger_f43d1747", Logger, "RequestContext_ea41dad7", RequestContext];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_9584d00a4387f433d897b13c.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_9584d00a4387f433d897b13c {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_9584d00a4387f433d897b13c(this.name);
  }

  public override<T>(token: __NeoToken_9584d00a4387f433d897b13c<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_9584d00a4387f433d897b13c<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_9584d00a4387f433d897b13c<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_9584d00a4387f433d897b13c.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_9584d00a4387f433d897b13c<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Logger) return this.$a();
    if (token === RequestContext) return this.$b();
    const __neoPrimary = NeoContainer_9584d00a4387f433d897b13c.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_9584d00a4387f433d897b13c(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_9584d00a4387f433d897b13c<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_9584d00a4387f433d897b13c<unknown>[]>(tokens: T): __NeoValues_9584d00a4387f433d897b13c<T>;
  public resolveMany(tokens: readonly __NeoToken_9584d00a4387f433d897b13c<unknown>[]): unknown[] {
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
type NeoContainer_9584d00a4387f433d897b13cAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_9584d00a4387f433d897b13c extends NeoContainer_9584d00a4387f433d897b13cAsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_9584d00a4387f433d897b13c.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_9584d00a4387f433d897b13c))("LifecycleApp");
// #endregion container

export function run() {
  // #region resolve
  const sameLogger = container.resolve(Logger) === container.resolve(Logger);
  const sameContext = container.resolve(RequestContext) === container.resolve(RequestContext);
  // #endregion resolve
  return `logger shared: ${sameLogger}; context shared: ${sameContext}`;
}
