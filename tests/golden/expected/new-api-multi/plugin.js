import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region services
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

interface Plugin {
  name(): string;
}

class AuthPlugin implements Plugin {
  name(): string {
    return 'auth';
  }
}

class LogPlugin implements Plugin {
  name(): string {
    return 'log';
  }
}

class MetricsPlugin implements Plugin {
  name(): string {
    return 'metrics';
  }
}

const plugin = "Plugin_b5800c84";
// #endregion services

// #region container
// One token, three contributions, in registration order.




type __NeoToken_376bacfa13e3b339dc994657<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_376bacfa13e3b339dc994657<T extends readonly __NeoToken_376bacfa13e3b339dc994657<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_376bacfa13e3b339dc994657<infer V> ? V : never;
};
type __NeoOverrideEntry_376bacfa13e3b339dc994657 = readonly [__NeoToken_376bacfa13e3b339dc994657<unknown>, () => unknown];
type __NeoOverrideInvalid_376bacfa13e3b339dc994657<E> = E extends __NeoOverrideEntry_376bacfa13e3b339dc994657
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_376bacfa13e3b339dc994657<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_376bacfa13e3b339dc994657<E extends readonly __NeoOverrideEntry_376bacfa13e3b339dc994657[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_376bacfa13e3b339dc994657<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_376bacfa13e3b339dc994657 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_376bacfa13e3b339dc994657 {
  static __neoInstalled?: typeof NeoContainer_376bacfa13e3b339dc994657;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_376bacfa13e3b339dc994657.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_376bacfa13e3b339dc994657.__neoNoListeners;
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
  
  private $O(): InstanceType<typeof AuthPlugin> {
    return new AuthPlugin();
  }
  
  private $P(): InstanceType<typeof LogPlugin> {
    return new LogPlugin();
  }
  
  private $Q(): InstanceType<typeof MetricsPlugin> {
    return new MetricsPlugin();
  }

  // -- Accessors --
  
  private $u(): InstanceType<typeof AuthPlugin> {
    const k = "sources/new-api-multi/multi.ts:615#0";
    if (this.instances.has(k)) return this.instances.get(k) as InstanceType<typeof AuthPlugin>;
    const inst = this.$O();
    this.instances.set(k, inst);
    return inst;
  }
  
  private $v(): InstanceType<typeof LogPlugin> {
    const k = "sources/new-api-multi/multi.ts:673#1";
    if (this.instances.has(k)) return this.instances.get(k) as InstanceType<typeof LogPlugin>;
    const inst = this.$P();
    this.instances.set(k, inst);
    return inst;
  }
  
  private $w(): InstanceType<typeof MetricsPlugin> {
    const k = "sources/new-api-multi/multi.ts:730#2";
    if (this.instances.has(k)) return this.instances.get(k) as InstanceType<typeof MetricsPlugin>;
    const inst = this.$Q();
    this.instances.set(k, inst);
    return inst;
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

  public createScope(): NeoContainer_376bacfa13e3b339dc994657 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_376bacfa13e3b339dc994657(this.name);
  }

  public override<T>(token: __NeoToken_376bacfa13e3b339dc994657<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_376bacfa13e3b339dc994657<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_376bacfa13e3b339dc994657<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_376bacfa13e3b339dc994657.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_376bacfa13e3b339dc994657<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    if (token === "Plugin_b5800c84") { const __neoMulti = new Error('NEO_MULTI_REQUIRES_RESOLVE_ALL: [' + this.name + '] use resolveAll') as Error & { code: string }; __neoMulti.code = 'NEO_MULTI_REQUIRES_RESOLVE_ALL'; throw __neoMulti; }
    
    
    throw new NeoServiceNotFoundError_376bacfa13e3b339dc994657(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_376bacfa13e3b339dc994657<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_376bacfa13e3b339dc994657<unknown>[]>(tokens: T): __NeoValues_376bacfa13e3b339dc994657<T>;
  public resolveMany(tokens: readonly __NeoToken_376bacfa13e3b339dc994657<unknown>[]): unknown[] {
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
    if (token === "Plugin_b5800c84") { const __neoAll = [this.$u(), this.$v(), this.$w()]; for (const __neoNoted of __neoAll) this.notifyResolve(token, __neoNoted); return __neoAll.slice(); }
    return [];
  }

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_376bacfa13e3b339dc994657AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_376bacfa13e3b339dc994657 extends NeoContainer_376bacfa13e3b339dc994657AsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_376bacfa13e3b339dc994657.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_376bacfa13e3b339dc994657))("PluginApp");
// #endregion container

export async function run() {
  // #region resolve-all
  // `resolveAll` answers every contribution, in order. `resolve(plugin)` is `NEO_MULTI_REQUIRES_RESOLVE_ALL`.
  const plugins = container.resolveAll(plugin);
  // #endregion resolve-all
  const names = plugins.map((item) => item.name());
  await container.destroy();
  return names;
}
