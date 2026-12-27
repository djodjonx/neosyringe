import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region class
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

class UserRepository {
  findAll(): string[] {
    return ['ana', 'bob'];
  }
}

class UserService {
  constructor(private readonly repo: UserRepository) {}

  names(): string {
    return this.repo.findAll().join(', ');
  }
}





type __NeoToken_1164464610db646202598077<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_1164464610db646202598077<T extends readonly __NeoToken_1164464610db646202598077<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_1164464610db646202598077<infer V> ? V : never;
};
type __NeoOverrideEntry_1164464610db646202598077 = readonly [__NeoToken_1164464610db646202598077<unknown>, () => unknown];
type __NeoOverrideInvalid_1164464610db646202598077<E> = E extends __NeoOverrideEntry_1164464610db646202598077
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_1164464610db646202598077<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_1164464610db646202598077<E extends readonly __NeoOverrideEntry_1164464610db646202598077[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_1164464610db646202598077<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_1164464610db646202598077 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_1164464610db646202598077 {
  static __neoInstalled?: typeof NeoContainer_1164464610db646202598077;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_1164464610db646202598077.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_1164464610db646202598077.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof UserRepository> {
    let __neoValue: InstanceType<typeof UserRepository> = this.instances.get(UserRepository) as InstanceType<typeof UserRepository>;
    if (__neoValue === undefined) {
      __neoValue = new UserRepository();
      this.instances.set(UserRepository, __neoValue);
    }
    this.notifyResolve(UserRepository, __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof UserService> {
    let __neoValue: InstanceType<typeof UserService> = this.instances.get(UserService) as InstanceType<typeof UserService>;
    if (__neoValue === undefined) {
      __neoValue = new UserService(this.$a());
      this.instances.set(UserService, __neoValue);
    }
    this.notifyResolve(UserService, __neoValue);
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
    let __neoKeys = NeoContainer_1164464610db646202598077.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["UserRepository_5344dfb7", UserRepository, "UserService_5415f2f7", UserService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_1164464610db646202598077.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_1164464610db646202598077 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_1164464610db646202598077(this.name);
  }

  public override<T>(token: __NeoToken_1164464610db646202598077<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_1164464610db646202598077<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_1164464610db646202598077<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_1164464610db646202598077.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_1164464610db646202598077<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === UserRepository) return this.$a();
    if (token === UserService) return this.$b();
    const __neoPrimary = NeoContainer_1164464610db646202598077.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_1164464610db646202598077(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_1164464610db646202598077<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_1164464610db646202598077<unknown>[]>(tokens: T): __NeoValues_1164464610db646202598077<T>;
  public resolveMany(tokens: readonly __NeoToken_1164464610db646202598077<unknown>[]): unknown[] {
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
type NeoContainer_1164464610db646202598077AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_1164464610db646202598077 extends NeoContainer_1164464610db646202598077AsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_1164464610db646202598077.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_1164464610db646202598077))("ClassApp");
// #endregion class

// #region optional
class Greeter {
  constructor(private readonly telemetry?: { track(event: string): void }) {}

  greet(): string {
    this.telemetry?.track('greet');
    return this.telemetry === undefined ? 'no telemetry' : 'telemetry';
  }
}





type __NeoToken_d3b574f5784a167daa453a1b<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_d3b574f5784a167daa453a1b<T extends readonly __NeoToken_d3b574f5784a167daa453a1b<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_d3b574f5784a167daa453a1b<infer V> ? V : never;
};
type __NeoOverrideEntry_d3b574f5784a167daa453a1b = readonly [__NeoToken_d3b574f5784a167daa453a1b<unknown>, () => unknown];
type __NeoOverrideInvalid_d3b574f5784a167daa453a1b<E> = E extends __NeoOverrideEntry_d3b574f5784a167daa453a1b
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_d3b574f5784a167daa453a1b<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_d3b574f5784a167daa453a1b<E extends readonly __NeoOverrideEntry_d3b574f5784a167daa453a1b[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_d3b574f5784a167daa453a1b<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_d3b574f5784a167daa453a1b extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_d3b574f5784a167daa453a1b {
  static __neoInstalled?: typeof NeoContainer_d3b574f5784a167daa453a1b;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_d3b574f5784a167daa453a1b.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_d3b574f5784a167daa453a1b.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof Greeter> {
    let __neoValue: InstanceType<typeof Greeter> = this.instances.get(Greeter) as InstanceType<typeof Greeter>;
    if (__neoValue === undefined) {
      __neoValue = new Greeter(undefined);
      this.instances.set(Greeter, __neoValue);
    }
    this.notifyResolve(Greeter, __neoValue);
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
    let __neoKeys = NeoContainer_d3b574f5784a167daa453a1b.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Greeter_32636e0b", Greeter];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_d3b574f5784a167daa453a1b.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_d3b574f5784a167daa453a1b {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_d3b574f5784a167daa453a1b(this.name);
  }

  public override<T>(token: __NeoToken_d3b574f5784a167daa453a1b<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_d3b574f5784a167daa453a1b<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_d3b574f5784a167daa453a1b<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_d3b574f5784a167daa453a1b.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_d3b574f5784a167daa453a1b<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Greeter) return this.$a();
    const __neoPrimary = NeoContainer_d3b574f5784a167daa453a1b.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_d3b574f5784a167daa453a1b(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_d3b574f5784a167daa453a1b<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_d3b574f5784a167daa453a1b<unknown>[]>(tokens: T): __NeoValues_d3b574f5784a167daa453a1b<T>;
  public resolveMany(tokens: readonly __NeoToken_d3b574f5784a167daa453a1b<unknown>[]): unknown[] {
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
type NeoContainer_d3b574f5784a167daa453a1bAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_d3b574f5784a167daa453a1b extends NeoContainer_d3b574f5784a167daa453a1bAsyncDisposal {}

export const optional = /* @__PURE__ */ new (NeoContainer_d3b574f5784a167daa453a1b.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_d3b574f5784a167daa453a1b))("OptionalApp");
// #endregion optional

export function run(): string {
  // #region resolve
  const service = container.resolve(UserService);
  const names: string = service.names();
  // #endregion resolve
  return `${names}; ${optional.resolve(Greeter).greet()}`;
}
