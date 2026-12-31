// #region imports
import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
import type { Factory, FactoryContext } from '@djodjonx/neosyringe';
// #endregion imports

// The guides include the regions below one by one. The types they use are declared here.
// #region services
// -- Shared helpers --
type __NeoSharedSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type __NeoSharedToken<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoSharedValues<T extends readonly __NeoSharedToken<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoSharedToken<infer V> ? V : never;
};
type __NeoSharedContext = { readonly signal: __NeoSharedSignal; resolve<T>(token: __NeoSharedToken<T>): T; resolveAll<T>(token: __NeoSharedToken<T>): T[]; resolveMany<const T extends readonly __NeoSharedToken<unknown>[]>(tokens: T): __NeoSharedValues<T>; };
type __NeoSharedPolicy = { readonly mode: (token: unknown) => 'simple' | 'all' | undefined };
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
function __neoSharedPolicyOf(entries: ReadonlyArray<readonly [unknown, 'simple' | 'all']>): __NeoSharedPolicy {
    const allowed = new Map<unknown, 'simple' | 'all'>();
    for (const [token, mode] of entries) allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token: unknown) => allowed.get(token) });
  }
class __neoSharedContext {
    constructor(
      private readonly __neoRead: () => __NeoSharedSignal,
      readonly resolve: __NeoSharedContext['resolve'],
      readonly resolveAll: __NeoSharedContext['resolveAll'],
      readonly resolveMany: __NeoSharedContext['resolveMany'],
    ) {}

    get signal(): __NeoSharedSignal {
      return this.__neoRead();
    }
  }
function __neoSharedLease<H>(
    policy: __NeoSharedPolicy,
    label: string,
    host: H,
    read: (host: H, token: unknown, all: boolean) => unknown,
    hostSignal: (this: H) => __NeoSharedSignal,
  ): { readonly context: __NeoSharedContext; readonly expire: () => void } {
    let expired = false;
    const fail = (code: string, detail: string): never => {
      const error = new Error(code + ': factory ' + label + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };
    const resolve = <T,>(token: __NeoSharedToken<T>): T => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const mode = policy.mode(token);
      if (mode !== 'simple' && mode !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + __neoSharedFormatToken(token));
      return read(host, token, false) as T;
    };
    const resolveAll = <T,>(token: __NeoSharedToken<T>): T[] => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      if (policy.mode(token) !== 'all') fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + __neoSharedFormatToken(token));
      return read(host, token, true) as T[];
    };
    function resolveMany<const T extends readonly __NeoSharedToken<unknown>[]>(tokens: T): __NeoSharedValues<T>;
    function resolveMany(tokens: readonly __NeoSharedToken<unknown>[]): unknown[] {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      const __neoTokens = [...tokens];
      const __neoValues: unknown[] = [];
      for (const __neoToken of __neoTokens) __neoValues.push(resolve(__neoToken));
      return __neoValues;
    }
    const readSignal = (): __NeoSharedSignal => {
      if (expired) fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
      return hostSignal.call(host);
    };
    return {
      context: new __neoSharedContext(readSignal, resolve, resolveAll, resolveMany),
      expire: () => { expired = true; },
    };
  }

interface ILogger {
  readonly kind: string;
}

class ConsoleLogger implements ILogger {
  readonly kind = 'console';
}

interface IConfig {
  apiUrl: string;
  timeout: number;
}

interface IHttpClient {
  describe(): string;
}

class HttpClient implements IHttpClient {
  constructor(
    readonly logger: ILogger,
    readonly baseUrl: string,
  ) {}

  describe(): string {
    return `client for ${this.baseUrl} via ${this.logger.kind}`;
  }
}
// #endregion services

// #region database
interface IDbConfig {
  connectionString: string;
}

interface IDatabase {
  status(): string;
}

class DatabaseConnection implements IDatabase {
  constructor(readonly url: string) {}

  status(): string {
    return `connected to ${this.url}`;
  }
}
// #endregion database

// #region request
interface IRequest {
  id: string;
}
// #endregion request

interface ILoggedConfig {
  apiUrl: string;
  logger: ILogger;
}

interface IMiddleware {
  name: string;
}

class Pipeline {
  constructor(readonly middleware: IMiddleware[]) {}

  names(): string[] {
    return this.middleware.map((item) => item.name);
  }
}

// #region arrow




type __NeoToken_fa2385242009d16aeebc2adc<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_fa2385242009d16aeebc2adc<T extends readonly __NeoToken_fa2385242009d16aeebc2adc<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_fa2385242009d16aeebc2adc<infer V> ? V : never;
};
type __NeoOverrideEntry_fa2385242009d16aeebc2adc = readonly [__NeoToken_fa2385242009d16aeebc2adc<unknown>, () => unknown];
type __NeoOverrideInvalid_fa2385242009d16aeebc2adc<E> = E extends __NeoOverrideEntry_fa2385242009d16aeebc2adc
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_fa2385242009d16aeebc2adc<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_fa2385242009d16aeebc2adc<E extends readonly __NeoOverrideEntry_fa2385242009d16aeebc2adc[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_fa2385242009d16aeebc2adc<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_fa2385242009d16aeebc2adc extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_fa2385242009d16aeebc2adc {
  static __neoInstalled?: typeof NeoContainer_fa2385242009d16aeebc2adc;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_fa2385242009d16aeebc2adc.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_fa2385242009d16aeebc2adc.__neoNoListeners;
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
  
  private $O(): unknown {
    const userFactory: () => IConfig | PromiseLike<IConfig> = () => ({ apiUrl: 'http://localhost', timeout: 5000 });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IConfig" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private $a(): IConfig {
    let __neoValue: IConfig;
    if (this.instances.has("IConfig_819caac2")) __neoValue = this.instances.get("IConfig_819caac2") as IConfig;
    else {
      __neoValue = this.$O() as IConfig;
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

  private static __neoIdleSignal?: NeoContainer_fa2385242009d16aeebc2adcSignal;

  private _neoSignal(): NeoContainer_fa2385242009d16aeebc2adcSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_fa2385242009d16aeebc2adcSignal } }).AbortController;
    return NeoContainer_fa2385242009d16aeebc2adc.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_fa2385242009d16aeebc2adc {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_fa2385242009d16aeebc2adc(this.name);
  }

  public override<T>(token: __NeoToken_fa2385242009d16aeebc2adc<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_fa2385242009d16aeebc2adc<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_fa2385242009d16aeebc2adc<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_fa2385242009d16aeebc2adc.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_fa2385242009d16aeebc2adc<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "IConfig_819caac2") return this.$a();
    throw new NeoServiceNotFoundError_fa2385242009d16aeebc2adc(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken_fa2385242009d16aeebc2adc<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_fa2385242009d16aeebc2adc<unknown>[]>(tokens: T): __NeoValues_fa2385242009d16aeebc2adc<T>;
  public resolveMany(tokens: readonly __NeoToken_fa2385242009d16aeebc2adc<unknown>[]): unknown[] {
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
type NeoContainer_fa2385242009d16aeebc2adcAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_fa2385242009d16aeebc2adc extends NeoContainer_fa2385242009d16aeebc2adcAsyncDisposal {}
type NeoContainer_fa2385242009d16aeebc2adcSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_fa2385242009d16aeebc2adcFactoryContext = { readonly signal: NeoContainer_fa2385242009d16aeebc2adcSignal; resolve<T>(token: __NeoToken_fa2385242009d16aeebc2adc<T>): T; resolveAll<T>(token: __NeoToken_fa2385242009d16aeebc2adc<T>): T[]; resolveMany<const T extends readonly __NeoToken_fa2385242009d16aeebc2adc<unknown>[]>(tokens: T): __NeoValues_fa2385242009d16aeebc2adc<T>; };

export const arrow = /* @__PURE__ */ new (NeoContainer_fa2385242009d16aeebc2adc.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_fa2385242009d16aeebc2adc))("FactoryArrow");
// #endregion arrow

// #region with-dependencies




type __NeoToken_dee338afe261c10664f4fa4a<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_dee338afe261c10664f4fa4a<T extends readonly __NeoToken_dee338afe261c10664f4fa4a<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_dee338afe261c10664f4fa4a<infer V> ? V : never;
};
type __NeoOverrideEntry_dee338afe261c10664f4fa4a = readonly [__NeoToken_dee338afe261c10664f4fa4a<unknown>, () => unknown];
type __NeoOverrideInvalid_dee338afe261c10664f4fa4a<E> = E extends __NeoOverrideEntry_dee338afe261c10664f4fa4a
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_dee338afe261c10664f4fa4a<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_dee338afe261c10664f4fa4a<E extends readonly __NeoOverrideEntry_dee338afe261c10664f4fa4a[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_dee338afe261c10664f4fa4a<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_dee338afe261c10664f4fa4a extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_dee338afe261c10664f4fa4a {
  static __neoInstalled?: typeof NeoContainer_dee338afe261c10664f4fa4a;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_dee338afe261c10664f4fa4a.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_dee338afe261c10664f4fa4a.__neoNoListeners;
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
  
  private $O(): unknown {
    const userFactory: () => IConfig | PromiseLike<IConfig> = () => ({ apiUrl: 'http://localhost', timeout: 5000 });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IConfig" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private $P(): unknown {
    const userFactory: (context: NeoContainer_dee338afe261c10664f4fa4aFactoryContext) => IHttpClient | PromiseLike<IHttpClient> = (context) => {
        const config = context.resolve("IConfig_819caac2");
        const logger = context.resolve("ILogger_aa8ca248");
        return new HttpClient(logger, config.apiUrl);
      };
    const __neoLease = __neoSharedLease(NeoContainer_dee338afe261c10664f4fa4a.$P$g(), "IHttpClient", this, NeoContainer_dee338afe261c10664f4fa4a.$P$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this.$a();
    this.$b();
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
  private static $P$p: __NeoSharedPolicy | undefined;
  private static $P$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_dee338afe261c10664f4fa4a.$P$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IConfig_819caac2", "simple"], ["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_dee338afe261c10664f4fa4a.$P$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $P$r(host: NeoContainer_dee338afe261c10664f4fa4a, token: unknown, all: boolean): unknown {
    if (all) return [];
    if (token === "IConfig_819caac2") return host.$a();
    return host.$b();
  }

  // -- Accessors --
  
  private $b(): InstanceType<typeof ConsoleLogger> {
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("ILogger_aa8ca248") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("ILogger_aa8ca248", __neoValue);
    }
    this.notifyResolve("ILogger_aa8ca248", __neoValue);
    return __neoValue;
  }
  
  private $a(): IConfig {
    let __neoValue: IConfig;
    if (this.instances.has("IConfig_819caac2")) __neoValue = this.instances.get("IConfig_819caac2") as IConfig;
    else {
      __neoValue = this.$O() as IConfig;
      this.instances.set("IConfig_819caac2", __neoValue);
    }
    this.notifyResolve("IConfig_819caac2", __neoValue);
    return __neoValue;
  }
  
  private $c(): IHttpClient {
    let __neoValue: IHttpClient;
    if (this.instances.has("IHttpClient_966e9872")) __neoValue = this.instances.get("IHttpClient_966e9872") as IHttpClient;
    else {
      __neoValue = this.$P() as IHttpClient;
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

  private static __neoIdleSignal?: NeoContainer_dee338afe261c10664f4fa4aSignal;

  private _neoSignal(): NeoContainer_dee338afe261c10664f4fa4aSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_dee338afe261c10664f4fa4aSignal } }).AbortController;
    return NeoContainer_dee338afe261c10664f4fa4a.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_dee338afe261c10664f4fa4a {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_dee338afe261c10664f4fa4a(this.name);
  }

  public override<T>(token: __NeoToken_dee338afe261c10664f4fa4a<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_dee338afe261c10664f4fa4a<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_dee338afe261c10664f4fa4a<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_dee338afe261c10664f4fa4a.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_dee338afe261c10664f4fa4a<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "ILogger_aa8ca248") return this.$b();
    if (token === "IConfig_819caac2") return this.$a();
    if (token === "IHttpClient_966e9872") return this.$c();
    throw new NeoServiceNotFoundError_dee338afe261c10664f4fa4a(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_dee338afe261c10664f4fa4a<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_dee338afe261c10664f4fa4a<unknown>[]>(tokens: T): __NeoValues_dee338afe261c10664f4fa4a<T>;
  public resolveMany(tokens: readonly __NeoToken_dee338afe261c10664f4fa4a<unknown>[]): unknown[] {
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
type NeoContainer_dee338afe261c10664f4fa4aAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_dee338afe261c10664f4fa4a extends NeoContainer_dee338afe261c10664f4fa4aAsyncDisposal {}
type NeoContainer_dee338afe261c10664f4fa4aSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_dee338afe261c10664f4fa4aFactoryContext = { readonly signal: NeoContainer_dee338afe261c10664f4fa4aSignal; resolve<T>(token: __NeoToken_dee338afe261c10664f4fa4a<T>): T; resolveAll<T>(token: __NeoToken_dee338afe261c10664f4fa4a<T>): T[]; resolveMany<const T extends readonly __NeoToken_dee338afe261c10664f4fa4a<unknown>[]>(tokens: T): __NeoValues_dee338afe261c10664f4fa4a<T>; };

export const withDependencies = /* @__PURE__ */ new (NeoContainer_dee338afe261c10664f4fa4a.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_dee338afe261c10664f4fa4a))("FactoryWithDependencies");
// #endregion with-dependencies

// #region named-function
function createDatabaseConnection(context: FactoryContext): IDatabase {
  const config = context.resolve("IDbConfig_61d7f95f");
  return new DatabaseConnection(config.connectionString);
}



const __neoCapture_Container_7669a3f3_0: IDbConfig = { connectionString: 'db://main' };

type __NeoToken_39ac5da72946e10558b9abe6<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_39ac5da72946e10558b9abe6<T extends readonly __NeoToken_39ac5da72946e10558b9abe6<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_39ac5da72946e10558b9abe6<infer V> ? V : never;
};
type __NeoOverrideEntry_39ac5da72946e10558b9abe6 = readonly [__NeoToken_39ac5da72946e10558b9abe6<unknown>, () => unknown];
type __NeoOverrideInvalid_39ac5da72946e10558b9abe6<E> = E extends __NeoOverrideEntry_39ac5da72946e10558b9abe6
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_39ac5da72946e10558b9abe6<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_39ac5da72946e10558b9abe6<E extends readonly __NeoOverrideEntry_39ac5da72946e10558b9abe6[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_39ac5da72946e10558b9abe6<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_39ac5da72946e10558b9abe6 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_39ac5da72946e10558b9abe6 {
  static __neoInstalled?: typeof NeoContainer_39ac5da72946e10558b9abe6;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_39ac5da72946e10558b9abe6.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_39ac5da72946e10558b9abe6.__neoNoListeners;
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
  
  private $O(): IDbConfig {
    return __neoCapture_Container_7669a3f3_0;
  }
  
  private $P(): unknown {
    const userFactory: (context: NeoContainer_39ac5da72946e10558b9abe6FactoryContext) => IDatabase | PromiseLike<IDatabase> = createDatabaseConnection;
    const __neoLease = __neoSharedLease(NeoContainer_39ac5da72946e10558b9abe6.$P$g(), "IDatabase", this, NeoContainer_39ac5da72946e10558b9abe6.$P$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this.$a();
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
  private static $P$p: __NeoSharedPolicy | undefined;
  private static $P$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_39ac5da72946e10558b9abe6.$P$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IDbConfig_61d7f95f", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_39ac5da72946e10558b9abe6.$P$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $P$r(host: NeoContainer_39ac5da72946e10558b9abe6, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host.$a();
  }

  // -- Accessors --
  
  private $a(): IDbConfig {
    let __neoValue: IDbConfig;
    if (this.instances.has("IDbConfig_61d7f95f")) __neoValue = this.instances.get("IDbConfig_61d7f95f") as IDbConfig;
    else {
      __neoValue = this.$O();
      this.instances.set("IDbConfig_61d7f95f", __neoValue); this._neoBorrow(__neoValue);
    }
    this.notifyResolve("IDbConfig_61d7f95f", __neoValue);
    return __neoValue;
  }
  
  private $b(): IDatabase {
    let __neoValue: IDatabase;
    if (this.instances.has("IDatabase_68edc6bd")) __neoValue = this.instances.get("IDatabase_68edc6bd") as IDatabase;
    else {
      __neoValue = this.$P() as IDatabase;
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

  private static __neoIdleSignal?: NeoContainer_39ac5da72946e10558b9abe6Signal;

  private _neoSignal(): NeoContainer_39ac5da72946e10558b9abe6Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_39ac5da72946e10558b9abe6Signal } }).AbortController;
    return NeoContainer_39ac5da72946e10558b9abe6.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_39ac5da72946e10558b9abe6 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_39ac5da72946e10558b9abe6(this.name);
  }

  public override<T>(token: __NeoToken_39ac5da72946e10558b9abe6<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_39ac5da72946e10558b9abe6<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_39ac5da72946e10558b9abe6<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_39ac5da72946e10558b9abe6.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_39ac5da72946e10558b9abe6<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "IDbConfig_61d7f95f") return this.$a();
    if (token === "IDatabase_68edc6bd") return this.$b();
    throw new NeoServiceNotFoundError_39ac5da72946e10558b9abe6(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken_39ac5da72946e10558b9abe6<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_39ac5da72946e10558b9abe6<unknown>[]>(tokens: T): __NeoValues_39ac5da72946e10558b9abe6<T>;
  public resolveMany(tokens: readonly __NeoToken_39ac5da72946e10558b9abe6<unknown>[]): unknown[] {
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
type NeoContainer_39ac5da72946e10558b9abe6AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_39ac5da72946e10558b9abe6 extends NeoContainer_39ac5da72946e10558b9abe6AsyncDisposal {}
type NeoContainer_39ac5da72946e10558b9abe6Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_39ac5da72946e10558b9abe6FactoryContext = { readonly signal: NeoContainer_39ac5da72946e10558b9abe6Signal; resolve<T>(token: __NeoToken_39ac5da72946e10558b9abe6<T>): T; resolveAll<T>(token: __NeoToken_39ac5da72946e10558b9abe6<T>): T[]; resolveMany<const T extends readonly __NeoToken_39ac5da72946e10558b9abe6<unknown>[]>(tokens: T): __NeoValues_39ac5da72946e10558b9abe6<T>; };

export const namedFunction = /* @__PURE__ */ new (NeoContainer_39ac5da72946e10558b9abe6.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_39ac5da72946e10558b9abe6))("FactoryNamed");
// #endregion named-function

// #region existing-instance
class SomeConcreteClass {
  constructor(readonly label: string) {}
}

const someInstance = new SomeConcreteClass('prebuilt');





type __NeoToken_8ff11dc1f2cc7e2d069fd5b7<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_8ff11dc1f2cc7e2d069fd5b7<T extends readonly __NeoToken_8ff11dc1f2cc7e2d069fd5b7<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_8ff11dc1f2cc7e2d069fd5b7<infer V> ? V : never;
};
type __NeoOverrideEntry_8ff11dc1f2cc7e2d069fd5b7 = readonly [__NeoToken_8ff11dc1f2cc7e2d069fd5b7<unknown>, () => unknown];
type __NeoOverrideInvalid_8ff11dc1f2cc7e2d069fd5b7<E> = E extends __NeoOverrideEntry_8ff11dc1f2cc7e2d069fd5b7
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_8ff11dc1f2cc7e2d069fd5b7<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_8ff11dc1f2cc7e2d069fd5b7<E extends readonly __NeoOverrideEntry_8ff11dc1f2cc7e2d069fd5b7[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_8ff11dc1f2cc7e2d069fd5b7<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_8ff11dc1f2cc7e2d069fd5b7 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_8ff11dc1f2cc7e2d069fd5b7 {
  static __neoInstalled?: typeof NeoContainer_8ff11dc1f2cc7e2d069fd5b7;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoNoListeners;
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
  
  private $O(): unknown {
    const userFactory: () => SomeConcreteClass | PromiseLike<SomeConcreteClass> = () => someInstance;
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "SomeConcreteClass" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private $a(): SomeConcreteClass {
    let __neoValue: SomeConcreteClass;
    if (this.instances.has(SomeConcreteClass)) __neoValue = this.instances.get(SomeConcreteClass) as SomeConcreteClass;
    else {
      __neoValue = this.$O() as SomeConcreteClass;
      this.instances.set(SomeConcreteClass, __neoValue);
    }
    this.notifyResolve(SomeConcreteClass, __neoValue);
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

  private static __neoIdleSignal?: NeoContainer_8ff11dc1f2cc7e2d069fd5b7Signal;

  private _neoSignal(): NeoContainer_8ff11dc1f2cc7e2d069fd5b7Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_8ff11dc1f2cc7e2d069fd5b7Signal } }).AbortController;
    return NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["SomeConcreteClass_1b99a7d0", SomeConcreteClass];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_8ff11dc1f2cc7e2d069fd5b7 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_8ff11dc1f2cc7e2d069fd5b7(this.name);
  }

  public override<T>(token: __NeoToken_8ff11dc1f2cc7e2d069fd5b7<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_8ff11dc1f2cc7e2d069fd5b7<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_8ff11dc1f2cc7e2d069fd5b7<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_8ff11dc1f2cc7e2d069fd5b7<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === SomeConcreteClass) return this.$a();
    const __neoPrimary = NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_8ff11dc1f2cc7e2d069fd5b7(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = SomeConcreteClass, __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken_8ff11dc1f2cc7e2d069fd5b7<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_8ff11dc1f2cc7e2d069fd5b7<unknown>[]>(tokens: T): __NeoValues_8ff11dc1f2cc7e2d069fd5b7<T>;
  public resolveMany(tokens: readonly __NeoToken_8ff11dc1f2cc7e2d069fd5b7<unknown>[]): unknown[] {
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
type NeoContainer_8ff11dc1f2cc7e2d069fd5b7AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_8ff11dc1f2cc7e2d069fd5b7 extends NeoContainer_8ff11dc1f2cc7e2d069fd5b7AsyncDisposal {}
type NeoContainer_8ff11dc1f2cc7e2d069fd5b7Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_8ff11dc1f2cc7e2d069fd5b7FactoryContext = { readonly signal: NeoContainer_8ff11dc1f2cc7e2d069fd5b7Signal; resolve<T>(token: __NeoToken_8ff11dc1f2cc7e2d069fd5b7<T>): T; resolveAll<T>(token: __NeoToken_8ff11dc1f2cc7e2d069fd5b7<T>): T[]; resolveMany<const T extends readonly __NeoToken_8ff11dc1f2cc7e2d069fd5b7<unknown>[]>(tokens: T): __NeoValues_8ff11dc1f2cc7e2d069fd5b7<T>; };

export const existingInstance = /* @__PURE__ */ new (NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_8ff11dc1f2cc7e2d069fd5b7))("FactoryExistingInstance");
// #endregion existing-instance

// #region properties
class ApiService {
  constructor(
    readonly apiUrl: string,
    readonly timeout: number,
    readonly retryCount: number,
  ) {}

  describe(): string {
    return `${this.apiUrl} ${this.timeout} ${this.retryCount}`;
  }
}

const apiUrl = "PropertyToken:ApiService.apiUrl_6accd648";
const timeout = "PropertyToken:ApiService.timeout_3b1b3552";
const retryCount = "PropertyToken:ApiService.retryCount_761479b1";





type __NeoToken_038b1f08b35bb7848c34c499<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_038b1f08b35bb7848c34c499<T extends readonly __NeoToken_038b1f08b35bb7848c34c499<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_038b1f08b35bb7848c34c499<infer V> ? V : never;
};
type __NeoOverrideEntry_038b1f08b35bb7848c34c499 = readonly [__NeoToken_038b1f08b35bb7848c34c499<unknown>, () => unknown];
type __NeoOverrideInvalid_038b1f08b35bb7848c34c499<E> = E extends __NeoOverrideEntry_038b1f08b35bb7848c34c499
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_038b1f08b35bb7848c34c499<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_038b1f08b35bb7848c34c499<E extends readonly __NeoOverrideEntry_038b1f08b35bb7848c34c499[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_038b1f08b35bb7848c34c499<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_038b1f08b35bb7848c34c499 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_038b1f08b35bb7848c34c499 {
  static __neoInstalled?: typeof NeoContainer_038b1f08b35bb7848c34c499;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_038b1f08b35bb7848c34c499.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_038b1f08b35bb7848c34c499.__neoNoListeners;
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
  
  private $O(): unknown {
    const userFactory: () => unknown = () => 'https://api.example.com';
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiService.apiUrl" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private $P(): unknown {
    const userFactory: () => unknown = () => 5000;
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiService.timeout" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private $Q(): unknown {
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
  
  private $a(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiService.apiUrl_6accd648")) __neoValue = this.instances.get("PropertyToken:ApiService.apiUrl_6accd648");
    else {
      __neoValue = this.$O();
      this.instances.set("PropertyToken:ApiService.apiUrl_6accd648", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiService.apiUrl_6accd648", __neoValue);
    return __neoValue;
  }
  
  private $b(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiService.timeout_3b1b3552")) __neoValue = this.instances.get("PropertyToken:ApiService.timeout_3b1b3552");
    else {
      __neoValue = this.$P();
      this.instances.set("PropertyToken:ApiService.timeout_3b1b3552", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiService.timeout_3b1b3552", __neoValue);
    return __neoValue;
  }
  
  private $c(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiService.retryCount_761479b1")) __neoValue = this.instances.get("PropertyToken:ApiService.retryCount_761479b1");
    else {
      __neoValue = this.$Q();
      this.instances.set("PropertyToken:ApiService.retryCount_761479b1", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiService.retryCount_761479b1", __neoValue);
    return __neoValue;
  }
  
  private $d(): InstanceType<typeof ApiService> {
    let __neoValue: InstanceType<typeof ApiService> = this.instances.get(ApiService) as InstanceType<typeof ApiService>;
    if (__neoValue === undefined) {
      __neoValue = new ApiService(this.$a() as ConstructorParameters<typeof ApiService>[0], this.$b() as ConstructorParameters<typeof ApiService>[1], this.$c() as ConstructorParameters<typeof ApiService>[2]);
      this.instances.set(ApiService, __neoValue);
    }
    this.notifyResolve(ApiService, __neoValue);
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

  private static __neoIdleSignal?: NeoContainer_038b1f08b35bb7848c34c499Signal;

  private _neoSignal(): NeoContainer_038b1f08b35bb7848c34c499Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_038b1f08b35bb7848c34c499Signal } }).AbortController;
    return NeoContainer_038b1f08b35bb7848c34c499.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_038b1f08b35bb7848c34c499.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ApiService_fa2cf845", ApiService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_038b1f08b35bb7848c34c499.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_038b1f08b35bb7848c34c499 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_038b1f08b35bb7848c34c499(this.name);
  }

  public override<T>(token: __NeoToken_038b1f08b35bb7848c34c499<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_038b1f08b35bb7848c34c499<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_038b1f08b35bb7848c34c499<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_038b1f08b35bb7848c34c499.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_038b1f08b35bb7848c34c499<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "PropertyToken:ApiService.apiUrl_6accd648") return this.$a();
    if (token === "PropertyToken:ApiService.timeout_3b1b3552") return this.$b();
    if (token === "PropertyToken:ApiService.retryCount_761479b1") return this.$c();
    if (token === ApiService) return this.$d();
    const __neoPrimary = NeoContainer_038b1f08b35bb7848c34c499.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_038b1f08b35bb7848c34c499(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken_038b1f08b35bb7848c34c499<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_038b1f08b35bb7848c34c499<unknown>[]>(tokens: T): __NeoValues_038b1f08b35bb7848c34c499<T>;
  public resolveMany(tokens: readonly __NeoToken_038b1f08b35bb7848c34c499<unknown>[]): unknown[] {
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
type NeoContainer_038b1f08b35bb7848c34c499AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_038b1f08b35bb7848c34c499 extends NeoContainer_038b1f08b35bb7848c34c499AsyncDisposal {}
type NeoContainer_038b1f08b35bb7848c34c499Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_038b1f08b35bb7848c34c499FactoryContext = { readonly signal: NeoContainer_038b1f08b35bb7848c34c499Signal; resolve<T>(token: __NeoToken_038b1f08b35bb7848c34c499<T>): T; resolveAll<T>(token: __NeoToken_038b1f08b35bb7848c34c499<T>): T[]; resolveMany<const T extends readonly __NeoToken_038b1f08b35bb7848c34c499<unknown>[]>(tokens: T): __NeoValues_038b1f08b35bb7848c34c499<T>; };

export const properties = /* @__PURE__ */ new (NeoContainer_038b1f08b35bb7848c34c499.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_038b1f08b35bb7848c34c499))("FactoryProperties");
// #endregion properties

// #region transient
let requestCount = 0;





type __NeoToken_ae1ccf4f4df07756e767f445<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_ae1ccf4f4df07756e767f445<T extends readonly __NeoToken_ae1ccf4f4df07756e767f445<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_ae1ccf4f4df07756e767f445<infer V> ? V : never;
};
type __NeoOverrideEntry_ae1ccf4f4df07756e767f445 = readonly [__NeoToken_ae1ccf4f4df07756e767f445<unknown>, () => unknown];
type __NeoOverrideInvalid_ae1ccf4f4df07756e767f445<E> = E extends __NeoOverrideEntry_ae1ccf4f4df07756e767f445
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_ae1ccf4f4df07756e767f445<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_ae1ccf4f4df07756e767f445<E extends readonly __NeoOverrideEntry_ae1ccf4f4df07756e767f445[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_ae1ccf4f4df07756e767f445<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_ae1ccf4f4df07756e767f445 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_ae1ccf4f4df07756e767f445 {
  static __neoInstalled?: typeof NeoContainer_ae1ccf4f4df07756e767f445;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_ae1ccf4f4df07756e767f445.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_ae1ccf4f4df07756e767f445.__neoNoListeners;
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
  
  private $O(): unknown {
    const userFactory: () => IRequest | PromiseLike<IRequest> = () => ({ id: `request-${(requestCount += 1)}` });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IRequest" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private $a(): IRequest {
    const __neoValue: IRequest = this.$O() as IRequest;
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

  private static __neoIdleSignal?: NeoContainer_ae1ccf4f4df07756e767f445Signal;

  private _neoSignal(): NeoContainer_ae1ccf4f4df07756e767f445Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_ae1ccf4f4df07756e767f445Signal } }).AbortController;
    return NeoContainer_ae1ccf4f4df07756e767f445.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_ae1ccf4f4df07756e767f445 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_ae1ccf4f4df07756e767f445(this.name);
  }

  public override<T>(token: __NeoToken_ae1ccf4f4df07756e767f445<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_ae1ccf4f4df07756e767f445<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_ae1ccf4f4df07756e767f445<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_ae1ccf4f4df07756e767f445.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_ae1ccf4f4df07756e767f445<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "IRequest_ecb172c8") return this.$a();
    throw new NeoServiceNotFoundError_ae1ccf4f4df07756e767f445(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_ae1ccf4f4df07756e767f445<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_ae1ccf4f4df07756e767f445<unknown>[]>(tokens: T): __NeoValues_ae1ccf4f4df07756e767f445<T>;
  public resolveMany(tokens: readonly __NeoToken_ae1ccf4f4df07756e767f445<unknown>[]): unknown[] {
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
type NeoContainer_ae1ccf4f4df07756e767f445AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_ae1ccf4f4df07756e767f445 extends NeoContainer_ae1ccf4f4df07756e767f445AsyncDisposal {}
type NeoContainer_ae1ccf4f4df07756e767f445Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_ae1ccf4f4df07756e767f445FactoryContext = { readonly signal: NeoContainer_ae1ccf4f4df07756e767f445Signal; resolve<T>(token: __NeoToken_ae1ccf4f4df07756e767f445<T>): T; resolveAll<T>(token: __NeoToken_ae1ccf4f4df07756e767f445<T>): T[]; resolveMany<const T extends readonly __NeoToken_ae1ccf4f4df07756e767f445<unknown>[]>(tokens: T): __NeoValues_ae1ccf4f4df07756e767f445<T>; };

export const transient = /* @__PURE__ */ new (NeoContainer_ae1ccf4f4df07756e767f445.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_ae1ccf4f4df07756e767f445))("FactoryTransient");
// #endregion transient

// #region typed-factory
const loggedConfig: Factory<ILoggedConfig> = (context) => ({
  apiUrl: 'http://localhost',
  logger: context.resolve("ILogger_aa8ca248"),
});





type __NeoToken_a159bf755bf75a502656c3ea<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_a159bf755bf75a502656c3ea<T extends readonly __NeoToken_a159bf755bf75a502656c3ea<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_a159bf755bf75a502656c3ea<infer V> ? V : never;
};
type __NeoOverrideEntry_a159bf755bf75a502656c3ea = readonly [__NeoToken_a159bf755bf75a502656c3ea<unknown>, () => unknown];
type __NeoOverrideInvalid_a159bf755bf75a502656c3ea<E> = E extends __NeoOverrideEntry_a159bf755bf75a502656c3ea
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_a159bf755bf75a502656c3ea<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_a159bf755bf75a502656c3ea<E extends readonly __NeoOverrideEntry_a159bf755bf75a502656c3ea[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_a159bf755bf75a502656c3ea<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_a159bf755bf75a502656c3ea extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_a159bf755bf75a502656c3ea {
  static __neoInstalled?: typeof NeoContainer_a159bf755bf75a502656c3ea;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_a159bf755bf75a502656c3ea.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_a159bf755bf75a502656c3ea.__neoNoListeners;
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
  
  private $O(): unknown {
    const userFactory: (context: NeoContainer_a159bf755bf75a502656c3eaFactoryContext) => ILoggedConfig | PromiseLike<ILoggedConfig> = loggedConfig;
    const __neoLease = __neoSharedLease(NeoContainer_a159bf755bf75a502656c3ea.$O$g(), "ILoggedConfig", this, NeoContainer_a159bf755bf75a502656c3ea.$O$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this.$a();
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
  private static $O$p: __NeoSharedPolicy | undefined;
  private static $O$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_a159bf755bf75a502656c3ea.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_a159bf755bf75a502656c3ea.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_a159bf755bf75a502656c3ea, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host.$a();
  }

  // -- Accessors --
  
  private $a(): InstanceType<typeof ConsoleLogger> {
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("ILogger_aa8ca248") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("ILogger_aa8ca248", __neoValue);
    }
    this.notifyResolve("ILogger_aa8ca248", __neoValue);
    return __neoValue;
  }
  
  private $b(): ILoggedConfig {
    let __neoValue: ILoggedConfig;
    if (this.instances.has("ILoggedConfig_86c11ace")) __neoValue = this.instances.get("ILoggedConfig_86c11ace") as ILoggedConfig;
    else {
      __neoValue = this.$O() as ILoggedConfig;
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

  private static __neoIdleSignal?: NeoContainer_a159bf755bf75a502656c3eaSignal;

  private _neoSignal(): NeoContainer_a159bf755bf75a502656c3eaSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_a159bf755bf75a502656c3eaSignal } }).AbortController;
    return NeoContainer_a159bf755bf75a502656c3ea.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_a159bf755bf75a502656c3ea {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_a159bf755bf75a502656c3ea(this.name);
  }

  public override<T>(token: __NeoToken_a159bf755bf75a502656c3ea<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_a159bf755bf75a502656c3ea<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_a159bf755bf75a502656c3ea<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_a159bf755bf75a502656c3ea.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_a159bf755bf75a502656c3ea<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "ILogger_aa8ca248") return this.$a();
    if (token === "ILoggedConfig_86c11ace") return this.$b();
    throw new NeoServiceNotFoundError_a159bf755bf75a502656c3ea(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken_a159bf755bf75a502656c3ea<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_a159bf755bf75a502656c3ea<unknown>[]>(tokens: T): __NeoValues_a159bf755bf75a502656c3ea<T>;
  public resolveMany(tokens: readonly __NeoToken_a159bf755bf75a502656c3ea<unknown>[]): unknown[] {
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
type NeoContainer_a159bf755bf75a502656c3eaAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_a159bf755bf75a502656c3ea extends NeoContainer_a159bf755bf75a502656c3eaAsyncDisposal {}
type NeoContainer_a159bf755bf75a502656c3eaSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_a159bf755bf75a502656c3eaFactoryContext = { readonly signal: NeoContainer_a159bf755bf75a502656c3eaSignal; resolve<T>(token: __NeoToken_a159bf755bf75a502656c3ea<T>): T; resolveAll<T>(token: __NeoToken_a159bf755bf75a502656c3ea<T>): T[]; resolveMany<const T extends readonly __NeoToken_a159bf755bf75a502656c3ea<unknown>[]>(tokens: T): __NeoValues_a159bf755bf75a502656c3ea<T>; };

export const typedFactory = /* @__PURE__ */ new (NeoContainer_a159bf755bf75a502656c3ea.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_a159bf755bf75a502656c3ea))("FactoryTyped");
// #endregion typed-factory

// #region all-dependency




type __NeoToken_f2b0852b098cf0edd9ea359c<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_f2b0852b098cf0edd9ea359c<T extends readonly __NeoToken_f2b0852b098cf0edd9ea359c<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_f2b0852b098cf0edd9ea359c<infer V> ? V : never;
};
type __NeoOverrideEntry_f2b0852b098cf0edd9ea359c = readonly [__NeoToken_f2b0852b098cf0edd9ea359c<unknown>, () => unknown];
type __NeoOverrideInvalid_f2b0852b098cf0edd9ea359c<E> = E extends __NeoOverrideEntry_f2b0852b098cf0edd9ea359c
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_f2b0852b098cf0edd9ea359c<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_f2b0852b098cf0edd9ea359c<E extends readonly __NeoOverrideEntry_f2b0852b098cf0edd9ea359c[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_f2b0852b098cf0edd9ea359c<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_f2b0852b098cf0edd9ea359c extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_f2b0852b098cf0edd9ea359c {
  static __neoInstalled?: typeof NeoContainer_f2b0852b098cf0edd9ea359c;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_f2b0852b098cf0edd9ea359c.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_f2b0852b098cf0edd9ea359c.__neoNoListeners;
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
  
  private $O(): unknown {
    const userFactory: (context: NeoContainer_f2b0852b098cf0edd9ea359cFactoryContext) => Pipeline | PromiseLike<Pipeline> = (context) => new Pipeline(context.resolveAll("IMiddleware_585deb68"));
    const __neoLease = __neoSharedLease(NeoContainer_f2b0852b098cf0edd9ea359c.$O$g(), "Pipeline", this, NeoContainer_f2b0852b098cf0edd9ea359c.$O$r, this._neoSignal);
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
  private static $O$p: __NeoSharedPolicy | undefined;
  private static $O$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_f2b0852b098cf0edd9ea359c.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IMiddleware_585deb68", "all"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_f2b0852b098cf0edd9ea359c.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_f2b0852b098cf0edd9ea359c, token: unknown, all: boolean): unknown {
    if (all) return host._resolveAllInternal(token);
    return host._resolveInternal(token);
  }
  
  private $P(): unknown {
    const userFactory: () => IMiddleware | PromiseLike<IMiddleware> = () => ({ name: 'auth' });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IMiddleware" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private $Q(): unknown {
    const userFactory: () => IMiddleware | PromiseLike<IMiddleware> = () => ({ name: 'log' });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IMiddleware" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private $a(): Pipeline {
    let __neoValue: Pipeline;
    if (this.instances.has(Pipeline)) __neoValue = this.instances.get(Pipeline) as Pipeline;
    else {
      __neoValue = this.$O() as Pipeline;
      this.instances.set(Pipeline, __neoValue);
    }
    this.notifyResolve(Pipeline, __neoValue);
    return __neoValue;
  }
  
  private $u(): IMiddleware {
    const k = "sources/new-api-factories/factories.ts:5475#0";
    if (this.instances.has(k)) return this.instances.get(k) as IMiddleware;
    const inst = this.$P() as IMiddleware;
    this.instances.set(k, inst);
    return inst;
  }
  
  private $v(): IMiddleware {
    const k = "sources/new-api-factories/factories.ts:5604#1";
    if (this.instances.has(k)) return this.instances.get(k) as IMiddleware;
    const inst = this.$Q() as IMiddleware;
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

  private static __neoIdleSignal?: NeoContainer_f2b0852b098cf0edd9ea359cSignal;

  private _neoSignal(): NeoContainer_f2b0852b098cf0edd9ea359cSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_f2b0852b098cf0edd9ea359cSignal } }).AbortController;
    return NeoContainer_f2b0852b098cf0edd9ea359c.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_f2b0852b098cf0edd9ea359c.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Pipeline_78b4d5a7", Pipeline];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_f2b0852b098cf0edd9ea359c.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_f2b0852b098cf0edd9ea359c {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_f2b0852b098cf0edd9ea359c(this.name);
  }

  public override<T>(token: __NeoToken_f2b0852b098cf0edd9ea359c<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_f2b0852b098cf0edd9ea359c<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_f2b0852b098cf0edd9ea359c<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_f2b0852b098cf0edd9ea359c.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_f2b0852b098cf0edd9ea359c<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    if (token === "IMiddleware_585deb68") { const __neoMulti = new Error('NEO_MULTI_REQUIRES_RESOLVE_ALL: [' + this.name + '] use resolveAll') as Error & { code: string }; __neoMulti.code = 'NEO_MULTI_REQUIRES_RESOLVE_ALL'; throw __neoMulti; }
    
    if (token === Pipeline) return this.$a();
    const __neoPrimary = NeoContainer_f2b0852b098cf0edd9ea359c.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_f2b0852b098cf0edd9ea359c(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = Pipeline, __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = "sources/new-api-factories/factories.ts:5475#0", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = "sources/new-api-factories/factories.ts:5604#1", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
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

  public resolveAll<T>(token: __NeoToken_f2b0852b098cf0edd9ea359c<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_f2b0852b098cf0edd9ea359c<unknown>[]>(tokens: T): __NeoValues_f2b0852b098cf0edd9ea359c<T>;
  public resolveMany(tokens: readonly __NeoToken_f2b0852b098cf0edd9ea359c<unknown>[]): unknown[] {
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
    if (token === "IMiddleware_585deb68") { const __neoAll = [this.$u(), this.$v()]; for (const __neoNoted of __neoAll) this.notifyResolve(token, __neoNoted); return __neoAll.slice(); }
    return [];
  }

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_f2b0852b098cf0edd9ea359cAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_f2b0852b098cf0edd9ea359c extends NeoContainer_f2b0852b098cf0edd9ea359cAsyncDisposal {}
type NeoContainer_f2b0852b098cf0edd9ea359cSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_f2b0852b098cf0edd9ea359cFactoryContext = { readonly signal: NeoContainer_f2b0852b098cf0edd9ea359cSignal; resolve<T>(token: __NeoToken_f2b0852b098cf0edd9ea359c<T>): T; resolveAll<T>(token: __NeoToken_f2b0852b098cf0edd9ea359c<T>): T[]; resolveMany<const T extends readonly __NeoToken_f2b0852b098cf0edd9ea359c<unknown>[]>(tokens: T): __NeoValues_f2b0852b098cf0edd9ea359c<T>; };

export const allDependency = /* @__PURE__ */ new (NeoContainer_f2b0852b098cf0edd9ea359c.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_f2b0852b098cf0edd9ea359c))("FactoryAll");
// #endregion all-dependency

// #region combined
class ApiClientService {
  constructor(
    private logger: ILogger,
    private http: IHttpClient,
    private baseUrl: string,
    private pause: number,
  ) {}

  describe(): string {
    return `${this.logger.kind} ${this.baseUrl} ${this.pause}`;
  }
}

const baseUrl = "PropertyToken:ApiClientService.baseUrl_d4c99443";
const pause = "PropertyToken:ApiClientService.pause_d61ea638";





type __NeoToken_2e75c69ff3637a623945b9de<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_2e75c69ff3637a623945b9de<T extends readonly __NeoToken_2e75c69ff3637a623945b9de<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_2e75c69ff3637a623945b9de<infer V> ? V : never;
};
type __NeoOverrideEntry_2e75c69ff3637a623945b9de = readonly [__NeoToken_2e75c69ff3637a623945b9de<unknown>, () => unknown];
type __NeoOverrideInvalid_2e75c69ff3637a623945b9de<E> = E extends __NeoOverrideEntry_2e75c69ff3637a623945b9de
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_2e75c69ff3637a623945b9de<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_2e75c69ff3637a623945b9de<E extends readonly __NeoOverrideEntry_2e75c69ff3637a623945b9de[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_2e75c69ff3637a623945b9de<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_2e75c69ff3637a623945b9de extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_2e75c69ff3637a623945b9de {
  static __neoInstalled?: typeof NeoContainer_2e75c69ff3637a623945b9de;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_2e75c69ff3637a623945b9de.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_2e75c69ff3637a623945b9de.__neoNoListeners;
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
  
  private $O(): unknown {
    const userFactory: (context: NeoContainer_2e75c69ff3637a623945b9deFactoryContext) => IHttpClient | PromiseLike<IHttpClient> = (context) => {
        const logger = context.resolve("ILogger_aa8ca248");
        return new HttpClient(logger, 'http://localhost');
      };
    const __neoLease = __neoSharedLease(NeoContainer_2e75c69ff3637a623945b9de.$O$g(), "IHttpClient", this, NeoContainer_2e75c69ff3637a623945b9de.$O$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this.$a();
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
  private static $O$p: __NeoSharedPolicy | undefined;
  private static $O$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_2e75c69ff3637a623945b9de.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_2e75c69ff3637a623945b9de.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_2e75c69ff3637a623945b9de, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host.$a();
  }
  
  private $P(): unknown {
    const userFactory: () => unknown = () => 'http://localhost';
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiClientService.baseUrl" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private $Q(): unknown {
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
  
  private $a(): InstanceType<typeof ConsoleLogger> {
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("ILogger_aa8ca248") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("ILogger_aa8ca248", __neoValue);
    }
    this.notifyResolve("ILogger_aa8ca248", __neoValue);
    return __neoValue;
  }
  
  private $b(): IHttpClient {
    let __neoValue: IHttpClient;
    if (this.instances.has("IHttpClient_966e9872")) __neoValue = this.instances.get("IHttpClient_966e9872") as IHttpClient;
    else {
      __neoValue = this.$O() as IHttpClient;
      this.instances.set("IHttpClient_966e9872", __neoValue);
    }
    this.notifyResolve("IHttpClient_966e9872", __neoValue);
    return __neoValue;
  }
  
  private $c(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiClientService.baseUrl_d4c99443")) __neoValue = this.instances.get("PropertyToken:ApiClientService.baseUrl_d4c99443");
    else {
      __neoValue = this.$P();
      this.instances.set("PropertyToken:ApiClientService.baseUrl_d4c99443", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiClientService.baseUrl_d4c99443", __neoValue);
    return __neoValue;
  }
  
  private $d(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiClientService.pause_d61ea638")) __neoValue = this.instances.get("PropertyToken:ApiClientService.pause_d61ea638");
    else {
      __neoValue = this.$Q();
      this.instances.set("PropertyToken:ApiClientService.pause_d61ea638", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiClientService.pause_d61ea638", __neoValue);
    return __neoValue;
  }
  
  private $e(): InstanceType<typeof ApiClientService> {
    let __neoValue: InstanceType<typeof ApiClientService> = this.instances.get(ApiClientService) as InstanceType<typeof ApiClientService>;
    if (__neoValue === undefined) {
      __neoValue = new ApiClientService(this.$a(), this.$b(), this.$c() as ConstructorParameters<typeof ApiClientService>[2], this.$d() as ConstructorParameters<typeof ApiClientService>[3]);
      this.instances.set(ApiClientService, __neoValue);
    }
    this.notifyResolve(ApiClientService, __neoValue);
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

  private static __neoIdleSignal?: NeoContainer_2e75c69ff3637a623945b9deSignal;

  private _neoSignal(): NeoContainer_2e75c69ff3637a623945b9deSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_2e75c69ff3637a623945b9deSignal } }).AbortController;
    return NeoContainer_2e75c69ff3637a623945b9de.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_2e75c69ff3637a623945b9de.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ApiClientService_de7fe1ea", ApiClientService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_2e75c69ff3637a623945b9de.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_2e75c69ff3637a623945b9de {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_2e75c69ff3637a623945b9de(this.name);
  }

  public override<T>(token: __NeoToken_2e75c69ff3637a623945b9de<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_2e75c69ff3637a623945b9de<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_2e75c69ff3637a623945b9de<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_2e75c69ff3637a623945b9de.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_2e75c69ff3637a623945b9de<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "ILogger_aa8ca248") return this.$a();
    if (token === "IHttpClient_966e9872") return this.$b();
    if (token === "PropertyToken:ApiClientService.baseUrl_d4c99443") return this.$c();
    if (token === "PropertyToken:ApiClientService.pause_d61ea638") return this.$d();
    if (token === ApiClientService) return this.$e();
    const __neoPrimary = NeoContainer_2e75c69ff3637a623945b9de.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_2e75c69ff3637a623945b9de(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken_2e75c69ff3637a623945b9de<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_2e75c69ff3637a623945b9de<unknown>[]>(tokens: T): __NeoValues_2e75c69ff3637a623945b9de<T>;
  public resolveMany(tokens: readonly __NeoToken_2e75c69ff3637a623945b9de<unknown>[]): unknown[] {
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
type NeoContainer_2e75c69ff3637a623945b9deAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_2e75c69ff3637a623945b9de extends NeoContainer_2e75c69ff3637a623945b9deAsyncDisposal {}
type NeoContainer_2e75c69ff3637a623945b9deSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_2e75c69ff3637a623945b9deFactoryContext = { readonly signal: NeoContainer_2e75c69ff3637a623945b9deSignal; resolve<T>(token: __NeoToken_2e75c69ff3637a623945b9de<T>): T; resolveAll<T>(token: __NeoToken_2e75c69ff3637a623945b9de<T>): T[]; resolveMany<const T extends readonly __NeoToken_2e75c69ff3637a623945b9de<unknown>[]>(tokens: T): __NeoValues_2e75c69ff3637a623945b9de<T>; };

export const combined = /* @__PURE__ */ new (NeoContainer_2e75c69ff3637a623945b9de.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_2e75c69ff3637a623945b9de))("AppContainer");
// #endregion combined

export async function run() {
  const first = transient.resolve("IRequest_ecb172c8").id;
  const second = transient.resolve("IRequest_ecb172c8").id;
  const typed = typedFactory.resolve("ILoggedConfig_86c11ace");
  const result = {
    arrow: arrow.resolve("IConfig_819caac2").apiUrl,
    withDependencies: withDependencies.resolve("IHttpClient_966e9872").describe(),
    namedFunction: namedFunction.resolve("IDatabase_68edc6bd").status(),
    existingInstance: existingInstance.resolve(SomeConcreteClass).label,
    properties: properties.resolve(ApiService).describe(),
    transient: [first, second],
    typedFactory: `${typed.apiUrl} logs through ${typed.logger.kind}`,
    allDependency: allDependency.resolve(Pipeline).names(),
    combined: combined.resolve(ApiClientService).describe(),
  };
  for (const container of [arrow, withDependencies, namedFunction, existingInstance, properties, transient, typedFactory, allDependency, combined]) {
    await container.destroy();
  }
  return result;
}
