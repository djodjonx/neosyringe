import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region value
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

interface AppConfig {
  apiUrl: string;
  debug: boolean;
}

const config = "AppConfig_9ca3081c";



const __neoCapture_Container_2e77419d_0: AppConfig = { apiUrl: 'http://localhost', debug: false };

type __NeoToken_c5a2e9c5cbb083c34086b4f4<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_c5a2e9c5cbb083c34086b4f4<T extends readonly __NeoToken_c5a2e9c5cbb083c34086b4f4<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_c5a2e9c5cbb083c34086b4f4<infer V> ? V : never;
};
type __NeoOverrideEntry_c5a2e9c5cbb083c34086b4f4 = readonly [__NeoToken_c5a2e9c5cbb083c34086b4f4<unknown>, () => unknown];
type __NeoOverrideInvalid_c5a2e9c5cbb083c34086b4f4<E> = E extends __NeoOverrideEntry_c5a2e9c5cbb083c34086b4f4
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_c5a2e9c5cbb083c34086b4f4<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_c5a2e9c5cbb083c34086b4f4<E extends readonly __NeoOverrideEntry_c5a2e9c5cbb083c34086b4f4[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_c5a2e9c5cbb083c34086b4f4<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_c5a2e9c5cbb083c34086b4f4 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_c5a2e9c5cbb083c34086b4f4 {
  static __neoInstalled?: typeof NeoContainer_c5a2e9c5cbb083c34086b4f4;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_c5a2e9c5cbb083c34086b4f4.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_c5a2e9c5cbb083c34086b4f4.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = new WeakSet<object>(((__neoSeeds: readonly unknown[]) => __neoSeeds.filter((__neoHeld): __neoHeld is object => (typeof __neoHeld === 'object' && __neoHeld !== null) || typeof __neoHeld === 'function'))([__neoCapture_Container_2e77419d_0]));
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  
  private $O(): AppConfig {
    return __neoCapture_Container_2e77419d_0;
  }

  // -- Accessors --
  
  private $a(): AppConfig {
    let __neoValue: AppConfig;
    if (this.instances.has("AppConfig_9ca3081c")) __neoValue = this.instances.get("AppConfig_9ca3081c") as AppConfig;
    else {
      __neoValue = this.$O();
      this.instances.set("AppConfig_9ca3081c", __neoValue); this._neoBorrow(__neoValue);
    }
    this.notifyResolve("AppConfig_9ca3081c", __neoValue);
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

  public createScope(): NeoContainer_c5a2e9c5cbb083c34086b4f4 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_c5a2e9c5cbb083c34086b4f4(this.name);
  }

  public override<T>(token: __NeoToken_c5a2e9c5cbb083c34086b4f4<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_c5a2e9c5cbb083c34086b4f4<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_c5a2e9c5cbb083c34086b4f4<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_c5a2e9c5cbb083c34086b4f4.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_c5a2e9c5cbb083c34086b4f4<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "AppConfig_9ca3081c") return this.$a();
    throw new NeoServiceNotFoundError_c5a2e9c5cbb083c34086b4f4(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_c5a2e9c5cbb083c34086b4f4<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_c5a2e9c5cbb083c34086b4f4<unknown>[]>(tokens: T): __NeoValues_c5a2e9c5cbb083c34086b4f4<T>;
  public resolveMany(tokens: readonly __NeoToken_c5a2e9c5cbb083c34086b4f4<unknown>[]): unknown[] {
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
type NeoContainer_c5a2e9c5cbb083c34086b4f4AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_c5a2e9c5cbb083c34086b4f4 extends NeoContainer_c5a2e9c5cbb083c34086b4f4AsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_c5a2e9c5cbb083c34086b4f4.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_c5a2e9c5cbb083c34086b4f4))("ValueApp");
// #endregion value

export function run(): string {
  // #region resolve
  const first = container.resolve(config);
  const second = container.resolve(config);
  // #endregion resolve
  return first === second ? first.apiUrl : 'copied';
}
