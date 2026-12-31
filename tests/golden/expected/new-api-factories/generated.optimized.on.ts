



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
  
  private create_IConfig_819caac2(): unknown {
    const userFactory: () => unknown = () => ({ apiUrl: 'http://localhost', timeout: 5000 });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IConfig" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private _get_IConfig_819caac2(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("IConfig_819caac2")) __neoValue = this.instances.get("IConfig_819caac2");
    else {
      __neoValue = this.create_IConfig_819caac2();
      this.instances.set("IConfig_819caac2", __neoValue);
    }
    this.notifyResolve("IConfig_819caac2", __neoValue);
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

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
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
    
    
    if (token === "IConfig_819caac2") return this._get_IConfig_819caac2();
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "IConfig_819caac2", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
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
    return ["IConfig_819caac2"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"IConfig_819caac2","dependencies":[]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const arrow = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("FactoryArrow");


import * as Import_0 from '../../sources/new-api-factories/factories.ts';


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
  
  private create_IConfig_819caac2(): unknown {
    const userFactory: () => unknown = () => ({ apiUrl: 'http://localhost', timeout: 5000 });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IConfig" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private create_IHttpClient_966e9872(): unknown {
    const userFactory: (context: NeoContainerFactoryContext) => unknown = (context) => {
        const config = context.resolve(useInterface<IConfig>());
        const logger = context.resolve(useInterface<ILogger>());
        return new HttpClient(logger, config.apiUrl);
      };
    const __neoLease = NeoContainer.__neoLease(NeoContainer.__neoPolicy_create_IHttpClient_966e9872Get(), "IHttpClient", this, NeoContainer.__neoRead_create_IHttpClient_966e9872);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._get_IConfig_819caac2();
    this._get_ILogger_aa8ca248();
    const __neoResult = userFactory(__neoContext);
      __neoExpire();
      
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IHttpClient" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static __neoPolicy_create_IHttpClient_966e9872: ReturnType<typeof NeoContainer.__neoPolicyOf> | undefined;
  private static __neoPolicy_create_IHttpClient_966e9872Get(): ReturnType<typeof NeoContainer.__neoPolicyOf> {
    const __neoStored = NeoContainer.__neoPolicy_create_IHttpClient_966e9872;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IConfig_819caac2", "simple"], ["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = NeoContainer.__neoPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer.__neoPolicy_create_IHttpClient_966e9872 = __neoPolicy;
    return __neoPolicy;
  }
  private static __neoRead_create_IHttpClient_966e9872(host: NeoContainer, token: unknown, all: boolean): unknown {
    if (all) return [];
    if (token === "IConfig_819caac2") return host._get_IConfig_819caac2();
    return host._get_ILogger_aa8ca248();
  }

  // -- Accessors --
  
  private _get_ILogger_aa8ca248(): InstanceType<typeof Import_0.ConsoleLogger> {
    let __neoValue: InstanceType<typeof Import_0.ConsoleLogger> = this.instances.get("ILogger_aa8ca248") as InstanceType<typeof Import_0.ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.ConsoleLogger();
      this.instances.set("ILogger_aa8ca248", __neoValue);
    }
    this.notifyResolve("ILogger_aa8ca248", __neoValue);
    return __neoValue;
  }
  
  private _get_IConfig_819caac2(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("IConfig_819caac2")) __neoValue = this.instances.get("IConfig_819caac2");
    else {
      __neoValue = this.create_IConfig_819caac2();
      this.instances.set("IConfig_819caac2", __neoValue);
    }
    this.notifyResolve("IConfig_819caac2", __neoValue);
    return __neoValue;
  }
  
  private _get_IHttpClient_966e9872(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("IHttpClient_966e9872")) __neoValue = this.instances.get("IHttpClient_966e9872");
    else {
      __neoValue = this.create_IHttpClient_966e9872();
      this.instances.set("IHttpClient_966e9872", __neoValue);
    }
    this.notifyResolve("IHttpClient_966e9872", __neoValue);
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

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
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

  private static __neoPolicyOf(entries: ReadonlyArray<readonly [unknown, 'simple' | 'all']>): { readonly mode: (token: unknown) => 'simple' | 'all' | undefined } {
    const allowed = new Map<unknown, 'simple' | 'all'>();
    for (const [token, mode] of entries) allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token: unknown) => allowed.get(token) });
  }

  private static __neoLease(
    policy: ReturnType<typeof NeoContainer.__neoPolicyOf>,
    label: string,
    host: NeoContainer,
    read: (host: NeoContainer, token: unknown, all: boolean) => unknown,
  ): { readonly context: NeoContainerFactoryContext; readonly expire: () => void } {
    let expired = false;
    const fail = (code: string, detail: string): never => {
      const error = new Error(code + ': factory ' + label + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };
    const resolve = <T,>(token: __NeoToken<T>): T => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const mode = policy.mode(token);
      if (mode !== 'simple' && mode !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, false) as T;
    };
    const resolveAll = <T,>(token: __NeoToken<T>): T[] => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      if (policy.mode(token) !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, true) as T[];
    };
    function resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
    function resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const __neoTokens = [...tokens];
      const __neoValues: unknown[] = [];
      for (const __neoToken of __neoTokens) __neoValues.push(resolve(__neoToken));
      return __neoValues;
    }
    const readSignal = (): NeoContainerSignal => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      return host._neoSignal();
    };
    return {
      context: new NeoContainer.__neoContext(readSignal, resolve, resolveAll, resolveMany),
      expire: () => { expired = true; },
    };
  }

  private static readonly __neoContext = class {
    constructor(
      private readonly __neoRead: () => NeoContainerSignal,
      readonly resolve: NeoContainerFactoryContext['resolve'],
      readonly resolveAll: NeoContainerFactoryContext['resolveAll'],
      readonly resolveMany: NeoContainerFactoryContext['resolveMany'],
    ) {}

    get signal(): NeoContainerSignal {
      return this.__neoRead();
    }
  };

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
    
    
    if (token === "ILogger_aa8ca248") return this._get_ILogger_aa8ca248();
    if (token === "IConfig_819caac2") return this._get_IConfig_819caac2();
    if (token === "IHttpClient_966e9872") return this._get_IHttpClient_966e9872();
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = "IHttpClient_966e9872", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = "IConfig_819caac2", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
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
    return ["ILogger_aa8ca248","IConfig_819caac2","IHttpClient_966e9872"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"ILogger_aa8ca248","dependencies":[]},{"token":"IConfig_819caac2","dependencies":[]},{"token":"IHttpClient_966e9872","dependencies":["IConfig_819caac2","ILogger_aa8ca248"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const withDependencies = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("FactoryWithDependencies");



const __neoCapture_Container_7669a3f3_0 = { connectionString: 'db://main' };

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
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = new WeakSet<object>(((__neoSeeds: readonly unknown[]) => __neoSeeds.filter((__neoHeld): __neoHeld is object => (typeof __neoHeld === 'object' && __neoHeld !== null) || typeof __neoHeld === 'function'))([__neoCapture_Container_7669a3f3_0]));
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  
  private create_IDbConfig_61d7f95f(): unknown {
    return __neoCapture_Container_7669a3f3_0;
  }
  
  private create_IDatabase_68edc6bd(): unknown {
    const userFactory: (context: NeoContainerFactoryContext) => unknown = createDatabaseConnection;
    const __neoLease = NeoContainer.__neoLease(NeoContainer.__neoPolicy_create_IDatabase_68edc6bdGet(), "IDatabase", this, NeoContainer.__neoRead_create_IDatabase_68edc6bd);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._get_IDbConfig_61d7f95f();
    const __neoResult = userFactory(__neoContext);
      __neoExpire();
      
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IDatabase" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static __neoPolicy_create_IDatabase_68edc6bd: ReturnType<typeof NeoContainer.__neoPolicyOf> | undefined;
  private static __neoPolicy_create_IDatabase_68edc6bdGet(): ReturnType<typeof NeoContainer.__neoPolicyOf> {
    const __neoStored = NeoContainer.__neoPolicy_create_IDatabase_68edc6bd;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IDbConfig_61d7f95f", "simple"]];
    const __neoPolicy = NeoContainer.__neoPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer.__neoPolicy_create_IDatabase_68edc6bd = __neoPolicy;
    return __neoPolicy;
  }
  private static __neoRead_create_IDatabase_68edc6bd(host: NeoContainer, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host._get_IDbConfig_61d7f95f();
  }

  // -- Accessors --
  
  private _get_IDbConfig_61d7f95f(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("IDbConfig_61d7f95f")) __neoValue = this.instances.get("IDbConfig_61d7f95f");
    else {
      __neoValue = this.create_IDbConfig_61d7f95f();
      this.instances.set("IDbConfig_61d7f95f", __neoValue); this._neoBorrow(__neoValue);
    }
    this.notifyResolve("IDbConfig_61d7f95f", __neoValue);
    return __neoValue;
  }
  
  private _get_IDatabase_68edc6bd(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("IDatabase_68edc6bd")) __neoValue = this.instances.get("IDatabase_68edc6bd");
    else {
      __neoValue = this.create_IDatabase_68edc6bd();
      this.instances.set("IDatabase_68edc6bd", __neoValue);
    }
    this.notifyResolve("IDatabase_68edc6bd", __neoValue);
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

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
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

  private static __neoPolicyOf(entries: ReadonlyArray<readonly [unknown, 'simple' | 'all']>): { readonly mode: (token: unknown) => 'simple' | 'all' | undefined } {
    const allowed = new Map<unknown, 'simple' | 'all'>();
    for (const [token, mode] of entries) allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token: unknown) => allowed.get(token) });
  }

  private static __neoLease(
    policy: ReturnType<typeof NeoContainer.__neoPolicyOf>,
    label: string,
    host: NeoContainer,
    read: (host: NeoContainer, token: unknown, all: boolean) => unknown,
  ): { readonly context: NeoContainerFactoryContext; readonly expire: () => void } {
    let expired = false;
    const fail = (code: string, detail: string): never => {
      const error = new Error(code + ': factory ' + label + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };
    const resolve = <T,>(token: __NeoToken<T>): T => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const mode = policy.mode(token);
      if (mode !== 'simple' && mode !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, false) as T;
    };
    const resolveAll = <T,>(token: __NeoToken<T>): T[] => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      if (policy.mode(token) !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, true) as T[];
    };
    function resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
    function resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const __neoTokens = [...tokens];
      const __neoValues: unknown[] = [];
      for (const __neoToken of __neoTokens) __neoValues.push(resolve(__neoToken));
      return __neoValues;
    }
    const readSignal = (): NeoContainerSignal => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      return host._neoSignal();
    };
    return {
      context: new NeoContainer.__neoContext(readSignal, resolve, resolveAll, resolveMany),
      expire: () => { expired = true; },
    };
  }

  private static readonly __neoContext = class {
    constructor(
      private readonly __neoRead: () => NeoContainerSignal,
      readonly resolve: NeoContainerFactoryContext['resolve'],
      readonly resolveAll: NeoContainerFactoryContext['resolveAll'],
      readonly resolveMany: NeoContainerFactoryContext['resolveMany'],
    ) {}

    get signal(): NeoContainerSignal {
      return this.__neoRead();
    }
  };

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
    
    
    if (token === "IDbConfig_61d7f95f") return this._get_IDbConfig_61d7f95f();
    if (token === "IDatabase_68edc6bd") return this._get_IDatabase_68edc6bd();
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "IDatabase_68edc6bd", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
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
    return ["IDbConfig_61d7f95f","IDatabase_68edc6bd"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"IDbConfig_61d7f95f","dependencies":[]},{"token":"IDatabase_68edc6bd","dependencies":["IDbConfig_61d7f95f"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const namedFunction = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("FactoryNamed");


import * as Import_0 from '../../sources/new-api-factories/factories.ts';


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
  
  private create_SomeConcreteClass_1b99a7d0(): unknown {
    const userFactory: () => Import_0.SomeConcreteClass | PromiseLike<Import_0.SomeConcreteClass> = () => someInstance;
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "SomeConcreteClass" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private _get_SomeConcreteClass_1b99a7d0(): Import_0.SomeConcreteClass {
    let __neoValue: Import_0.SomeConcreteClass;
    if (this.instances.has(Import_0.SomeConcreteClass)) __neoValue = this.instances.get(Import_0.SomeConcreteClass) as Import_0.SomeConcreteClass;
    else {
      __neoValue = this.create_SomeConcreteClass_1b99a7d0() as Import_0.SomeConcreteClass;
      this.instances.set(Import_0.SomeConcreteClass, __neoValue);
    }
    this.notifyResolve(Import_0.SomeConcreteClass, __neoValue);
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

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["SomeConcreteClass_1b99a7d0", Import_0.SomeConcreteClass];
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
    
    
    if (token === Import_0.SomeConcreteClass) return this._get_SomeConcreteClass_1b99a7d0();
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = Import_0.SomeConcreteClass, __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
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
    return ["SomeConcreteClass_1b99a7d0"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"SomeConcreteClass_1b99a7d0","dependencies":[]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const existingInstance = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("FactoryExistingInstance");


import * as Import_0 from '../../sources/new-api-factories/factories.ts';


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
  
  private create_PropertyToken_ApiService_apiUrl_6accd648(): unknown {
    const userFactory: () => unknown = () => 'https://api.example.com';
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiService.apiUrl" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private create_PropertyToken_ApiService_timeout_3b1b3552(): unknown {
    const userFactory: () => unknown = () => 5000;
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiService.timeout" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private create_PropertyToken_ApiService_retryCount_761479b1(): unknown {
    const userFactory: () => unknown = () => 3;
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiService.retryCount" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private _get_PropertyToken_ApiService_apiUrl_6accd648(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiService.apiUrl_6accd648")) __neoValue = this.instances.get("PropertyToken:ApiService.apiUrl_6accd648");
    else {
      __neoValue = this.create_PropertyToken_ApiService_apiUrl_6accd648();
      this.instances.set("PropertyToken:ApiService.apiUrl_6accd648", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiService.apiUrl_6accd648", __neoValue);
    return __neoValue;
  }
  
  private _get_PropertyToken_ApiService_timeout_3b1b3552(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiService.timeout_3b1b3552")) __neoValue = this.instances.get("PropertyToken:ApiService.timeout_3b1b3552");
    else {
      __neoValue = this.create_PropertyToken_ApiService_timeout_3b1b3552();
      this.instances.set("PropertyToken:ApiService.timeout_3b1b3552", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiService.timeout_3b1b3552", __neoValue);
    return __neoValue;
  }
  
  private _get_PropertyToken_ApiService_retryCount_761479b1(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiService.retryCount_761479b1")) __neoValue = this.instances.get("PropertyToken:ApiService.retryCount_761479b1");
    else {
      __neoValue = this.create_PropertyToken_ApiService_retryCount_761479b1();
      this.instances.set("PropertyToken:ApiService.retryCount_761479b1", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiService.retryCount_761479b1", __neoValue);
    return __neoValue;
  }
  
  private _get_ApiService_fa2cf845(): InstanceType<typeof Import_0.ApiService> {
    let __neoValue: InstanceType<typeof Import_0.ApiService> = this.instances.get(Import_0.ApiService) as InstanceType<typeof Import_0.ApiService>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.ApiService(this._get_PropertyToken_ApiService_apiUrl_6accd648() as ConstructorParameters<typeof Import_0.ApiService>[0], this._get_PropertyToken_ApiService_timeout_3b1b3552() as ConstructorParameters<typeof Import_0.ApiService>[1], this._get_PropertyToken_ApiService_retryCount_761479b1() as ConstructorParameters<typeof Import_0.ApiService>[2]);
      this.instances.set(Import_0.ApiService, __neoValue);
    }
    this.notifyResolve(Import_0.ApiService, __neoValue);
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

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ApiService_fa2cf845", Import_0.ApiService];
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
    
    
    if (token === "PropertyToken:ApiService.apiUrl_6accd648") return this._get_PropertyToken_ApiService_apiUrl_6accd648();
    if (token === "PropertyToken:ApiService.timeout_3b1b3552") return this._get_PropertyToken_ApiService_timeout_3b1b3552();
    if (token === "PropertyToken:ApiService.retryCount_761479b1") return this._get_PropertyToken_ApiService_retryCount_761479b1();
    if (token === Import_0.ApiService) return this._get_ApiService_fa2cf845();
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "PropertyToken:ApiService.retryCount_761479b1", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    try { const __neoG = this._neoTake(__neoK = "PropertyToken:ApiService.timeout_3b1b3552", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    try { const __neoG = this._neoTake(__neoK = "PropertyToken:ApiService.apiUrl_6accd648", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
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
    return ["PropertyToken:ApiService.apiUrl_6accd648","PropertyToken:ApiService.timeout_3b1b3552","PropertyToken:ApiService.retryCount_761479b1","ApiService_fa2cf845"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"PropertyToken:ApiService.apiUrl_6accd648","dependencies":[]},{"token":"PropertyToken:ApiService.timeout_3b1b3552","dependencies":[]},{"token":"PropertyToken:ApiService.retryCount_761479b1","dependencies":[]},{"token":"ApiService_fa2cf845","dependencies":["PropertyToken:ApiService.apiUrl_6accd648","PropertyToken:ApiService.timeout_3b1b3552","PropertyToken:ApiService.retryCount_761479b1"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const properties = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("FactoryProperties");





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
  
  private create_IRequest_ecb172c8(): unknown {
    const userFactory: () => unknown = () => ({ id: `request-${(requestCount += 1)}` });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IRequest" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private _get_IRequest_ecb172c8(): unknown {
    const __neoValue: unknown = this.create_IRequest_ecb172c8();
    this.notifyResolve("IRequest_ecb172c8", __neoValue);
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

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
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
    
    
    if (token === "IRequest_ecb172c8") return this._get_IRequest_ecb172c8();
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
    return ["IRequest_ecb172c8"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"IRequest_ecb172c8","dependencies":[]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const transient = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("FactoryTransient");


import * as Import_0 from '../../sources/new-api-factories/factories.ts';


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
  
  private create_ILoggedConfig_86c11ace(): unknown {
    const userFactory: (context: NeoContainerFactoryContext) => unknown = loggedConfig;
    const __neoLease = NeoContainer.__neoLease(NeoContainer.__neoPolicy_create_ILoggedConfig_86c11aceGet(), "ILoggedConfig", this, NeoContainer.__neoRead_create_ILoggedConfig_86c11ace);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._get_ILogger_aa8ca248();
    const __neoResult = userFactory(__neoContext);
      __neoExpire();
      
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "ILoggedConfig" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static __neoPolicy_create_ILoggedConfig_86c11ace: ReturnType<typeof NeoContainer.__neoPolicyOf> | undefined;
  private static __neoPolicy_create_ILoggedConfig_86c11aceGet(): ReturnType<typeof NeoContainer.__neoPolicyOf> {
    const __neoStored = NeoContainer.__neoPolicy_create_ILoggedConfig_86c11ace;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = NeoContainer.__neoPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer.__neoPolicy_create_ILoggedConfig_86c11ace = __neoPolicy;
    return __neoPolicy;
  }
  private static __neoRead_create_ILoggedConfig_86c11ace(host: NeoContainer, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host._get_ILogger_aa8ca248();
  }

  // -- Accessors --
  
  private _get_ILogger_aa8ca248(): InstanceType<typeof Import_0.ConsoleLogger> {
    let __neoValue: InstanceType<typeof Import_0.ConsoleLogger> = this.instances.get("ILogger_aa8ca248") as InstanceType<typeof Import_0.ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.ConsoleLogger();
      this.instances.set("ILogger_aa8ca248", __neoValue);
    }
    this.notifyResolve("ILogger_aa8ca248", __neoValue);
    return __neoValue;
  }
  
  private _get_ILoggedConfig_86c11ace(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("ILoggedConfig_86c11ace")) __neoValue = this.instances.get("ILoggedConfig_86c11ace");
    else {
      __neoValue = this.create_ILoggedConfig_86c11ace();
      this.instances.set("ILoggedConfig_86c11ace", __neoValue);
    }
    this.notifyResolve("ILoggedConfig_86c11ace", __neoValue);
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

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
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

  private static __neoPolicyOf(entries: ReadonlyArray<readonly [unknown, 'simple' | 'all']>): { readonly mode: (token: unknown) => 'simple' | 'all' | undefined } {
    const allowed = new Map<unknown, 'simple' | 'all'>();
    for (const [token, mode] of entries) allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token: unknown) => allowed.get(token) });
  }

  private static __neoLease(
    policy: ReturnType<typeof NeoContainer.__neoPolicyOf>,
    label: string,
    host: NeoContainer,
    read: (host: NeoContainer, token: unknown, all: boolean) => unknown,
  ): { readonly context: NeoContainerFactoryContext; readonly expire: () => void } {
    let expired = false;
    const fail = (code: string, detail: string): never => {
      const error = new Error(code + ': factory ' + label + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };
    const resolve = <T,>(token: __NeoToken<T>): T => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const mode = policy.mode(token);
      if (mode !== 'simple' && mode !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, false) as T;
    };
    const resolveAll = <T,>(token: __NeoToken<T>): T[] => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      if (policy.mode(token) !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, true) as T[];
    };
    function resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
    function resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const __neoTokens = [...tokens];
      const __neoValues: unknown[] = [];
      for (const __neoToken of __neoTokens) __neoValues.push(resolve(__neoToken));
      return __neoValues;
    }
    const readSignal = (): NeoContainerSignal => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      return host._neoSignal();
    };
    return {
      context: new NeoContainer.__neoContext(readSignal, resolve, resolveAll, resolveMany),
      expire: () => { expired = true; },
    };
  }

  private static readonly __neoContext = class {
    constructor(
      private readonly __neoRead: () => NeoContainerSignal,
      readonly resolve: NeoContainerFactoryContext['resolve'],
      readonly resolveAll: NeoContainerFactoryContext['resolveAll'],
      readonly resolveMany: NeoContainerFactoryContext['resolveMany'],
    ) {}

    get signal(): NeoContainerSignal {
      return this.__neoRead();
    }
  };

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
    
    
    if (token === "ILogger_aa8ca248") return this._get_ILogger_aa8ca248();
    if (token === "ILoggedConfig_86c11ace") return this._get_ILoggedConfig_86c11ace();
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "ILoggedConfig_86c11ace", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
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
    return ["ILogger_aa8ca248","ILoggedConfig_86c11ace"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"ILogger_aa8ca248","dependencies":[]},{"token":"ILoggedConfig_86c11ace","dependencies":["ILogger_aa8ca248"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const typedFactory = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("FactoryTyped");


import * as Import_0 from '../../sources/new-api-factories/factories.ts';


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
  
  private create_Pipeline_78b4d5a7(): unknown {
    const userFactory: (context: NeoContainerFactoryContext) => Import_0.Pipeline | PromiseLike<Import_0.Pipeline> = (context) => new Pipeline(context.resolveAll(useInterface<IMiddleware>()));
    const __neoLease = NeoContainer.__neoLease(NeoContainer.__neoPolicy_create_Pipeline_78b4d5a7Get(), "Pipeline", this, NeoContainer.__neoRead_create_Pipeline_78b4d5a7);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._resolveAllInternal("IMiddleware_585deb68");
    const __neoResult = userFactory(__neoContext);
      __neoExpire();
      
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Pipeline" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static __neoPolicy_create_Pipeline_78b4d5a7: ReturnType<typeof NeoContainer.__neoPolicyOf> | undefined;
  private static __neoPolicy_create_Pipeline_78b4d5a7Get(): ReturnType<typeof NeoContainer.__neoPolicyOf> {
    const __neoStored = NeoContainer.__neoPolicy_create_Pipeline_78b4d5a7;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IMiddleware_585deb68", "all"]];
    const __neoPolicy = NeoContainer.__neoPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer.__neoPolicy_create_Pipeline_78b4d5a7 = __neoPolicy;
    return __neoPolicy;
  }
  private static __neoRead_create_Pipeline_78b4d5a7(host: NeoContainer, token: unknown, all: boolean): unknown {
    if (all) return host._resolveAllInternal(token);
    return host._resolveInternal(token);
  }
  
  private create_IMiddleware_585deb68_0(): unknown {
    const userFactory: () => unknown = () => ({ name: 'auth' });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IMiddleware" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private create_IMiddleware_585deb68_1(): unknown {
    const userFactory: () => unknown = () => ({ name: 'log' });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IMiddleware" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private _get_Pipeline_78b4d5a7(): Import_0.Pipeline {
    let __neoValue: Import_0.Pipeline;
    if (this.instances.has(Import_0.Pipeline)) __neoValue = this.instances.get(Import_0.Pipeline) as Import_0.Pipeline;
    else {
      __neoValue = this.create_Pipeline_78b4d5a7() as Import_0.Pipeline;
      this.instances.set(Import_0.Pipeline, __neoValue);
    }
    this.notifyResolve(Import_0.Pipeline, __neoValue);
    return __neoValue;
  }
  
  private _direct_IMiddleware_585deb68_0(): unknown {
    const k = "sources/new-api-factories/factories.ts:5475#0";
    if (this.instances.has(k)) return this.instances.get(k);
    const inst = this.create_IMiddleware_585deb68_0();
    this.instances.set(k, inst);
    return inst;
  }
  
  private _direct_IMiddleware_585deb68_1(): unknown {
    const k = "sources/new-api-factories/factories.ts:5604#1";
    if (this.instances.has(k)) return this.instances.get(k);
    const inst = this.create_IMiddleware_585deb68_1();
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

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Pipeline_78b4d5a7", Import_0.Pipeline];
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

  private static __neoPolicyOf(entries: ReadonlyArray<readonly [unknown, 'simple' | 'all']>): { readonly mode: (token: unknown) => 'simple' | 'all' | undefined } {
    const allowed = new Map<unknown, 'simple' | 'all'>();
    for (const [token, mode] of entries) allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token: unknown) => allowed.get(token) });
  }

  private static __neoLease(
    policy: ReturnType<typeof NeoContainer.__neoPolicyOf>,
    label: string,
    host: NeoContainer,
    read: (host: NeoContainer, token: unknown, all: boolean) => unknown,
  ): { readonly context: NeoContainerFactoryContext; readonly expire: () => void } {
    let expired = false;
    const fail = (code: string, detail: string): never => {
      const error = new Error(code + ': factory ' + label + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };
    const resolve = <T,>(token: __NeoToken<T>): T => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const mode = policy.mode(token);
      if (mode !== 'simple' && mode !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, false) as T;
    };
    const resolveAll = <T,>(token: __NeoToken<T>): T[] => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      if (policy.mode(token) !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, true) as T[];
    };
    function resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
    function resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const __neoTokens = [...tokens];
      const __neoValues: unknown[] = [];
      for (const __neoToken of __neoTokens) __neoValues.push(resolve(__neoToken));
      return __neoValues;
    }
    const readSignal = (): NeoContainerSignal => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      return host._neoSignal();
    };
    return {
      context: new NeoContainer.__neoContext(readSignal, resolve, resolveAll, resolveMany),
      expire: () => { expired = true; },
    };
  }

  private static readonly __neoContext = class {
    constructor(
      private readonly __neoRead: () => NeoContainerSignal,
      readonly resolve: NeoContainerFactoryContext['resolve'],
      readonly resolveAll: NeoContainerFactoryContext['resolveAll'],
      readonly resolveMany: NeoContainerFactoryContext['resolveMany'],
    ) {}

    get signal(): NeoContainerSignal {
      return this.__neoRead();
    }
  };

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
    if (token === "IMiddleware_585deb68") { const __neoMulti = new Error('NEO_MULTI_REQUIRES_RESOLVE_ALL: [' + this.name + '] use resolveAll') as Error & { code: string }; __neoMulti.code = 'NEO_MULTI_REQUIRES_RESOLVE_ALL'; throw __neoMulti; }
    
    if (token === Import_0.Pipeline) return this._get_Pipeline_78b4d5a7();
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = Import_0.Pipeline, __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = "sources/new-api-factories/factories.ts:5475#0", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = "sources/new-api-factories/factories.ts:5604#1", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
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
    if (token === "IMiddleware_585deb68") { const __neoAll = [this._direct_IMiddleware_585deb68_0(), this._direct_IMiddleware_585deb68_1()]; for (const __neoNoted of __neoAll) this.notifyResolve(token, __neoNoted); return __neoAll.slice(); }
    return [];
  }

  // For debugging/inspection — token IDs are stripped by DCE in production
  public get _graph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return ["Pipeline_78b4d5a7"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"Pipeline_78b4d5a7","dependencies":["IMiddleware_585deb68"]},{"token":"IMiddleware_585deb68","dependencies":[],"multi":true},{"token":"IMiddleware_585deb68","dependencies":[],"multi":true}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const allDependency = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("FactoryAll");


import * as Import_0 from '../../sources/new-api-factories/factories.ts';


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
  
  private create_IHttpClient_966e9872(): unknown {
    const userFactory: (context: NeoContainerFactoryContext) => unknown = (context) => {
        const logger = context.resolve(useInterface<ILogger>());
        return new HttpClient(logger, 'http://localhost');
      };
    const __neoLease = NeoContainer.__neoLease(NeoContainer.__neoPolicy_create_IHttpClient_966e9872Get(), "IHttpClient", this, NeoContainer.__neoRead_create_IHttpClient_966e9872);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._get_ILogger_aa8ca248();
    const __neoResult = userFactory(__neoContext);
      __neoExpire();
      
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IHttpClient" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static __neoPolicy_create_IHttpClient_966e9872: ReturnType<typeof NeoContainer.__neoPolicyOf> | undefined;
  private static __neoPolicy_create_IHttpClient_966e9872Get(): ReturnType<typeof NeoContainer.__neoPolicyOf> {
    const __neoStored = NeoContainer.__neoPolicy_create_IHttpClient_966e9872;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = NeoContainer.__neoPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer.__neoPolicy_create_IHttpClient_966e9872 = __neoPolicy;
    return __neoPolicy;
  }
  private static __neoRead_create_IHttpClient_966e9872(host: NeoContainer, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host._get_ILogger_aa8ca248();
  }
  
  private create_PropertyToken_ApiClientService_baseUrl_d4c99443(): unknown {
    const userFactory: () => unknown = () => 'http://localhost';
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiClientService.baseUrl" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private create_PropertyToken_ApiClientService_pause_d61ea638(): unknown {
    const userFactory: () => unknown = () => 5000;
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiClientService.pause" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private _get_ILogger_aa8ca248(): InstanceType<typeof Import_0.ConsoleLogger> {
    let __neoValue: InstanceType<typeof Import_0.ConsoleLogger> = this.instances.get("ILogger_aa8ca248") as InstanceType<typeof Import_0.ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.ConsoleLogger();
      this.instances.set("ILogger_aa8ca248", __neoValue);
    }
    this.notifyResolve("ILogger_aa8ca248", __neoValue);
    return __neoValue;
  }
  
  private _get_IHttpClient_966e9872(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("IHttpClient_966e9872")) __neoValue = this.instances.get("IHttpClient_966e9872");
    else {
      __neoValue = this.create_IHttpClient_966e9872();
      this.instances.set("IHttpClient_966e9872", __neoValue);
    }
    this.notifyResolve("IHttpClient_966e9872", __neoValue);
    return __neoValue;
  }
  
  private _get_PropertyToken_ApiClientService_baseUrl_d4c99443(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiClientService.baseUrl_d4c99443")) __neoValue = this.instances.get("PropertyToken:ApiClientService.baseUrl_d4c99443");
    else {
      __neoValue = this.create_PropertyToken_ApiClientService_baseUrl_d4c99443();
      this.instances.set("PropertyToken:ApiClientService.baseUrl_d4c99443", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiClientService.baseUrl_d4c99443", __neoValue);
    return __neoValue;
  }
  
  private _get_PropertyToken_ApiClientService_pause_d61ea638(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiClientService.pause_d61ea638")) __neoValue = this.instances.get("PropertyToken:ApiClientService.pause_d61ea638");
    else {
      __neoValue = this.create_PropertyToken_ApiClientService_pause_d61ea638();
      this.instances.set("PropertyToken:ApiClientService.pause_d61ea638", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiClientService.pause_d61ea638", __neoValue);
    return __neoValue;
  }
  
  private _get_ApiClientService_de7fe1ea(): InstanceType<typeof Import_0.ApiClientService> {
    let __neoValue: InstanceType<typeof Import_0.ApiClientService> = this.instances.get(Import_0.ApiClientService) as InstanceType<typeof Import_0.ApiClientService>;
    if (__neoValue === undefined) {
      __neoValue = new Import_0.ApiClientService(this._get_ILogger_aa8ca248(), this._get_IHttpClient_966e9872() as ConstructorParameters<typeof Import_0.ApiClientService>[1], this._get_PropertyToken_ApiClientService_baseUrl_d4c99443() as ConstructorParameters<typeof Import_0.ApiClientService>[2], this._get_PropertyToken_ApiClientService_pause_d61ea638() as ConstructorParameters<typeof Import_0.ApiClientService>[3]);
      this.instances.set(Import_0.ApiClientService, __neoValue);
    }
    this.notifyResolve(Import_0.ApiClientService, __neoValue);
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

  private _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = Reflect.get(target, 'dispose');
    if (typeof legacy === 'function') return () => Reflect.apply(legacy, target, []);
    const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = Reflect.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
      return () => Reflect.apply(method, target, []);
    }
    return undefined;
  }

  private static __neoIdleSignal?: NeoContainerSignal;

  private _neoSignal(): NeoContainerSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainerSignal } }).AbortController;
    return NeoContainer.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ApiClientService_de7fe1ea", Import_0.ApiClientService];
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

  private static __neoPolicyOf(entries: ReadonlyArray<readonly [unknown, 'simple' | 'all']>): { readonly mode: (token: unknown) => 'simple' | 'all' | undefined } {
    const allowed = new Map<unknown, 'simple' | 'all'>();
    for (const [token, mode] of entries) allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token: unknown) => allowed.get(token) });
  }

  private static __neoLease(
    policy: ReturnType<typeof NeoContainer.__neoPolicyOf>,
    label: string,
    host: NeoContainer,
    read: (host: NeoContainer, token: unknown, all: boolean) => unknown,
  ): { readonly context: NeoContainerFactoryContext; readonly expire: () => void } {
    let expired = false;
    const fail = (code: string, detail: string): never => {
      const error = new Error(code + ': factory ' + label + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };
    const resolve = <T,>(token: __NeoToken<T>): T => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const mode = policy.mode(token);
      if (mode !== 'simple' && mode !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, false) as T;
    };
    const resolveAll = <T,>(token: __NeoToken<T>): T[] => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      if (policy.mode(token) !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + NeoContainer.formatToken(token));
      return read(host, token, true) as T[];
    };
    function resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
    function resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const __neoTokens = [...tokens];
      const __neoValues: unknown[] = [];
      for (const __neoToken of __neoTokens) __neoValues.push(resolve(__neoToken));
      return __neoValues;
    }
    const readSignal = (): NeoContainerSignal => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      return host._neoSignal();
    };
    return {
      context: new NeoContainer.__neoContext(readSignal, resolve, resolveAll, resolveMany),
      expire: () => { expired = true; },
    };
  }

  private static readonly __neoContext = class {
    constructor(
      private readonly __neoRead: () => NeoContainerSignal,
      readonly resolve: NeoContainerFactoryContext['resolve'],
      readonly resolveAll: NeoContainerFactoryContext['resolveAll'],
      readonly resolveMany: NeoContainerFactoryContext['resolveMany'],
    ) {}

    get signal(): NeoContainerSignal {
      return this.__neoRead();
    }
  };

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
    
    
    if (token === "ILogger_aa8ca248") return this._get_ILogger_aa8ca248();
    if (token === "IHttpClient_966e9872") return this._get_IHttpClient_966e9872();
    if (token === "PropertyToken:ApiClientService.baseUrl_d4c99443") return this._get_PropertyToken_ApiClientService_baseUrl_d4c99443();
    if (token === "PropertyToken:ApiClientService.pause_d61ea638") return this._get_PropertyToken_ApiClientService_pause_d61ea638();
    if (token === Import_0.ApiClientService) return this._get_ApiClientService_de7fe1ea();
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = "PropertyToken:ApiClientService.pause_d61ea638", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    try { const __neoG = this._neoTake(__neoK = "PropertyToken:ApiClientService.baseUrl_d4c99443", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    try { const __neoG = this._neoTake(__neoK = "IHttpClient_966e9872", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(NeoContainer.formatToken).join(', ')); throw __neoDisposeFailure; }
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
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
    return ["ILogger_aa8ca248","IHttpClient_966e9872","PropertyToken:ApiClientService.baseUrl_d4c99443","PropertyToken:ApiClientService.pause_d61ea638","ApiClientService_de7fe1ea"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"ILogger_aa8ca248","dependencies":[]},{"token":"IHttpClient_966e9872","dependencies":["ILogger_aa8ca248"]},{"token":"PropertyToken:ApiClientService.baseUrl_d4c99443","dependencies":[]},{"token":"PropertyToken:ApiClientService.pause_d61ea638","dependencies":[]},{"token":"ApiClientService_de7fe1ea","dependencies":["ILogger_aa8ca248","IHttpClient_966e9872","PropertyToken:ApiClientService.baseUrl_d4c99443","PropertyToken:ApiClientService.pause_d61ea638"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}
type NeoContainerSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainerFactoryContext = { readonly signal: NeoContainerSignal; resolve<T>(token: __NeoToken<T>): T; resolveAll<T>(token: __NeoToken<T>): T[]; resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>; };

// -- Container Instance --
export const combined = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("AppContainer");
