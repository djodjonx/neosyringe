
import * as Import_0 from '../../sources/nuxt-app-di-container/domain/user/services/UserService.ts';
import * as Import_1 from '../../sources/nuxt-app-di-container/domain/product/services/ProductService.ts';
import * as Import_2 from '../../sources/nuxt-app-di-container/infrastructure/services/ConsoleLogger.ts';
import * as Import_3 from '../../sources/nuxt-app-di-container/infrastructure/services/InMemoryEventBus.ts';
import * as Import_4 from '../../sources/nuxt-app-di-container/infrastructure/repositories/InMemoryUserRepository.ts';
import * as Import_5 from '../../sources/nuxt-app-di-container/infrastructure/repositories/InMemoryProductRepository.ts';
import * as Import_6 from '../../sources/nuxt-app-di-container/shared-kernel/services/RequestContext.ts';
import * as Import_7 from '../../sources/nuxt-app-di-container/shared-kernel/services/OperationTracker.ts';


type __NeoToken<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues<T extends readonly __NeoToken<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken<infer V> ? V : never;
};
type __NeoOverrideEntry = readonly [__NeoToken<unknown>, () => unknown];
type __NeoOverrideInvalid<E> = E extends __NeoOverrideEntry
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard<E extends readonly __NeoOverrideEntry[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

function NeoContainerInstallAsyncDispose<T extends new (...args: never[]) => { destroy: () => Promise<void> }>(ctor: T): T {
  const key = (Symbol as SymbolConstructor & { asyncDispose?: symbol }).asyncDispose;
  if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
    Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value(this: { destroy: () => Promise<void> }): Promise<void> { return this.destroy(); } });
  }
  return ctor;
}

// -- Container --
class NeoContainer {
  static __neoInstalled?: typeof NeoContainer;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer.__neoNoListeners;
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
  
  private _get_ILogger_a9a566b9(): InstanceType<typeof Import_2.ConsoleLogger> {
    let __neoValue: InstanceType<typeof Import_2.ConsoleLogger> = this.instances.get("ILogger_a9a566b9") as InstanceType<typeof Import_2.ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new Import_2.ConsoleLogger();
      this.instances.set("ILogger_a9a566b9", __neoValue);
    }
    this.notifyResolve("ILogger_a9a566b9", __neoValue);
    return __neoValue;
  }
  
  private _get_IEventBus_9a36c1c1(): InstanceType<typeof Import_3.InMemoryEventBus> {
    let __neoValue: InstanceType<typeof Import_3.InMemoryEventBus> = this.instances.get("IEventBus_9a36c1c1") as InstanceType<typeof Import_3.InMemoryEventBus>;
    if (__neoValue === undefined) {
      __neoValue = new Import_3.InMemoryEventBus(this._get_ILogger_a9a566b9());
      this.instances.set("IEventBus_9a36c1c1", __neoValue);
    }
    this.notifyResolve("IEventBus_9a36c1c1", __neoValue);
    return __neoValue;
  }
  
  private _get_IUserRepository_d853f2dc(): InstanceType<typeof Import_4.InMemoryUserRepository> {
    let __neoValue: InstanceType<typeof Import_4.InMemoryUserRepository> = this.instances.get("IUserRepository_d853f2dc") as InstanceType<typeof Import_4.InMemoryUserRepository>;
    if (__neoValue === undefined) {
      __neoValue = new Import_4.InMemoryUserRepository();
      this.instances.set("IUserRepository_d853f2dc", __neoValue);
    }
    this.notifyResolve("IUserRepository_d853f2dc", __neoValue);
    return __neoValue;
  }
  
  private _get_UserService_93edaaa2(): InstanceType<typeof Import_0.UserService> {
    let __neoValue: InstanceType<typeof Import_0.UserService> = this.instances.get(Import_0.UserService) as InstanceType<typeof Import_0.UserService>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.UserService(this._get_IUserRepository_d853f2dc(), this._get_ILogger_a9a566b9(), this._get_IEventBus_9a36c1c1());
      this.instances.set(Import_0.UserService, __neoValue);
    }
    this.notifyResolve(Import_0.UserService, __neoValue);
    return __neoValue;
  }
  
  private _get_IProductRepository_ea157f44(): InstanceType<typeof Import_5.InMemoryProductRepository> {
    let __neoValue: InstanceType<typeof Import_5.InMemoryProductRepository> = this.instances.get("IProductRepository_ea157f44") as InstanceType<typeof Import_5.InMemoryProductRepository>;
    if (__neoValue === undefined) {
      __neoValue = new Import_5.InMemoryProductRepository();
      this.instances.set("IProductRepository_ea157f44", __neoValue);
    }
    this.notifyResolve("IProductRepository_ea157f44", __neoValue);
    return __neoValue;
  }
  
  private _get_ProductService_8a6f4717(): InstanceType<typeof Import_1.ProductService> {
    let __neoValue: InstanceType<typeof Import_1.ProductService> = this.instances.get(Import_1.ProductService) as InstanceType<typeof Import_1.ProductService>;
    if (__neoValue === undefined) {
      __neoValue = new Import_1.ProductService(this._get_IProductRepository_ea157f44(), this._get_ILogger_a9a566b9());
      this.instances.set(Import_1.ProductService, __neoValue);
    }
    this.notifyResolve(Import_1.ProductService, __neoValue);
    return __neoValue;
  }
  
  private _get_IRequestContext_db6325a4(): InstanceType<typeof Import_6.RequestContext> {
    const __neoValue: InstanceType<typeof Import_6.RequestContext> = new Import_6.RequestContext();
    this.notifyResolve("IRequestContext_db6325a4", __neoValue);
    return __neoValue;
  }
  
  private _get_IOperationTracker_a427de83(): InstanceType<typeof Import_7.OperationTracker> {
    const __neoValue: InstanceType<typeof Import_7.OperationTracker> = new Import_7.OperationTracker(this._get_ILogger_a9a566b9());
    this.notifyResolve("IOperationTracker_a427de83", __neoValue);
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
    let __neoKeys = NeoContainer.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["UserService_93edaaa2", Import_0.UserService, "ProductService_8a6f4717", Import_1.ProductService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer(this.name);
  }

  public override<T>(token: __NeoToken<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "ILogger_a9a566b9") return this._get_ILogger_a9a566b9();
    if (token === "IEventBus_9a36c1c1") return this._get_IEventBus_9a36c1c1();
    if (token === "IUserRepository_d853f2dc") return this._get_IUserRepository_d853f2dc();
    if (token === Import_0.UserService) return this._get_UserService_93edaaa2();
    if (token === "IProductRepository_ea157f44") return this._get_IProductRepository_ea157f44();
    if (token === Import_1.ProductService) return this._get_ProductService_8a6f4717();
    if (token === "IRequestContext_db6325a4") return this._get_IRequestContext_db6325a4();
    if (token === "IOperationTracker_a427de83") return this._get_IOperationTracker_a427de83();
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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

  public resolveAll<T>(token: __NeoToken<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
  public resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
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

  // For debugging/inspection — token IDs are stripped by DCE in production
  public get _graph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return ["ILogger_a9a566b9","IEventBus_9a36c1c1","IUserRepository_d853f2dc","UserService_93edaaa2","IProductRepository_ea157f44","ProductService_8a6f4717","IRequestContext_db6325a4","IOperationTracker_a427de83"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"ILogger_a9a566b9","dependencies":[]},{"token":"IEventBus_9a36c1c1","dependencies":["ILogger_a9a566b9"]},{"token":"IUserRepository_d853f2dc","dependencies":[]},{"token":"UserService_93edaaa2","dependencies":["IUserRepository_d853f2dc","ILogger_a9a566b9","IEventBus_9a36c1c1"]},{"token":"IProductRepository_ea157f44","dependencies":[]},{"token":"ProductService_8a6f4717","dependencies":["IProductRepository_ea157f44","ILogger_a9a566b9"]},{"token":"IRequestContext_db6325a4","dependencies":[]},{"token":"IOperationTracker_a427de83","dependencies":["ILogger_a9a566b9"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}

// -- Container Instance --
export const appContainer = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("AppContainer");
