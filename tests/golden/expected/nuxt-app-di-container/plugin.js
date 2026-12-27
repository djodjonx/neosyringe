/**
 * Main Application Container
 *
 * Single container with all services for the application.
 * NeoSyringe transforms this file at build time.
 *
 * Lifecycle modes:
 * - singleton (default): One instance shared across the app
 * - transient: New instance created on every resolve()
 */
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// Shared Kernel interfaces
import type { ILogger, IEventBus } from '../shared-kernel/interfaces';
import { ConsoleLogger, InMemoryEventBus } from '../infrastructure/services';

// Shared Kernel services (transient examples)
import type { IRequestContext, IOperationTracker } from '../shared-kernel/services';
import { RequestContext, OperationTracker } from '../shared-kernel/services';

// User domain
import type { IUserRepository } from '../domain/user/repositories';
import { UserService } from '../domain/user/services';
import { InMemoryUserRepository } from '../infrastructure/repositories';

// Product domain
import type { IProductRepository } from '../domain/product/repositories';
import { ProductService } from '../domain/product/services';
import { InMemoryProductRepository } from '../infrastructure/repositories';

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

export const TOKENS = {
  IRequestContext: "IRequestContext_db6325a4",
  IOperationTracker: "IOperationTracker_a427de83",
}
/**
 * Application container with all services registered.
 *
 * At build time, NeoSyringe replaces this with generated factory code.
 * The resolve() calls become direct instantiations - zero runtime overhead!
 */




type __NeoToken_0787056126fe12d103db8114<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_0787056126fe12d103db8114<T extends readonly __NeoToken_0787056126fe12d103db8114<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_0787056126fe12d103db8114<infer V> ? V : never;
};
type __NeoOverrideEntry_0787056126fe12d103db8114 = readonly [__NeoToken_0787056126fe12d103db8114<unknown>, () => unknown];
type __NeoOverrideInvalid_0787056126fe12d103db8114<E> = E extends __NeoOverrideEntry_0787056126fe12d103db8114
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_0787056126fe12d103db8114<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_0787056126fe12d103db8114<E extends readonly __NeoOverrideEntry_0787056126fe12d103db8114[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_0787056126fe12d103db8114<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_0787056126fe12d103db8114 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_0787056126fe12d103db8114 {
  static __neoInstalled?: typeof NeoContainer_0787056126fe12d103db8114;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_0787056126fe12d103db8114.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_0787056126fe12d103db8114.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof ConsoleLogger> {
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("ILogger_a9a566b9") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("ILogger_a9a566b9", __neoValue);
    }
    this.notifyResolve("ILogger_a9a566b9", __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof InMemoryEventBus> {
    let __neoValue: InstanceType<typeof InMemoryEventBus> = this.instances.get("IEventBus_9a36c1c1") as InstanceType<typeof InMemoryEventBus>;
    if (__neoValue === undefined) {
      __neoValue = new InMemoryEventBus(this.$a());
      this.instances.set("IEventBus_9a36c1c1", __neoValue);
    }
    this.notifyResolve("IEventBus_9a36c1c1", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof InMemoryUserRepository> {
    let __neoValue: InstanceType<typeof InMemoryUserRepository> = this.instances.get("IUserRepository_d853f2dc") as InstanceType<typeof InMemoryUserRepository>;
    if (__neoValue === undefined) {
      __neoValue = new InMemoryUserRepository();
      this.instances.set("IUserRepository_d853f2dc", __neoValue);
    }
    this.notifyResolve("IUserRepository_d853f2dc", __neoValue);
    return __neoValue;
  }
  
  private $e(): InstanceType<typeof UserService> {
    let __neoValue: InstanceType<typeof UserService> = this.instances.get(UserService) as InstanceType<typeof UserService>;
    if (__neoValue === undefined) {
      __neoValue = new UserService(this.$b(), this.$a(), this.$c());
      this.instances.set(UserService, __neoValue);
    }
    this.notifyResolve(UserService, __neoValue);
    return __neoValue;
  }
  
  private $d(): InstanceType<typeof InMemoryProductRepository> {
    let __neoValue: InstanceType<typeof InMemoryProductRepository> = this.instances.get("IProductRepository_ea157f44") as InstanceType<typeof InMemoryProductRepository>;
    if (__neoValue === undefined) {
      __neoValue = new InMemoryProductRepository();
      this.instances.set("IProductRepository_ea157f44", __neoValue);
    }
    this.notifyResolve("IProductRepository_ea157f44", __neoValue);
    return __neoValue;
  }
  
  private $f(): InstanceType<typeof ProductService> {
    let __neoValue: InstanceType<typeof ProductService> = this.instances.get(ProductService) as InstanceType<typeof ProductService>;
    if (__neoValue === undefined) {
      __neoValue = new ProductService(this.$d(), this.$a());
      this.instances.set(ProductService, __neoValue);
    }
    this.notifyResolve(ProductService, __neoValue);
    return __neoValue;
  }
  
  private $g(): InstanceType<typeof RequestContext> {
    const __neoValue: InstanceType<typeof RequestContext> = new RequestContext();
    this.notifyResolve("IRequestContext_db6325a4", __neoValue);
    return __neoValue;
  }
  
  private $h(): InstanceType<typeof OperationTracker> {
    const __neoValue: InstanceType<typeof OperationTracker> = new OperationTracker(this.$a());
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
    let __neoKeys = NeoContainer_0787056126fe12d103db8114.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["UserService_93edaaa2", UserService, "ProductService_8a6f4717", ProductService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_0787056126fe12d103db8114.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_0787056126fe12d103db8114 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_0787056126fe12d103db8114(this.name);
  }

  public override<T>(token: __NeoToken_0787056126fe12d103db8114<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_0787056126fe12d103db8114<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_0787056126fe12d103db8114<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_0787056126fe12d103db8114.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_0787056126fe12d103db8114<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "ILogger_a9a566b9") return this.$a();
    if (token === "IEventBus_9a36c1c1") return this.$c();
    if (token === "IUserRepository_d853f2dc") return this.$b();
    if (token === UserService) return this.$e();
    if (token === "IProductRepository_ea157f44") return this.$d();
    if (token === ProductService) return this.$f();
    if (token === "IRequestContext_db6325a4") return this.$g();
    if (token === "IOperationTracker_a427de83") return this.$h();
    const __neoPrimary = NeoContainer_0787056126fe12d103db8114.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_0787056126fe12d103db8114(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_0787056126fe12d103db8114<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_0787056126fe12d103db8114<unknown>[]>(tokens: T): __NeoValues_0787056126fe12d103db8114<T>;
  public resolveMany(tokens: readonly __NeoToken_0787056126fe12d103db8114<unknown>[]): unknown[] {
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
type NeoContainer_0787056126fe12d103db8114AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_0787056126fe12d103db8114 extends NeoContainer_0787056126fe12d103db8114AsyncDisposal {}

export const appContainer = /* @__PURE__ */ new (NeoContainer_0787056126fe12d103db8114.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_0787056126fe12d103db8114))("AppContainer");
// #endregion container
