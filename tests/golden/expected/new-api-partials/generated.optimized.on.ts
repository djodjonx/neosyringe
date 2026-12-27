
import * as Import_0 from '../../sources/new-api-partials/partials.ts';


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
  
  private _get_ILogger_54f51355(): InstanceType<typeof Import_0.ConsoleLogger> {
    let __neoValue: InstanceType<typeof Import_0.ConsoleLogger> = this.instances.get("ILogger_54f51355") as InstanceType<typeof Import_0.ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.ConsoleLogger();
      this.instances.set("ILogger_54f51355", __neoValue);
    }
    this.notifyResolve("ILogger_54f51355", __neoValue);
    return __neoValue;
  }
  
  private _get_OrderService_6912333f(): InstanceType<typeof Import_0.OrderService> {
    let __neoValue: InstanceType<typeof Import_0.OrderService> = this.instances.get(Import_0.OrderService) as InstanceType<typeof Import_0.OrderService>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.OrderService(this._get_ILogger_54f51355());
      this.instances.set(Import_0.OrderService, __neoValue);
    }
    this.notifyResolve(Import_0.OrderService, __neoValue);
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
      const __neoList: unknown[] = ["OrderService_6912333f", Import_0.OrderService];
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
    
    
    if (token === "ILogger_54f51355") return this._get_ILogger_54f51355();
    if (token === Import_0.OrderService) return this._get_OrderService_6912333f();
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
    return ["ILogger_54f51355","OrderService_6912333f"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"ILogger_54f51355","dependencies":[]},{"token":"OrderService_6912333f","dependencies":["ILogger_54f51355"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}

// -- Container Instance --
export const container = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("PartialsApp");


import * as Import_0 from '../../sources/new-api-partials/partials.ts';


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
  
  private _get_ICache_5170c850(): InstanceType<typeof Import_0.MemoryCache> {
    let __neoValue: InstanceType<typeof Import_0.MemoryCache> = this.instances.get("ICache_5170c850") as InstanceType<typeof Import_0.MemoryCache>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.MemoryCache();
      this.instances.set("ICache_5170c850", __neoValue);
    }
    this.notifyResolve("ICache_5170c850", __neoValue);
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
    
    
    if (token === "ICache_5170c850") return this._get_ICache_5170c850();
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
    return ["ICache_5170c850"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"ICache_5170c850","dependencies":[]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}

// -- Container Instance --
export const sharedKernel = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("SharedKernel");


import * as Import_0 from '../../sources/new-api-partials/partials.ts';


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

type NeoLegacyParent = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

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
  
  private _get_Login_51cd54d5(): InstanceType<typeof Import_0.Login> {
    let __neoValue: InstanceType<typeof Import_0.Login> = this.instances.get(Import_0.Login) as InstanceType<typeof Import_0.Login>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof Import_0.Login>[0]>("ICache_5170c850"); const __neoBuilt = new Import_0.Login(__neoArg0); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(Import_0.Login, __neoValue);
    }
    this.notifyResolve(Import_0.Login, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent[],
    private name: string = 'NeoContainer'
  ) {}

  private _touchClosed(mark: boolean): boolean {
    if (mark) this._closed = true;
    return this._closed;
  }

  private _assertParents(): void {
    if (!this.legacy) return;
    for (const legacyContainer of this.legacy) {
      if (legacyContainer && (legacyContainer as { _closed?: boolean; name?: string })._closed) {
        throw this._neoFail('NEO_SCOPE_PARENT_DESTROYED', 'parent is destroyed: ' + (legacyContainer as { _closed?: boolean; name?: string }).name);
      }
    }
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
      const __neoList: unknown[] = ["Login_51cd54d5", Import_0.Login];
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
    return new NeoContainer(this.legacy, this.name);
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
    this._assertParents();
    
    
    if (token === Import_0.Login) return this._get_Login_51cd54d5();
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    if (this.legacy) {
        for (const legacyContainer of this.legacy) {
            try {
                if (legacyContainer.resolve) {
                    const legacyResult = legacyContainer.resolve(token);
                    this._neoBorrow(legacyResult);
                    this.notifyResolve(token, legacyResult);
                    return legacyResult;
                }
            } catch (e) {
                if (!(e instanceof Error && e.name === 'NeoServiceNotFoundError')) throw e;
            }
        }
    }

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

  private _neoCtorArg<T>(token: unknown): T;
  private _neoCtorArg(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (this.legacy) {
        for (const legacyContainer of this.legacy) {
            try {
                if (legacyContainer.resolve) {
                    const legacyResult = legacyContainer.resolve(token);
                    this.notifyResolve(token, legacyResult);
                    return legacyResult;
                }
            } catch (e) {
                if (!(e instanceof Error && e.name === 'NeoServiceNotFoundError')) throw e;
            }
        }
    }

    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
  public resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveAllInternal(__neoPrimary);
    if (this.legacy) {
      for (const __neoLegacy of this.legacy) {
        if (typeof __neoLegacy?.resolveAll === 'function') {
          const __neoListed = __neoLegacy.resolveAll(token);
          if (Array.isArray(__neoListed)) { for (const __neoItem of __neoListed) this._neoBorrow(__neoItem); for (const __neoItem of __neoListed) this.notifyResolve(token, __neoItem); return __neoListed.slice(); }
        }
      }
    }
    return [];
  }

  // For debugging/inspection — token IDs are stripped by DCE in production
  public get _graph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return ["Login_51cd54d5"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"Login_51cd54d5","dependencies":["ICache_5170c850"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}

// -- Container Instance --
export const appContainer = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))([sharedKernel], "AppContainer");
