
import * as Import_0 from '../../sources/nuxt-app-di-container/infrastructure/services/ConsoleLogger.ts';
import * as Import_1 from '../../sources/nuxt-app-di-container/infrastructure/services/InMemoryEventBus.ts';
import * as Import_2 from '../../sources/nuxt-app-di-container/infrastructure/repositories/InMemoryUserRepository.ts';
import * as Import_3 from '../../sources/nuxt-app-di-container/domain/user/services/UserService.ts';
import * as Import_4 from '../../sources/nuxt-app-di-container/infrastructure/repositories/InMemoryProductRepository.ts';
import * as Import_5 from '../../sources/nuxt-app-di-container/domain/product/services/ProductService.ts';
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

  // -- Factories --
  
  private create_ILogger_a9a566b9(): InstanceType<typeof Import_0.ConsoleLogger> {
    return new Import_0.ConsoleLogger();
  }
  
  private create_IEventBus_9a36c1c1(): InstanceType<typeof Import_1.InMemoryEventBus> {
    return new Import_1.InMemoryEventBus(this.resolve("ILogger_a9a566b9") as ConstructorParameters<typeof Import_1.InMemoryEventBus>[0]);
  }
  
  private create_IUserRepository_d853f2dc(): InstanceType<typeof Import_2.InMemoryUserRepository> {
    return new Import_2.InMemoryUserRepository();
  }
  
  private create_UserService_93edaaa2(): InstanceType<typeof Import_3.UserService> {
    return new Import_3.UserService(this.resolve("IUserRepository_d853f2dc") as ConstructorParameters<typeof Import_3.UserService>[0], this.resolve("ILogger_a9a566b9") as ConstructorParameters<typeof Import_3.UserService>[1], this.resolve("IEventBus_9a36c1c1") as ConstructorParameters<typeof Import_3.UserService>[2]);
  }
  
  private create_IProductRepository_ea157f44(): InstanceType<typeof Import_4.InMemoryProductRepository> {
    return new Import_4.InMemoryProductRepository();
  }
  
  private create_ProductService_8a6f4717(): InstanceType<typeof Import_5.ProductService> {
    return new Import_5.ProductService(this.resolve("IProductRepository_ea157f44") as ConstructorParameters<typeof Import_5.ProductService>[0], this.resolve("ILogger_a9a566b9") as ConstructorParameters<typeof Import_5.ProductService>[1]);
  }
  
  private create_IRequestContext_db6325a4(): InstanceType<typeof Import_6.RequestContext> {
    return new Import_6.RequestContext();
  }
  
  private create_IOperationTracker_a427de83(): InstanceType<typeof Import_7.OperationTracker> {
    return new Import_7.OperationTracker(this.resolve("ILogger_a9a566b9") as ConstructorParameters<typeof Import_7.OperationTracker>[0]);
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
      const __neoList: unknown[] = ["UserService_93edaaa2", Import_3.UserService, "ProductService_8a6f4717", Import_5.ProductService];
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
   * caught and ignored — a bug in an observability hook must never break the
   * actual resolution it's observing.
   */
  public on<K>(event: 'resolve', listener: (token: K, instance: unknown) => void): () => void;
  public on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void {
    this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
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
    
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    // 0. An overridden token always wins, even over a cached real instance.
    if (this.overrides.has(token)) {
      if (!this.instances.has(token)) {
        const __neoMock = this.overrides.get(token)!();
        this.instances.set(token, __neoMock);
        this._neoBorrow(__neoMock);
      }
      const overridden = this.instances.get(token);
      this.notifyResolve(token, overridden);
      return overridden;
    }

    // 1. Try to resolve locally (or create if singleton)
    const result = this.resolveLocal(token);
    // A stored undefined is a value. A missing token still falls through.
    if (result !== undefined || this.instances.has(token) || token === "IRequestContext_db6325a4" || token === "IOperationTracker_a427de83") {
      this.notifyResolve(token, result);
      return result;
    }
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this.resolve(__neoPrimary);

    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  /**
   * Formats a token for error messages: a class token becomes its declared
   * name (not its entire stringified source), and a string token has its
   * trailing content-hash suffix stripped (not the raw hashed id).
   */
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
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    return [];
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

  private resolveLocal(token: unknown): unknown {
    if (token === "ILogger_a9a566b9") { 
            if (!this.instances.has("ILogger_a9a566b9")) {
                const instance = this.create_ILogger_a9a566b9();
                this.instances.set("ILogger_a9a566b9", instance);
                return instance;
            }
            return this.instances.get("ILogger_a9a566b9");
           }
    if (token === "IEventBus_9a36c1c1") { 
            if (!this.instances.has("IEventBus_9a36c1c1")) {
                const instance = this.create_IEventBus_9a36c1c1();
                this.instances.set("IEventBus_9a36c1c1", instance);
                return instance;
            }
            return this.instances.get("IEventBus_9a36c1c1");
           }
    if (token === "IUserRepository_d853f2dc") { 
            if (!this.instances.has("IUserRepository_d853f2dc")) {
                const instance = this.create_IUserRepository_d853f2dc();
                this.instances.set("IUserRepository_d853f2dc", instance);
                return instance;
            }
            return this.instances.get("IUserRepository_d853f2dc");
           }
    if (token === Import_3.UserService) { 
            if (!this.instances.has(Import_3.UserService)) {
                const instance = this.create_UserService_93edaaa2();
                this.instances.set(Import_3.UserService, instance);
                return instance;
            }
            return this.instances.get(Import_3.UserService);
           }
    if (token === "IProductRepository_ea157f44") { 
            if (!this.instances.has("IProductRepository_ea157f44")) {
                const instance = this.create_IProductRepository_ea157f44();
                this.instances.set("IProductRepository_ea157f44", instance);
                return instance;
            }
            return this.instances.get("IProductRepository_ea157f44");
           }
    if (token === Import_5.ProductService) { 
            if (!this.instances.has(Import_5.ProductService)) {
                const instance = this.create_ProductService_8a6f4717();
                this.instances.set(Import_5.ProductService, instance);
                return instance;
            }
            return this.instances.get(Import_5.ProductService);
           }
    if (token === "IRequestContext_db6325a4") { return this.create_IRequestContext_db6325a4(); }
    if (token === "IOperationTracker_a427de83") { return this.create_IOperationTracker_a427de83(); }
    return undefined;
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
