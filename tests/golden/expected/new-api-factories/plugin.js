// #region imports
import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
import type { Factory, FactoryContext } from '@djodjonx/neosyringe';
// #endregion imports

// The guides include the regions below one by one. The types they use are declared here.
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

interface IRequest {
  id: string;
}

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




type __NeoToken_8f72c7814bac56b00229cbc8<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_8f72c7814bac56b00229cbc8<T extends readonly __NeoToken_8f72c7814bac56b00229cbc8<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_8f72c7814bac56b00229cbc8<infer V> ? V : never;
};
type __NeoOverrideEntry_8f72c7814bac56b00229cbc8 = readonly [__NeoToken_8f72c7814bac56b00229cbc8<unknown>, () => unknown];
type __NeoOverrideInvalid_8f72c7814bac56b00229cbc8<E> = E extends __NeoOverrideEntry_8f72c7814bac56b00229cbc8
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_8f72c7814bac56b00229cbc8<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_8f72c7814bac56b00229cbc8<E extends readonly __NeoOverrideEntry_8f72c7814bac56b00229cbc8[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_8f72c7814bac56b00229cbc8<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_8f72c7814bac56b00229cbc8 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_8f72c7814bac56b00229cbc8 {
  static __neoInstalled?: typeof NeoContainer_8f72c7814bac56b00229cbc8;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_8f72c7814bac56b00229cbc8.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_8f72c7814bac56b00229cbc8.__neoNoListeners;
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

  private static __neoIdleSignal?: NeoContainer_8f72c7814bac56b00229cbc8Signal;

  private _neoSignal(): NeoContainer_8f72c7814bac56b00229cbc8Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_8f72c7814bac56b00229cbc8Signal } }).AbortController;
    return NeoContainer_8f72c7814bac56b00229cbc8.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_8f72c7814bac56b00229cbc8 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_8f72c7814bac56b00229cbc8(this.name);
  }

  public override<T>(token: __NeoToken_8f72c7814bac56b00229cbc8<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_8f72c7814bac56b00229cbc8<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_8f72c7814bac56b00229cbc8<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_8f72c7814bac56b00229cbc8.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_8f72c7814bac56b00229cbc8<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "IConfig_819caac2") return this.$a();
    throw new NeoServiceNotFoundError_8f72c7814bac56b00229cbc8(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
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

  public resolveAll<T>(token: __NeoToken_8f72c7814bac56b00229cbc8<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_8f72c7814bac56b00229cbc8<unknown>[]>(tokens: T): __NeoValues_8f72c7814bac56b00229cbc8<T>;
  public resolveMany(tokens: readonly __NeoToken_8f72c7814bac56b00229cbc8<unknown>[]): unknown[] {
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
type NeoContainer_8f72c7814bac56b00229cbc8AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_8f72c7814bac56b00229cbc8 extends NeoContainer_8f72c7814bac56b00229cbc8AsyncDisposal {}
type NeoContainer_8f72c7814bac56b00229cbc8Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_8f72c7814bac56b00229cbc8FactoryContext = { readonly signal: NeoContainer_8f72c7814bac56b00229cbc8Signal; resolve<T>(token: __NeoToken_8f72c7814bac56b00229cbc8<T>): T; resolveAll<T>(token: __NeoToken_8f72c7814bac56b00229cbc8<T>): T[]; resolveMany<const T extends readonly __NeoToken_8f72c7814bac56b00229cbc8<unknown>[]>(tokens: T): __NeoValues_8f72c7814bac56b00229cbc8<T>; };

export const arrow = /* @__PURE__ */ new (NeoContainer_8f72c7814bac56b00229cbc8.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_8f72c7814bac56b00229cbc8))("FactoryArrow");
// #endregion arrow

// #region with-dependencies




type __NeoToken_82ef5a7f4303f4aed17edc20<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_82ef5a7f4303f4aed17edc20<T extends readonly __NeoToken_82ef5a7f4303f4aed17edc20<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_82ef5a7f4303f4aed17edc20<infer V> ? V : never;
};
type __NeoOverrideEntry_82ef5a7f4303f4aed17edc20 = readonly [__NeoToken_82ef5a7f4303f4aed17edc20<unknown>, () => unknown];
type __NeoOverrideInvalid_82ef5a7f4303f4aed17edc20<E> = E extends __NeoOverrideEntry_82ef5a7f4303f4aed17edc20
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_82ef5a7f4303f4aed17edc20<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_82ef5a7f4303f4aed17edc20<E extends readonly __NeoOverrideEntry_82ef5a7f4303f4aed17edc20[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_82ef5a7f4303f4aed17edc20<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_82ef5a7f4303f4aed17edc20 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_82ef5a7f4303f4aed17edc20 {
  static __neoInstalled?: typeof NeoContainer_82ef5a7f4303f4aed17edc20;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_82ef5a7f4303f4aed17edc20.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_82ef5a7f4303f4aed17edc20.__neoNoListeners;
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
    const userFactory: (context: NeoContainer_82ef5a7f4303f4aed17edc20FactoryContext) => IHttpClient | PromiseLike<IHttpClient> = (context) => {
        const config = context.resolve("IConfig_819caac2");
        const logger = context.resolve("ILogger_aa8ca248");
        return new HttpClient(logger, config.apiUrl);
      };
    const __neoLease = __neoSharedLease(NeoContainer_82ef5a7f4303f4aed17edc20.$P$g(), "IHttpClient", this, NeoContainer_82ef5a7f4303f4aed17edc20.$P$r, this._neoSignal);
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
    const __neoStored = NeoContainer_82ef5a7f4303f4aed17edc20.$P$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IConfig_819caac2", "simple"], ["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_82ef5a7f4303f4aed17edc20.$P$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $P$r(host: NeoContainer_82ef5a7f4303f4aed17edc20, token: unknown, all: boolean): unknown {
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

  private static __neoIdleSignal?: NeoContainer_82ef5a7f4303f4aed17edc20Signal;

  private _neoSignal(): NeoContainer_82ef5a7f4303f4aed17edc20Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_82ef5a7f4303f4aed17edc20Signal } }).AbortController;
    return NeoContainer_82ef5a7f4303f4aed17edc20.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_82ef5a7f4303f4aed17edc20 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_82ef5a7f4303f4aed17edc20(this.name);
  }

  public override<T>(token: __NeoToken_82ef5a7f4303f4aed17edc20<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_82ef5a7f4303f4aed17edc20<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_82ef5a7f4303f4aed17edc20<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_82ef5a7f4303f4aed17edc20.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_82ef5a7f4303f4aed17edc20<T>): T;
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
    throw new NeoServiceNotFoundError_82ef5a7f4303f4aed17edc20(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
    }
    return __neoInst;
  }

  private _neoLateEnd(__neoResult: unknown, __neoErrors: unknown[], __neoLost: unknown[], __neoKey: unknown): Promise<unknown> | undefined {
    if (!(__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function')) return undefined;
    return Promise.resolve(__neoResult).then(undefined, (__neoDisposeError: unknown) => { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); });
  }

  public resolveAll<T>(token: __NeoToken_82ef5a7f4303f4aed17edc20<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_82ef5a7f4303f4aed17edc20<unknown>[]>(tokens: T): __NeoValues_82ef5a7f4303f4aed17edc20<T>;
  public resolveMany(tokens: readonly __NeoToken_82ef5a7f4303f4aed17edc20<unknown>[]): unknown[] {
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
type NeoContainer_82ef5a7f4303f4aed17edc20AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_82ef5a7f4303f4aed17edc20 extends NeoContainer_82ef5a7f4303f4aed17edc20AsyncDisposal {}
type NeoContainer_82ef5a7f4303f4aed17edc20Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_82ef5a7f4303f4aed17edc20FactoryContext = { readonly signal: NeoContainer_82ef5a7f4303f4aed17edc20Signal; resolve<T>(token: __NeoToken_82ef5a7f4303f4aed17edc20<T>): T; resolveAll<T>(token: __NeoToken_82ef5a7f4303f4aed17edc20<T>): T[]; resolveMany<const T extends readonly __NeoToken_82ef5a7f4303f4aed17edc20<unknown>[]>(tokens: T): __NeoValues_82ef5a7f4303f4aed17edc20<T>; };

export const withDependencies = /* @__PURE__ */ new (NeoContainer_82ef5a7f4303f4aed17edc20.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_82ef5a7f4303f4aed17edc20))("FactoryWithDependencies");
// #endregion with-dependencies

// #region named-function
function createDatabaseConnection(context: FactoryContext): IDatabase {
  const config = context.resolve("IDbConfig_61d7f95f");
  return new DatabaseConnection(config.connectionString);
}



const __neoCapture_Container_43fe82d9_0: IDbConfig = { connectionString: 'db://main' };

type __NeoToken_451ffafed158138b9f050bbc<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_451ffafed158138b9f050bbc<T extends readonly __NeoToken_451ffafed158138b9f050bbc<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_451ffafed158138b9f050bbc<infer V> ? V : never;
};
type __NeoOverrideEntry_451ffafed158138b9f050bbc = readonly [__NeoToken_451ffafed158138b9f050bbc<unknown>, () => unknown];
type __NeoOverrideInvalid_451ffafed158138b9f050bbc<E> = E extends __NeoOverrideEntry_451ffafed158138b9f050bbc
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_451ffafed158138b9f050bbc<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_451ffafed158138b9f050bbc<E extends readonly __NeoOverrideEntry_451ffafed158138b9f050bbc[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_451ffafed158138b9f050bbc<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_451ffafed158138b9f050bbc extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_451ffafed158138b9f050bbc {
  static __neoInstalled?: typeof NeoContainer_451ffafed158138b9f050bbc;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_451ffafed158138b9f050bbc.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_451ffafed158138b9f050bbc.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = new WeakSet<object>(((__neoSeeds: readonly unknown[]) => __neoSeeds.filter((__neoHeld): __neoHeld is object => (typeof __neoHeld === 'object' && __neoHeld !== null) || typeof __neoHeld === 'function'))([__neoCapture_Container_43fe82d9_0]));
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  
  private $O(): IDbConfig {
    return __neoCapture_Container_43fe82d9_0;
  }
  
  private $P(): unknown {
    const userFactory: (context: NeoContainer_451ffafed158138b9f050bbcFactoryContext) => IDatabase | PromiseLike<IDatabase> = createDatabaseConnection;
    const __neoLease = __neoSharedLease(NeoContainer_451ffafed158138b9f050bbc.$P$g(), "IDatabase", this, NeoContainer_451ffafed158138b9f050bbc.$P$r, this._neoSignal);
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
    const __neoStored = NeoContainer_451ffafed158138b9f050bbc.$P$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IDbConfig_61d7f95f", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_451ffafed158138b9f050bbc.$P$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $P$r(host: NeoContainer_451ffafed158138b9f050bbc, token: unknown, all: boolean): unknown {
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

  private static __neoIdleSignal?: NeoContainer_451ffafed158138b9f050bbcSignal;

  private _neoSignal(): NeoContainer_451ffafed158138b9f050bbcSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_451ffafed158138b9f050bbcSignal } }).AbortController;
    return NeoContainer_451ffafed158138b9f050bbc.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_451ffafed158138b9f050bbc {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_451ffafed158138b9f050bbc(this.name);
  }

  public override<T>(token: __NeoToken_451ffafed158138b9f050bbc<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_451ffafed158138b9f050bbc<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_451ffafed158138b9f050bbc<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_451ffafed158138b9f050bbc.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_451ffafed158138b9f050bbc<T>): T;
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
    throw new NeoServiceNotFoundError_451ffafed158138b9f050bbc(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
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

  public resolveAll<T>(token: __NeoToken_451ffafed158138b9f050bbc<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_451ffafed158138b9f050bbc<unknown>[]>(tokens: T): __NeoValues_451ffafed158138b9f050bbc<T>;
  public resolveMany(tokens: readonly __NeoToken_451ffafed158138b9f050bbc<unknown>[]): unknown[] {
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
type NeoContainer_451ffafed158138b9f050bbcAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_451ffafed158138b9f050bbc extends NeoContainer_451ffafed158138b9f050bbcAsyncDisposal {}
type NeoContainer_451ffafed158138b9f050bbcSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_451ffafed158138b9f050bbcFactoryContext = { readonly signal: NeoContainer_451ffafed158138b9f050bbcSignal; resolve<T>(token: __NeoToken_451ffafed158138b9f050bbc<T>): T; resolveAll<T>(token: __NeoToken_451ffafed158138b9f050bbc<T>): T[]; resolveMany<const T extends readonly __NeoToken_451ffafed158138b9f050bbc<unknown>[]>(tokens: T): __NeoValues_451ffafed158138b9f050bbc<T>; };

export const namedFunction = /* @__PURE__ */ new (NeoContainer_451ffafed158138b9f050bbc.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_451ffafed158138b9f050bbc))("FactoryNamed");
// #endregion named-function

// #region existing-instance
class SomeConcreteClass {
  constructor(readonly label: string) {}
}

const someInstance = new SomeConcreteClass('prebuilt');





type __NeoToken_fc4aff45bdbfcf5424c71ee6<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_fc4aff45bdbfcf5424c71ee6<T extends readonly __NeoToken_fc4aff45bdbfcf5424c71ee6<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_fc4aff45bdbfcf5424c71ee6<infer V> ? V : never;
};
type __NeoOverrideEntry_fc4aff45bdbfcf5424c71ee6 = readonly [__NeoToken_fc4aff45bdbfcf5424c71ee6<unknown>, () => unknown];
type __NeoOverrideInvalid_fc4aff45bdbfcf5424c71ee6<E> = E extends __NeoOverrideEntry_fc4aff45bdbfcf5424c71ee6
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_fc4aff45bdbfcf5424c71ee6<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_fc4aff45bdbfcf5424c71ee6<E extends readonly __NeoOverrideEntry_fc4aff45bdbfcf5424c71ee6[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_fc4aff45bdbfcf5424c71ee6<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_fc4aff45bdbfcf5424c71ee6 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_fc4aff45bdbfcf5424c71ee6 {
  static __neoInstalled?: typeof NeoContainer_fc4aff45bdbfcf5424c71ee6;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_fc4aff45bdbfcf5424c71ee6.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_fc4aff45bdbfcf5424c71ee6.__neoNoListeners;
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

  private static __neoIdleSignal?: NeoContainer_fc4aff45bdbfcf5424c71ee6Signal;

  private _neoSignal(): NeoContainer_fc4aff45bdbfcf5424c71ee6Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_fc4aff45bdbfcf5424c71ee6Signal } }).AbortController;
    return NeoContainer_fc4aff45bdbfcf5424c71ee6.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_fc4aff45bdbfcf5424c71ee6 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_fc4aff45bdbfcf5424c71ee6(this.name);
  }

  public override<T>(token: __NeoToken_fc4aff45bdbfcf5424c71ee6<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_fc4aff45bdbfcf5424c71ee6<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_fc4aff45bdbfcf5424c71ee6<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_fc4aff45bdbfcf5424c71ee6.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_fc4aff45bdbfcf5424c71ee6<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === SomeConcreteClass) return this.$a();
    throw new NeoServiceNotFoundError_fc4aff45bdbfcf5424c71ee6(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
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

  public resolveAll<T>(token: __NeoToken_fc4aff45bdbfcf5424c71ee6<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_fc4aff45bdbfcf5424c71ee6<unknown>[]>(tokens: T): __NeoValues_fc4aff45bdbfcf5424c71ee6<T>;
  public resolveMany(tokens: readonly __NeoToken_fc4aff45bdbfcf5424c71ee6<unknown>[]): unknown[] {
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
type NeoContainer_fc4aff45bdbfcf5424c71ee6AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_fc4aff45bdbfcf5424c71ee6 extends NeoContainer_fc4aff45bdbfcf5424c71ee6AsyncDisposal {}
type NeoContainer_fc4aff45bdbfcf5424c71ee6Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_fc4aff45bdbfcf5424c71ee6FactoryContext = { readonly signal: NeoContainer_fc4aff45bdbfcf5424c71ee6Signal; resolve<T>(token: __NeoToken_fc4aff45bdbfcf5424c71ee6<T>): T; resolveAll<T>(token: __NeoToken_fc4aff45bdbfcf5424c71ee6<T>): T[]; resolveMany<const T extends readonly __NeoToken_fc4aff45bdbfcf5424c71ee6<unknown>[]>(tokens: T): __NeoValues_fc4aff45bdbfcf5424c71ee6<T>; };

export const existingInstance = /* @__PURE__ */ new (NeoContainer_fc4aff45bdbfcf5424c71ee6.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_fc4aff45bdbfcf5424c71ee6))("FactoryExistingInstance");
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





type __NeoToken_f644b93965733209da098295<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_f644b93965733209da098295<T extends readonly __NeoToken_f644b93965733209da098295<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_f644b93965733209da098295<infer V> ? V : never;
};
type __NeoOverrideEntry_f644b93965733209da098295 = readonly [__NeoToken_f644b93965733209da098295<unknown>, () => unknown];
type __NeoOverrideInvalid_f644b93965733209da098295<E> = E extends __NeoOverrideEntry_f644b93965733209da098295
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_f644b93965733209da098295<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_f644b93965733209da098295<E extends readonly __NeoOverrideEntry_f644b93965733209da098295[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_f644b93965733209da098295<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_f644b93965733209da098295 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_f644b93965733209da098295 {
  static __neoInstalled?: typeof NeoContainer_f644b93965733209da098295;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_f644b93965733209da098295.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_f644b93965733209da098295.__neoNoListeners;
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

  private static __neoIdleSignal?: NeoContainer_f644b93965733209da098295Signal;

  private _neoSignal(): NeoContainer_f644b93965733209da098295Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_f644b93965733209da098295Signal } }).AbortController;
    return NeoContainer_f644b93965733209da098295.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_f644b93965733209da098295 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_f644b93965733209da098295(this.name);
  }

  public override<T>(token: __NeoToken_f644b93965733209da098295<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_f644b93965733209da098295<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_f644b93965733209da098295<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_f644b93965733209da098295.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_f644b93965733209da098295<T>): T;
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
    throw new NeoServiceNotFoundError_f644b93965733209da098295(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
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

  public resolveAll<T>(token: __NeoToken_f644b93965733209da098295<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_f644b93965733209da098295<unknown>[]>(tokens: T): __NeoValues_f644b93965733209da098295<T>;
  public resolveMany(tokens: readonly __NeoToken_f644b93965733209da098295<unknown>[]): unknown[] {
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
type NeoContainer_f644b93965733209da098295AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_f644b93965733209da098295 extends NeoContainer_f644b93965733209da098295AsyncDisposal {}
type NeoContainer_f644b93965733209da098295Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_f644b93965733209da098295FactoryContext = { readonly signal: NeoContainer_f644b93965733209da098295Signal; resolve<T>(token: __NeoToken_f644b93965733209da098295<T>): T; resolveAll<T>(token: __NeoToken_f644b93965733209da098295<T>): T[]; resolveMany<const T extends readonly __NeoToken_f644b93965733209da098295<unknown>[]>(tokens: T): __NeoValues_f644b93965733209da098295<T>; };

export const properties = /* @__PURE__ */ new (NeoContainer_f644b93965733209da098295.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_f644b93965733209da098295))("FactoryProperties");
// #endregion properties

// #region transient
let requestCount = 0;





type __NeoToken_01ed0982daa18d68efc65fcc<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_01ed0982daa18d68efc65fcc<T extends readonly __NeoToken_01ed0982daa18d68efc65fcc<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_01ed0982daa18d68efc65fcc<infer V> ? V : never;
};
type __NeoOverrideEntry_01ed0982daa18d68efc65fcc = readonly [__NeoToken_01ed0982daa18d68efc65fcc<unknown>, () => unknown];
type __NeoOverrideInvalid_01ed0982daa18d68efc65fcc<E> = E extends __NeoOverrideEntry_01ed0982daa18d68efc65fcc
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_01ed0982daa18d68efc65fcc<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_01ed0982daa18d68efc65fcc<E extends readonly __NeoOverrideEntry_01ed0982daa18d68efc65fcc[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_01ed0982daa18d68efc65fcc<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_01ed0982daa18d68efc65fcc extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_01ed0982daa18d68efc65fcc {
  static __neoInstalled?: typeof NeoContainer_01ed0982daa18d68efc65fcc;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_01ed0982daa18d68efc65fcc.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_01ed0982daa18d68efc65fcc.__neoNoListeners;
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

  private static __neoIdleSignal?: NeoContainer_01ed0982daa18d68efc65fccSignal;

  private _neoSignal(): NeoContainer_01ed0982daa18d68efc65fccSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_01ed0982daa18d68efc65fccSignal } }).AbortController;
    return NeoContainer_01ed0982daa18d68efc65fcc.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_01ed0982daa18d68efc65fcc {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_01ed0982daa18d68efc65fcc(this.name);
  }

  public override<T>(token: __NeoToken_01ed0982daa18d68efc65fcc<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_01ed0982daa18d68efc65fcc<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_01ed0982daa18d68efc65fcc<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_01ed0982daa18d68efc65fcc.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_01ed0982daa18d68efc65fcc<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "IRequest_ecb172c8") return this.$a();
    throw new NeoServiceNotFoundError_01ed0982daa18d68efc65fcc(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_01ed0982daa18d68efc65fcc<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_01ed0982daa18d68efc65fcc<unknown>[]>(tokens: T): __NeoValues_01ed0982daa18d68efc65fcc<T>;
  public resolveMany(tokens: readonly __NeoToken_01ed0982daa18d68efc65fcc<unknown>[]): unknown[] {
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
type NeoContainer_01ed0982daa18d68efc65fccAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_01ed0982daa18d68efc65fcc extends NeoContainer_01ed0982daa18d68efc65fccAsyncDisposal {}
type NeoContainer_01ed0982daa18d68efc65fccSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_01ed0982daa18d68efc65fccFactoryContext = { readonly signal: NeoContainer_01ed0982daa18d68efc65fccSignal; resolve<T>(token: __NeoToken_01ed0982daa18d68efc65fcc<T>): T; resolveAll<T>(token: __NeoToken_01ed0982daa18d68efc65fcc<T>): T[]; resolveMany<const T extends readonly __NeoToken_01ed0982daa18d68efc65fcc<unknown>[]>(tokens: T): __NeoValues_01ed0982daa18d68efc65fcc<T>; };

export const transient = /* @__PURE__ */ new (NeoContainer_01ed0982daa18d68efc65fcc.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_01ed0982daa18d68efc65fcc))("FactoryTransient");
// #endregion transient

// #region typed-factory
const loggedConfig: Factory<ILoggedConfig> = (context) => ({
  apiUrl: 'http://localhost',
  logger: context.resolve("ILogger_aa8ca248"),
});





type __NeoToken_d5d95b52b5a928d82fe678d4<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_d5d95b52b5a928d82fe678d4<T extends readonly __NeoToken_d5d95b52b5a928d82fe678d4<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_d5d95b52b5a928d82fe678d4<infer V> ? V : never;
};
type __NeoOverrideEntry_d5d95b52b5a928d82fe678d4 = readonly [__NeoToken_d5d95b52b5a928d82fe678d4<unknown>, () => unknown];
type __NeoOverrideInvalid_d5d95b52b5a928d82fe678d4<E> = E extends __NeoOverrideEntry_d5d95b52b5a928d82fe678d4
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_d5d95b52b5a928d82fe678d4<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_d5d95b52b5a928d82fe678d4<E extends readonly __NeoOverrideEntry_d5d95b52b5a928d82fe678d4[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_d5d95b52b5a928d82fe678d4<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_d5d95b52b5a928d82fe678d4 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_d5d95b52b5a928d82fe678d4 {
  static __neoInstalled?: typeof NeoContainer_d5d95b52b5a928d82fe678d4;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_d5d95b52b5a928d82fe678d4.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_d5d95b52b5a928d82fe678d4.__neoNoListeners;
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
    const userFactory: (context: NeoContainer_d5d95b52b5a928d82fe678d4FactoryContext) => ILoggedConfig | PromiseLike<ILoggedConfig> = loggedConfig;
    const __neoLease = __neoSharedLease(NeoContainer_d5d95b52b5a928d82fe678d4.$O$g(), "ILoggedConfig", this, NeoContainer_d5d95b52b5a928d82fe678d4.$O$r, this._neoSignal);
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
    const __neoStored = NeoContainer_d5d95b52b5a928d82fe678d4.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_d5d95b52b5a928d82fe678d4.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_d5d95b52b5a928d82fe678d4, token: unknown, all: boolean): unknown {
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

  private static __neoIdleSignal?: NeoContainer_d5d95b52b5a928d82fe678d4Signal;

  private _neoSignal(): NeoContainer_d5d95b52b5a928d82fe678d4Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_d5d95b52b5a928d82fe678d4Signal } }).AbortController;
    return NeoContainer_d5d95b52b5a928d82fe678d4.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_d5d95b52b5a928d82fe678d4 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_d5d95b52b5a928d82fe678d4(this.name);
  }

  public override<T>(token: __NeoToken_d5d95b52b5a928d82fe678d4<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_d5d95b52b5a928d82fe678d4<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_d5d95b52b5a928d82fe678d4<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_d5d95b52b5a928d82fe678d4.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_d5d95b52b5a928d82fe678d4<T>): T;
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
    throw new NeoServiceNotFoundError_d5d95b52b5a928d82fe678d4(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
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

  public resolveAll<T>(token: __NeoToken_d5d95b52b5a928d82fe678d4<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_d5d95b52b5a928d82fe678d4<unknown>[]>(tokens: T): __NeoValues_d5d95b52b5a928d82fe678d4<T>;
  public resolveMany(tokens: readonly __NeoToken_d5d95b52b5a928d82fe678d4<unknown>[]): unknown[] {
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
type NeoContainer_d5d95b52b5a928d82fe678d4AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_d5d95b52b5a928d82fe678d4 extends NeoContainer_d5d95b52b5a928d82fe678d4AsyncDisposal {}
type NeoContainer_d5d95b52b5a928d82fe678d4Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_d5d95b52b5a928d82fe678d4FactoryContext = { readonly signal: NeoContainer_d5d95b52b5a928d82fe678d4Signal; resolve<T>(token: __NeoToken_d5d95b52b5a928d82fe678d4<T>): T; resolveAll<T>(token: __NeoToken_d5d95b52b5a928d82fe678d4<T>): T[]; resolveMany<const T extends readonly __NeoToken_d5d95b52b5a928d82fe678d4<unknown>[]>(tokens: T): __NeoValues_d5d95b52b5a928d82fe678d4<T>; };

export const typedFactory = /* @__PURE__ */ new (NeoContainer_d5d95b52b5a928d82fe678d4.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_d5d95b52b5a928d82fe678d4))("FactoryTyped");
// #endregion typed-factory

// #region all-dependency




type __NeoToken_2cb5adbbfebf1470fcfd2a6c<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_2cb5adbbfebf1470fcfd2a6c<T extends readonly __NeoToken_2cb5adbbfebf1470fcfd2a6c<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_2cb5adbbfebf1470fcfd2a6c<infer V> ? V : never;
};
type __NeoOverrideEntry_2cb5adbbfebf1470fcfd2a6c = readonly [__NeoToken_2cb5adbbfebf1470fcfd2a6c<unknown>, () => unknown];
type __NeoOverrideInvalid_2cb5adbbfebf1470fcfd2a6c<E> = E extends __NeoOverrideEntry_2cb5adbbfebf1470fcfd2a6c
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_2cb5adbbfebf1470fcfd2a6c<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_2cb5adbbfebf1470fcfd2a6c<E extends readonly __NeoOverrideEntry_2cb5adbbfebf1470fcfd2a6c[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_2cb5adbbfebf1470fcfd2a6c<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_2cb5adbbfebf1470fcfd2a6c extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_2cb5adbbfebf1470fcfd2a6c {
  static __neoInstalled?: typeof NeoContainer_2cb5adbbfebf1470fcfd2a6c;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_2cb5adbbfebf1470fcfd2a6c.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_2cb5adbbfebf1470fcfd2a6c.__neoNoListeners;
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
    const userFactory: (context: NeoContainer_2cb5adbbfebf1470fcfd2a6cFactoryContext) => Pipeline | PromiseLike<Pipeline> = (context) => new Pipeline(context.resolveAll("IMiddleware_585deb68"));
    const __neoLease = __neoSharedLease(NeoContainer_2cb5adbbfebf1470fcfd2a6c.$O$g(), "Pipeline", this, NeoContainer_2cb5adbbfebf1470fcfd2a6c.$O$r, this._neoSignal);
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
    const __neoStored = NeoContainer_2cb5adbbfebf1470fcfd2a6c.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["IMiddleware_585deb68", "all"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_2cb5adbbfebf1470fcfd2a6c.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_2cb5adbbfebf1470fcfd2a6c, token: unknown, all: boolean): unknown {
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
    const k = "sources/new-api-factories/factories.ts:5348#0";
    if (this.instances.has(k)) return this.instances.get(k) as IMiddleware;
    const inst = this.$P() as IMiddleware;
    this.instances.set(k, inst);
    return inst;
  }
  
  private $v(): IMiddleware {
    const k = "sources/new-api-factories/factories.ts:5477#1";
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

  private static __neoIdleSignal?: NeoContainer_2cb5adbbfebf1470fcfd2a6cSignal;

  private _neoSignal(): NeoContainer_2cb5adbbfebf1470fcfd2a6cSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_2cb5adbbfebf1470fcfd2a6cSignal } }).AbortController;
    return NeoContainer_2cb5adbbfebf1470fcfd2a6c.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_2cb5adbbfebf1470fcfd2a6c {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_2cb5adbbfebf1470fcfd2a6c(this.name);
  }

  public override<T>(token: __NeoToken_2cb5adbbfebf1470fcfd2a6c<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_2cb5adbbfebf1470fcfd2a6c<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_2cb5adbbfebf1470fcfd2a6c<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_2cb5adbbfebf1470fcfd2a6c.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_2cb5adbbfebf1470fcfd2a6c<T>): T;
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
    throw new NeoServiceNotFoundError_2cb5adbbfebf1470fcfd2a6c(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = "sources/new-api-factories/factories.ts:5348#0", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = "sources/new-api-factories/factories.ts:5477#1", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(__neoSharedFormatToken).join(', ')); throw __neoDisposeFailure; }
  }

  private _neoMiss(__neoErrors: unknown[], __neoLost: unknown[], __neoError: unknown, __neoKey: unknown): void { __neoErrors.push(__neoError); __neoLost.push(__neoKey); }
  private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>): unknown {
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
    }
    return __neoInst;
  }

  private _neoLateEnd(__neoResult: unknown, __neoErrors: unknown[], __neoLost: unknown[], __neoKey: unknown): Promise<unknown> | undefined {
    if (!(__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function')) return undefined;
    return Promise.resolve(__neoResult).then(undefined, (__neoDisposeError: unknown) => { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); });
  }

  public resolveAll<T>(token: __NeoToken_2cb5adbbfebf1470fcfd2a6c<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_2cb5adbbfebf1470fcfd2a6c<unknown>[]>(tokens: T): __NeoValues_2cb5adbbfebf1470fcfd2a6c<T>;
  public resolveMany(tokens: readonly __NeoToken_2cb5adbbfebf1470fcfd2a6c<unknown>[]): unknown[] {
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
type NeoContainer_2cb5adbbfebf1470fcfd2a6cAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_2cb5adbbfebf1470fcfd2a6c extends NeoContainer_2cb5adbbfebf1470fcfd2a6cAsyncDisposal {}
type NeoContainer_2cb5adbbfebf1470fcfd2a6cSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_2cb5adbbfebf1470fcfd2a6cFactoryContext = { readonly signal: NeoContainer_2cb5adbbfebf1470fcfd2a6cSignal; resolve<T>(token: __NeoToken_2cb5adbbfebf1470fcfd2a6c<T>): T; resolveAll<T>(token: __NeoToken_2cb5adbbfebf1470fcfd2a6c<T>): T[]; resolveMany<const T extends readonly __NeoToken_2cb5adbbfebf1470fcfd2a6c<unknown>[]>(tokens: T): __NeoValues_2cb5adbbfebf1470fcfd2a6c<T>; };

export const allDependency = /* @__PURE__ */ new (NeoContainer_2cb5adbbfebf1470fcfd2a6c.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_2cb5adbbfebf1470fcfd2a6c))("FactoryAll");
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





type __NeoToken_5be2fceb5ec4f14c7b4c25d8<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_5be2fceb5ec4f14c7b4c25d8<T extends readonly __NeoToken_5be2fceb5ec4f14c7b4c25d8<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_5be2fceb5ec4f14c7b4c25d8<infer V> ? V : never;
};
type __NeoOverrideEntry_5be2fceb5ec4f14c7b4c25d8 = readonly [__NeoToken_5be2fceb5ec4f14c7b4c25d8<unknown>, () => unknown];
type __NeoOverrideInvalid_5be2fceb5ec4f14c7b4c25d8<E> = E extends __NeoOverrideEntry_5be2fceb5ec4f14c7b4c25d8
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_5be2fceb5ec4f14c7b4c25d8<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_5be2fceb5ec4f14c7b4c25d8<E extends readonly __NeoOverrideEntry_5be2fceb5ec4f14c7b4c25d8[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_5be2fceb5ec4f14c7b4c25d8<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_5be2fceb5ec4f14c7b4c25d8 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_5be2fceb5ec4f14c7b4c25d8 {
  static __neoInstalled?: typeof NeoContainer_5be2fceb5ec4f14c7b4c25d8;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_5be2fceb5ec4f14c7b4c25d8.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_5be2fceb5ec4f14c7b4c25d8.__neoNoListeners;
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
    const userFactory: (context: NeoContainer_5be2fceb5ec4f14c7b4c25d8FactoryContext) => IHttpClient | PromiseLike<IHttpClient> = (context) => {
        const logger = context.resolve("ILogger_aa8ca248");
        return new HttpClient(logger, 'http://localhost');
      };
    const __neoLease = __neoSharedLease(NeoContainer_5be2fceb5ec4f14c7b4c25d8.$O$g(), "IHttpClient", this, NeoContainer_5be2fceb5ec4f14c7b4c25d8.$O$r, this._neoSignal);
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
    const __neoStored = NeoContainer_5be2fceb5ec4f14c7b4c25d8.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["ILogger_aa8ca248", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_5be2fceb5ec4f14c7b4c25d8.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_5be2fceb5ec4f14c7b4c25d8, token: unknown, all: boolean): unknown {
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

  private static __neoIdleSignal?: NeoContainer_5be2fceb5ec4f14c7b4c25d8Signal;

  private _neoSignal(): NeoContainer_5be2fceb5ec4f14c7b4c25d8Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_5be2fceb5ec4f14c7b4c25d8Signal } }).AbortController;
    return NeoContainer_5be2fceb5ec4f14c7b4c25d8.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_5be2fceb5ec4f14c7b4c25d8 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_5be2fceb5ec4f14c7b4c25d8(this.name);
  }

  public override<T>(token: __NeoToken_5be2fceb5ec4f14c7b4c25d8<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_5be2fceb5ec4f14c7b4c25d8<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_5be2fceb5ec4f14c7b4c25d8<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_5be2fceb5ec4f14c7b4c25d8.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_5be2fceb5ec4f14c7b4c25d8<T>): T;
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
    throw new NeoServiceNotFoundError_5be2fceb5ec4f14c7b4c25d8(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    if (!this.instances.has(__neoKey)) return __neoSeen;
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return __neoSeen;
      __neoSeen.add(__neoInst);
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

  public resolveAll<T>(token: __NeoToken_5be2fceb5ec4f14c7b4c25d8<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_5be2fceb5ec4f14c7b4c25d8<unknown>[]>(tokens: T): __NeoValues_5be2fceb5ec4f14c7b4c25d8<T>;
  public resolveMany(tokens: readonly __NeoToken_5be2fceb5ec4f14c7b4c25d8<unknown>[]): unknown[] {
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
type NeoContainer_5be2fceb5ec4f14c7b4c25d8AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_5be2fceb5ec4f14c7b4c25d8 extends NeoContainer_5be2fceb5ec4f14c7b4c25d8AsyncDisposal {}
type NeoContainer_5be2fceb5ec4f14c7b4c25d8Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_5be2fceb5ec4f14c7b4c25d8FactoryContext = { readonly signal: NeoContainer_5be2fceb5ec4f14c7b4c25d8Signal; resolve<T>(token: __NeoToken_5be2fceb5ec4f14c7b4c25d8<T>): T; resolveAll<T>(token: __NeoToken_5be2fceb5ec4f14c7b4c25d8<T>): T[]; resolveMany<const T extends readonly __NeoToken_5be2fceb5ec4f14c7b4c25d8<unknown>[]>(tokens: T): __NeoValues_5be2fceb5ec4f14c7b4c25d8<T>; };

export const combined = /* @__PURE__ */ new (NeoContainer_5be2fceb5ec4f14c7b4c25d8.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_5be2fceb5ec4f14c7b4c25d8))("AppContainer");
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
