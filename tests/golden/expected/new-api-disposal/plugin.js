/// <reference lib="esnext.disposable" />
import { defineBuilderConfig } from '@djodjonx/neosyringe';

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

const closed: string[] = [];

class Connection {
  readonly name = 'connection';

  dispose(): void {
    closed.push(this.name);
  }
}

class Repo {
  readonly name = 'repo';

  constructor(readonly connection: Connection) {}

  async dispose(): Promise<void> {
    closed.push(this.name);
  }
}
// #endregion services

// #region container
// The container owns what it builds. `destroy()` calls `dispose()` once per instance, in the reverse order of construction.




type __NeoToken_a62cf012b42c0eeb4214296a<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_a62cf012b42c0eeb4214296a<T extends readonly __NeoToken_a62cf012b42c0eeb4214296a<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_a62cf012b42c0eeb4214296a<infer V> ? V : never;
};
type __NeoOverrideEntry_a62cf012b42c0eeb4214296a = readonly [__NeoToken_a62cf012b42c0eeb4214296a<unknown>, () => unknown];
type __NeoOverrideInvalid_a62cf012b42c0eeb4214296a<E> = E extends __NeoOverrideEntry_a62cf012b42c0eeb4214296a
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_a62cf012b42c0eeb4214296a<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_a62cf012b42c0eeb4214296a<E extends readonly __NeoOverrideEntry_a62cf012b42c0eeb4214296a[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_a62cf012b42c0eeb4214296a<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_a62cf012b42c0eeb4214296a extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_a62cf012b42c0eeb4214296a {
  static __neoInstalled?: typeof NeoContainer_a62cf012b42c0eeb4214296a;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_a62cf012b42c0eeb4214296a.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_a62cf012b42c0eeb4214296a.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof Connection> {
    let __neoValue: InstanceType<typeof Connection> = this.instances.get(Connection) as InstanceType<typeof Connection>;
    if (__neoValue === undefined) {
      __neoValue = new Connection();
      this.instances.set(Connection, __neoValue);
    }
    this.notifyResolve(Connection, __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof Repo> {
    let __neoValue: InstanceType<typeof Repo> = this.instances.get(Repo) as InstanceType<typeof Repo>;
    if (__neoValue === undefined) {
      __neoValue = new Repo(this.$a());
      this.instances.set(Repo, __neoValue);
    }
    this.notifyResolve(Repo, __neoValue);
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
    let __neoKeys = NeoContainer_a62cf012b42c0eeb4214296a.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Connection_abdfd893", Connection, "Repo_424e4058", Repo];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_a62cf012b42c0eeb4214296a.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_a62cf012b42c0eeb4214296a {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_a62cf012b42c0eeb4214296a(this.name);
  }

  public override<T>(token: __NeoToken_a62cf012b42c0eeb4214296a<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_a62cf012b42c0eeb4214296a<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_a62cf012b42c0eeb4214296a<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_a62cf012b42c0eeb4214296a.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_a62cf012b42c0eeb4214296a<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Connection) return this.$a();
    if (token === Repo) return this.$b();
    const __neoPrimary = NeoContainer_a62cf012b42c0eeb4214296a.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_a62cf012b42c0eeb4214296a(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = Repo, __neoSeen); if (__neoG !== __neoSeen) { const __neoInst = __neoG as { dispose(): unknown }; const __neoResult = __neoInst.dispose(); __neoLate = this._neoLateEnd(__neoResult, __neoErrors, __neoLost, __neoK); } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = Connection, __neoSeen); if (__neoG !== __neoSeen) { const __neoInst = __neoG as { dispose(): unknown }; const __neoResult = __neoInst.dispose(); __neoLate = this._neoLateEnd(__neoResult, __neoErrors, __neoLost, __neoK); } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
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

  private _neoLateEnd(__neoResult: unknown, __neoErrors: unknown[], __neoLost: unknown[], __neoKey: unknown): Promise<unknown> | undefined {
    if (!(__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function')) return undefined;
    return Promise.resolve(__neoResult).then(undefined, (__neoDisposeError: unknown) => { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); });
  }

  public resolveAll<T>(token: __NeoToken_a62cf012b42c0eeb4214296a<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_a62cf012b42c0eeb4214296a<unknown>[]>(tokens: T): __NeoValues_a62cf012b42c0eeb4214296a<T>;
  public resolveMany(tokens: readonly __NeoToken_a62cf012b42c0eeb4214296a<unknown>[]): unknown[] {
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
type NeoContainer_a62cf012b42c0eeb4214296aAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_a62cf012b42c0eeb4214296a extends NeoContainer_a62cf012b42c0eeb4214296aAsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_a62cf012b42c0eeb4214296a.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_a62cf012b42c0eeb4214296a))("DisposalApp");
// #endregion container

// #region using
async function handle(): Promise<void> {
  await using scope = container.createScope();
  scope.resolve(Repo);
} // `scope.destroy()` ran here: the repo closed, then the connection
// #endregion using

export async function run() {
  await handle();
  const afterUsing = [...closed];
  closed.length = 0;

  // #region destroy
  const scope = container.createScope();
  scope.resolve(Repo);
  await scope.destroy();
  const afterFirstDestroy = [...closed];
  await scope.destroy();
  // #endregion destroy

  await container.destroy();
  return { afterUsing, afterFirstDestroy, afterSecondDestroy: [...closed] };
}
