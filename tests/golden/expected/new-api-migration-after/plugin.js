import { defineBuilderConfig } from '@djodjonx/neosyringe';

// -- Shared helpers --
type __NeoSharedSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type __NeoSharedController = { readonly signal: __NeoSharedSignal; abort(reason?: unknown): void };
type __NeoSharedToken<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoSharedValues<T extends readonly __NeoSharedToken<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoSharedToken<infer V> ? V : never;
};
type __NeoSharedContext = { readonly signal: __NeoSharedSignal; resolve<T>(token: __NeoSharedToken<T>): T; resolveAll<T>(token: __NeoSharedToken<T>): T[]; resolveMany<const T extends readonly __NeoSharedToken<unknown>[]>(tokens: T): __NeoSharedValues<T>; };
type __NeoSharedPolicy = { readonly mode: (token: unknown) => 'simple' | 'all' | undefined };
function __neoSharedController(): __NeoSharedController {
    const n = (globalThis as { AbortController?: new () => __NeoSharedController }).AbortController;
    if (n !== undefined) return new n();
    const l = new Set<() => void>();
    let a = false;
    let r: unknown;
    return {
      signal: {
        get aborted() { return a; },
        get reason() { return r; },
        addEventListener(_t, f) { l.add(f); },
        removeEventListener(_t, f) { l.delete(f); },
      },
      abort(x) {
        if (a) return;
        a = true;
        r = x;
        const c = [...l];
        l.clear();
        for (const f of c) {
          try { f(); } catch (e) { void Promise.reject(e); }
        }
      },
    };
  }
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

class Database {
  static closed = 0;

  label(): string {
    return 'real';
  }

  dispose(): void {
    Database.closed += 1;
  }
}

class FakeDatabase extends Database {
  label(): string {
    return 'fake';
  }
}

class Report {
  constructor(readonly db: Database) {}

  summary(): string {
    return `report from ${this.db.label()}`;
  }
}

class Settings {
  endpoint = '/api';
}

let clientsClosed = 0;

class Client {
  constructor(readonly endpoint: string) {}

  async dispose(): Promise<void> {
    clientsClosed += 1;
  }
}

class Logger {
  static closed = 0;

  prefix(): string {
    return 'parent';
  }

  dispose(): void {
    Logger.closed += 1;
  }
}

class Handler {
  constructor(readonly logger: Logger) {}

  line(): string {
    return `${this.logger.prefix()} handled`;
  }
}

// #region container
// Candidate shape: every resolution a factory makes is declared.
// One singleton, one async factory, one parent with its child.




type __NeoToken_261b8f1592fe1feaf1d2c3b8<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_261b8f1592fe1feaf1d2c3b8<T extends readonly __NeoToken_261b8f1592fe1feaf1d2c3b8<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_261b8f1592fe1feaf1d2c3b8<infer V> ? V : never;
};
type __NeoOverrideEntry_261b8f1592fe1feaf1d2c3b8 = readonly [__NeoToken_261b8f1592fe1feaf1d2c3b8<unknown>, () => unknown];
type __NeoOverrideInvalid_261b8f1592fe1feaf1d2c3b8<E> = E extends __NeoOverrideEntry_261b8f1592fe1feaf1d2c3b8
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_261b8f1592fe1feaf1d2c3b8<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_261b8f1592fe1feaf1d2c3b8<E extends readonly __NeoOverrideEntry_261b8f1592fe1feaf1d2c3b8[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_261b8f1592fe1feaf1d2c3b8<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_261b8f1592fe1feaf1d2c3b8 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_261b8f1592fe1feaf1d2c3b8 {
  static __neoInstalled?: typeof NeoContainer_261b8f1592fe1feaf1d2c3b8;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_261b8f1592fe1feaf1d2c3b8.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_261b8f1592fe1feaf1d2c3b8.__neoNoListeners;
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
    const userFactory: (context: NeoContainer_261b8f1592fe1feaf1d2c3b8FactoryContext) => Report | PromiseLike<Report> = (context) => new Report(context.resolve(Database));
    const __neoLease = __neoSharedLease(NeoContainer_261b8f1592fe1feaf1d2c3b8.$O$g(), "Report", this, NeoContainer_261b8f1592fe1feaf1d2c3b8.$O$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this.$a();
    const __neoResult = userFactory(__neoContext);
      __neoExpire();
      
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Report" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static $O$p: __NeoSharedPolicy | undefined;
  private static $O$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_261b8f1592fe1feaf1d2c3b8.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [[Database, "simple"], ["Database_b7304e5b", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_261b8f1592fe1feaf1d2c3b8.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_261b8f1592fe1feaf1d2c3b8, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host.$a();
  }

  // -- Accessors --
  
  private $a(): InstanceType<typeof Database> {
    let __neoValue: InstanceType<typeof Database> = this.instances.get(Database) as InstanceType<typeof Database>;
    if (__neoValue === undefined) {
      __neoValue = new Database();
      this.instances.set(Database, __neoValue);
    }
    this.notifyResolve(Database, __neoValue);
    return __neoValue;
  }
  
  private $b(): Report {
    let __neoValue: Report;
    if (this.instances.has(Report)) __neoValue = this.instances.get(Report) as Report;
    else {
      __neoValue = this.$O() as Report;
      this.instances.set(Report, __neoValue);
    }
    this.notifyResolve(Report, __neoValue);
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

  private static __neoIdleSignal?: NeoContainer_261b8f1592fe1feaf1d2c3b8Signal;

  private _neoSignal(): NeoContainer_261b8f1592fe1feaf1d2c3b8Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_261b8f1592fe1feaf1d2c3b8Signal } }).AbortController;
    return NeoContainer_261b8f1592fe1feaf1d2c3b8.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_261b8f1592fe1feaf1d2c3b8.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Database_b7304e5b", Database, "Report_6cebbb17", Report];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_261b8f1592fe1feaf1d2c3b8.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_261b8f1592fe1feaf1d2c3b8 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_261b8f1592fe1feaf1d2c3b8(this.name);
  }

  public override<T>(token: __NeoToken_261b8f1592fe1feaf1d2c3b8<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_261b8f1592fe1feaf1d2c3b8<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_261b8f1592fe1feaf1d2c3b8<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_261b8f1592fe1feaf1d2c3b8.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_261b8f1592fe1feaf1d2c3b8<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Database) return this.$a();
    if (token === Report) return this.$b();
    const __neoPrimary = NeoContainer_261b8f1592fe1feaf1d2c3b8.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_261b8f1592fe1feaf1d2c3b8(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = Report, __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
    { let __neoLate: Promise<unknown> | undefined; try { const __neoG = this._neoTake(__neoK = Database, __neoSeen); if (__neoG !== __neoSeen) { const __neoInst = __neoG as { dispose(): unknown }; const __neoResult = __neoInst.dispose(); __neoLate = this._neoLateEnd(__neoResult, __neoErrors, __neoLost, __neoK); } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); } if (__neoLate) await __neoLate; }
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

  public resolveAll<T>(token: __NeoToken_261b8f1592fe1feaf1d2c3b8<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_261b8f1592fe1feaf1d2c3b8<unknown>[]>(tokens: T): __NeoValues_261b8f1592fe1feaf1d2c3b8<T>;
  public resolveMany(tokens: readonly __NeoToken_261b8f1592fe1feaf1d2c3b8<unknown>[]): unknown[] {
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
type NeoContainer_261b8f1592fe1feaf1d2c3b8AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_261b8f1592fe1feaf1d2c3b8 extends NeoContainer_261b8f1592fe1feaf1d2c3b8AsyncDisposal {}
type NeoContainer_261b8f1592fe1feaf1d2c3b8Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_261b8f1592fe1feaf1d2c3b8FactoryContext = { readonly signal: NeoContainer_261b8f1592fe1feaf1d2c3b8Signal; resolve<T>(token: __NeoToken_261b8f1592fe1feaf1d2c3b8<T>): T; resolveAll<T>(token: __NeoToken_261b8f1592fe1feaf1d2c3b8<T>): T[]; resolveMany<const T extends readonly __NeoToken_261b8f1592fe1feaf1d2c3b8<unknown>[]>(tokens: T): __NeoValues_261b8f1592fe1feaf1d2c3b8<T>; };

export const container = /* @__PURE__ */ new (NeoContainer_261b8f1592fe1feaf1d2c3b8.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_261b8f1592fe1feaf1d2c3b8))("LegacyApp");





type __NeoToken_d0ee10c3163bc59c11fd98a6<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_d0ee10c3163bc59c11fd98a6<T extends readonly __NeoToken_d0ee10c3163bc59c11fd98a6<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_d0ee10c3163bc59c11fd98a6<infer V> ? V : never;
};
type __NeoOverrideEntry_d0ee10c3163bc59c11fd98a6 = readonly [__NeoToken_d0ee10c3163bc59c11fd98a6<unknown>, () => unknown];
type __NeoOverrideInvalid_d0ee10c3163bc59c11fd98a6<E> = E extends __NeoOverrideEntry_d0ee10c3163bc59c11fd98a6
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_d0ee10c3163bc59c11fd98a6<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_d0ee10c3163bc59c11fd98a6<E extends readonly __NeoOverrideEntry_d0ee10c3163bc59c11fd98a6[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_d0ee10c3163bc59c11fd98a6<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_d0ee10c3163bc59c11fd98a6 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_d0ee10c3163bc59c11fd98a6 {
  static __neoInstalled?: typeof NeoContainer_d0ee10c3163bc59c11fd98a6;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_d0ee10c3163bc59c11fd98a6.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_d0ee10c3163bc59c11fd98a6.__neoNoListeners;
  private _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: NeoContainer_d0ee10c3163bc59c11fd98a6Controller | undefined; signal?: NeoContainer_d0ee10c3163bc59c11fd98a6Signal | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
  private _failure: unknown;
  private _neoFailedAt: unknown;
  private _initRunning = false;
  private _initJournal: unknown[] = [];
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = undefined;
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;
  declare private _syncInit: number;

  // -- Factories --
  
  private $O(): unknown {
    const userFactory: (context: NeoContainer_d0ee10c3163bc59c11fd98a6FactoryContext) => Client | PromiseLike<Client> = async (context) => {
        const endpoint = context.resolve(Settings).endpoint;
        await Promise.resolve();
        return new Client(endpoint);
      };
    const __neoLease = __neoSharedLease(NeoContainer_d0ee10c3163bc59c11fd98a6.$O$g(), "Client", this, NeoContainer_d0ee10c3163bc59c11fd98a6.$O$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this.$a();
    this._syncInit = (this._syncInit ?? 0) + 1;
    try {
      const __neoResult = userFactory(__neoContext);
      if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
        return Promise.resolve(__neoResult).then(
          (value) => { __neoExpire();  return value; },
          (err) => { __neoExpire();  throw err; },
        );
      }
      __neoExpire();
      
      return __neoResult;
    } finally {
      this._syncInit = (this._syncInit ?? 0) - 1;
    }
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static $O$p: __NeoSharedPolicy | undefined;
  private static $O$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_d0ee10c3163bc59c11fd98a6.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [[Settings, "simple"], ["Settings_e0ec2fbf", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_d0ee10c3163bc59c11fd98a6.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_d0ee10c3163bc59c11fd98a6, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host.$a();
  }

  // -- Accessors --
  
  private $a(): InstanceType<typeof Settings> {
    let __neoValue: InstanceType<typeof Settings> = this.instances.get(Settings) as InstanceType<typeof Settings>;
    if (__neoValue === undefined) {
      __neoValue = new Settings();
      this.instances.set(Settings, __neoValue); if (this._initRunning) this._initJournal.push(Settings);
    }
    this.notifyResolve(Settings, __neoValue);
    return __neoValue;
  }
  
  private $b(): Client {
    if (!this.instances.has(Client)) throw new Error('async singleton is not prepared: ' + __neoSharedFormatToken(Client));
    const __neoValue: Client = this.instances.get(Client) as Client;
    this.notifyResolve(Client, __neoValue);
    return __neoValue;
  }

  constructor(
    private name: string = 'NeoContainer'
  ) {}

  private _touchClosed(mark: boolean): boolean {
    if (mark) this._closed = true;
    return this._closed;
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

  private static __neoIdleSignal?: NeoContainer_d0ee10c3163bc59c11fd98a6Signal;

  private static __neoIdle(): NeoContainer_d0ee10c3163bc59c11fd98a6Signal {
    return NeoContainer_d0ee10c3163bc59c11fd98a6.__neoIdleSignal ??= __neoSharedController().signal;
  }

  private _neoSignal(): NeoContainer_d0ee10c3163bc59c11fd98a6Signal {
    if (!this._initRunning) return NeoContainer_d0ee10c3163bc59c11fd98a6.__neoIdle();
    const __neoSlot = this._ic ??= {};
    let __neoController = __neoSlot.controller;
    if (__neoController === undefined) {
      __neoController = __neoSharedController();
      __neoSlot.controller = __neoController;
      if (__neoSlot.aborted !== undefined) __neoController.abort(__neoSlot.aborted.reason);
    }
    return __neoController.signal;
  }

  private _neoAbort(reason: unknown): void {
    const __neoSlot = this._ic ??= {};
    __neoSlot.aborted ??= { reason };
    __neoSlot.controller?.abort(reason);
  }

  private _neoCheck(): boolean {
    const __neoCancel = this._ic?.cancel;
    if (__neoCancel !== undefined) throw __neoCancel.reason;
    return this._state === 'destroying';
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_d0ee10c3163bc59c11fd98a6.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Settings_e0ec2fbf", Settings, "Client_1b07b87b", Client];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_d0ee10c3163bc59c11fd98a6.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: NeoContainer_d0ee10c3163bc59c11fd98a6Signal }): Promise<void> {
    if ((this._state === 'initializing' || this._state === 'cancelling') && this._syncInit > 0) return Promise.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));
    const __neoUser = options?.signal;
    if (this._state === 'initializing' || this._state === 'cancelling') {
      if (__neoUser !== undefined && __neoUser !== this._ic?.signal) return Promise.reject(this._neoFail('NEO_INIT_OPTIONS_CONFLICT', 'initialize() is running with another signal'));
      return this._initObserved ?? this._neoEarlyJoin();
    }
    if (this._state === 'ready') return Promise.resolve();
    if (this._state === 'failed') return Promise.reject(this._failure);
    if (this._state === 'destroying' || this._state === 'destroyed') {
      return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    }
    if (__neoUser !== undefined && (__neoUser === null || typeof __neoUser.addEventListener !== 'function' || typeof __neoUser.removeEventListener !== 'function')) return Promise.reject(new TypeError('initialize() needs an AbortSignal in options.signal'));
    return this._startInitialize(__neoUser);
  }

  private _startInitialize(__neoUser: NeoContainer_d0ee10c3163bc59c11fd98a6Signal | undefined): Promise<void> {
    this._state = 'initializing';
    if (__neoUser !== undefined) {
      const __neoSlot = this._ic ??= {};
      __neoSlot.signal = __neoUser;
      __neoSlot.cancel = undefined;
      __neoSlot.aborted = undefined;
      __neoSlot.early = undefined;
    } else if (this._ic !== undefined) {
      this._ic.signal = undefined;
      this._ic.cancel = undefined;
      this._ic.aborted = undefined;
      this._ic.early = undefined;
    }
    if (__neoUser === undefined) {
      this._initObserved = undefined; const __neoRun = this._runInitialize();
      this._initWork = __neoRun;
      const __neoEarly = this._ic?.early;
      if (__neoEarly === undefined) {
        this._initObserved = __neoRun;
        return __neoRun;
      }
      if (this._ic !== undefined) this._ic.early = undefined;
      void __neoRun.then(__neoEarly.resolve, __neoEarly.reject);
      this._initObserved = __neoEarly.promise;
      return __neoEarly.promise;
    }
    let __neoResolve: () => void = () => {};
    let __neoReject: (reason: unknown) => void = () => {};
    const __neoObserved = new Promise<void>((resolve, reject) => {
      __neoResolve = resolve;
      __neoReject = reject;
    });
    this._initObserved = __neoObserved;
    const __neoRelay = (): void => {
      if (!this._initRunning && this._state !== 'initializing') return;
      const __neoReason: unknown = __neoUser?.reason;
      const __neoSlot = this._ic ??= {};
      __neoSlot.cancel = { reason: __neoReason };
      if (this._state === 'initializing') this._state = 'cancelling';
      __neoReject(__neoReason);
      this._neoAbort(__neoReason);
    };
    if (__neoUser.aborted) __neoRelay();
    else __neoUser.addEventListener('abort', __neoRelay, { once: true });
    const __neoWork = this._runInitialize();
    this._initWork = __neoWork;
    const __neoSettle = (): void => {
      __neoUser?.removeEventListener('abort', __neoRelay);
      const __neoSlot = this._ic;
      if (__neoSlot !== undefined && __neoSlot.signal === __neoUser) __neoSlot.signal = undefined;
    };
    void __neoWork.then(
      () => { __neoSettle(); __neoResolve(); },
      (__neoError: unknown) => { __neoSettle(); __neoReject(__neoError); },
    );
    return __neoObserved;
  }

  private _neoEarlyJoin(): Promise<void> {
    const __neoSlot = this._ic ??= {};
    let __neoEarly = __neoSlot.early;
    if (__neoEarly === undefined) {
      let __neoResolve: () => void = () => {};
      let __neoReject: (reason: unknown) => void = () => {};
      const __neoPromise = new Promise<void>((resolve, reject) => {
        __neoResolve = resolve;
        __neoReject = reject;
      });
      __neoEarly = { promise: __neoPromise, resolve: __neoResolve, reject: __neoReject };
      __neoSlot.early = __neoEarly;
    }
    return __neoEarly.promise;
  }

  private async _runInitialize(): Promise<void> {
    this._initRunning = true;
    this._neoFailedAt = undefined;
    try {
      this._neoCheck();
      if (this._neoCheck()) return;
      if (!this.overrides.has(Client)) { try { const __neoValue = await this.$O(); this.instances.set(Client, __neoValue); if (this._initRunning) this._initJournal.push(Client); } catch (__neoThrown) { this._neoFailedAt ??= Client; throw __neoThrown; } }
      if (this._neoCheck()) return;
      if (this._state === 'initializing') this._state = 'ready';
    } catch (__neoInitError) {
      this._failure = __neoInitError;
      if (this._state === 'destroying') throw __neoInitError;
      const __neoCleanup: unknown[] = [];
      const __neoSeen = new Set();
      for (const __neoKey of [...this._initJournal].reverse()) {
        const __neoInst = this.instances.get(__neoKey) as { dispose?: () => unknown } | null | undefined;
        this.instances.delete(__neoKey);
        if (__neoInst == null || this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) continue;
        __neoSeen.add(__neoInst);
        try {
          const __neoRun = this._neoDisposer(__neoInst);
          if (__neoRun) {
            const __neoResult = __neoRun();
            if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') await __neoResult;
          }
        } catch (__neoDisposeError) {
          __neoCleanup.push(__neoDisposeError);
        }
      }
      if (__neoCleanup.length === 0) {
        if ((this._state as string) !== 'destroying') this._state = 'failed';
        throw __neoInitError;
      }
      const __neoWrapped = new Error(__neoInitError instanceof Error ? __neoInitError.message : String(__neoInitError)) as Error & { cause?: unknown; cleanupErrors?: unknown[] };
      __neoWrapped.cause = __neoInitError;
      __neoWrapped.cleanupErrors = __neoCleanup;
      this._failure = __neoWrapped;
      if ((this._state as string) !== 'destroying') this._state = 'failed';
      throw __neoWrapped;
    } finally {
      this._initRunning = false;
      if (this._ic !== undefined) this._ic.controller = undefined;
    }
  }

  private _guardPublic(op: string = 'resolve()'): void {
    if (this._state !== 'ready') this._neoRefuse(op);
  }

  private _neoRefuse(op: string): void {
    if (this._state === 'created' || this._state === 'initializing' || this._state === 'cancelling') {
      throw this._neoFail('NEO_NOT_INITIALIZED', 'call await container.initialize() before ' + op);
    }
    if (this._state === 'failed') {
      throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)), this._failure);
    }
    if (this._state === 'destroying' || this._state === 'destroyed') {
      throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    }
  }

  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }

  public createScope(): NeoContainer_d0ee10c3163bc59c11fd98a6 {
    if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)));
  }
  if (this._state === 'initializing' || this._state === 'cancelling') {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
    return new NeoContainer_d0ee10c3163bc59c11fd98a6(this.name);
  }

  public override<T>(token: __NeoToken_d0ee10c3163bc59c11fd98a6<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_d0ee10c3163bc59c11fd98a6<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_d0ee10c3163bc59c11fd98a6<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_d0ee10c3163bc59c11fd98a6.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_d0ee10c3163bc59c11fd98a6<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._guardPublic();
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Settings) return this.$a();
    if (token === Client) return this.$b();
    const __neoPrimary = NeoContainer_d0ee10c3163bc59c11fd98a6.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_d0ee10c3163bc59c11fd98a6(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public destroy(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    if (this._state === 'destroyed') return Promise.resolve();
    if (this._state === 'created') {
      this._state = 'destroyed';
      return Promise.resolve();
    }
    this._state = 'destroying';
    const __neoRun = (async () => {
      if (this._initWork) {
        try { await this._initWork; } catch { /* initialization failure stays on _failure */ }
      }
      try {
        await this._close();
      } finally {
        if (this._state === 'destroying') this._state = 'destroyed';
      }
    })();
    this._destroyWork = __neoRun;
    const __neoClear = () => { if (this._destroyWork === __neoRun) this._destroyWork = undefined; };
    void __neoRun.then(__neoClear, __neoClear);
    // The terminal state and the work are installed: a listener that calls destroy() or resolve() sees both.
    if (this._initRunning) this._neoAbort(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    return __neoRun;
  }

  private async _close(): Promise<void> {
    const __neoSeen = new Set();
    const __neoErrors: unknown[] = [];
    const __neoLost: unknown[] = [];
    let __neoK: unknown;
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = Client, __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_d0ee10c3163bc59c11fd98a6<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_d0ee10c3163bc59c11fd98a6<unknown>[]>(tokens: T): __NeoValues_d0ee10c3163bc59c11fd98a6<T>;
  public resolveMany(tokens: readonly __NeoToken_d0ee10c3163bc59c11fd98a6<unknown>[]): unknown[] {
    this._guardPublic('resolveMany()');
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    return [];
  }

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_d0ee10c3163bc59c11fd98a6AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_d0ee10c3163bc59c11fd98a6 extends NeoContainer_d0ee10c3163bc59c11fd98a6AsyncDisposal {}
type NeoContainer_d0ee10c3163bc59c11fd98a6Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_d0ee10c3163bc59c11fd98a6Controller = { readonly signal: NeoContainer_d0ee10c3163bc59c11fd98a6Signal; abort(reason?: unknown): void };
type NeoContainer_d0ee10c3163bc59c11fd98a6FactoryContext = { readonly signal: NeoContainer_d0ee10c3163bc59c11fd98a6Signal; resolve<T>(token: __NeoToken_d0ee10c3163bc59c11fd98a6<T>): T; resolveAll<T>(token: __NeoToken_d0ee10c3163bc59c11fd98a6<T>): T[]; resolveMany<const T extends readonly __NeoToken_d0ee10c3163bc59c11fd98a6<unknown>[]>(tokens: T): __NeoValues_d0ee10c3163bc59c11fd98a6<T>; };

export const asyncApp = /* @__PURE__ */ new (NeoContainer_d0ee10c3163bc59c11fd98a6.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_d0ee10c3163bc59c11fd98a6))("LegacyAsync");





type __NeoToken_faf4c4506fe14ff634f30b9f<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_faf4c4506fe14ff634f30b9f<T extends readonly __NeoToken_faf4c4506fe14ff634f30b9f<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_faf4c4506fe14ff634f30b9f<infer V> ? V : never;
};
type __NeoOverrideEntry_faf4c4506fe14ff634f30b9f = readonly [__NeoToken_faf4c4506fe14ff634f30b9f<unknown>, () => unknown];
type __NeoOverrideInvalid_faf4c4506fe14ff634f30b9f<E> = E extends __NeoOverrideEntry_faf4c4506fe14ff634f30b9f
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_faf4c4506fe14ff634f30b9f<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_faf4c4506fe14ff634f30b9f<E extends readonly __NeoOverrideEntry_faf4c4506fe14ff634f30b9f[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_faf4c4506fe14ff634f30b9f<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_faf4c4506fe14ff634f30b9f extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_faf4c4506fe14ff634f30b9f {
  static __neoInstalled?: typeof NeoContainer_faf4c4506fe14ff634f30b9f;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_faf4c4506fe14ff634f30b9f.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_faf4c4506fe14ff634f30b9f.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof Logger> {
    let __neoValue: InstanceType<typeof Logger> = this.instances.get(Logger) as InstanceType<typeof Logger>;
    if (__neoValue === undefined) {
      __neoValue = new Logger();
      this.instances.set(Logger, __neoValue);
    }
    this.notifyResolve(Logger, __neoValue);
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
    let __neoKeys = NeoContainer_faf4c4506fe14ff634f30b9f.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Logger_4b74f82e", Logger];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_faf4c4506fe14ff634f30b9f.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_faf4c4506fe14ff634f30b9f {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_faf4c4506fe14ff634f30b9f(this.name);
  }

  public override<T>(token: __NeoToken_faf4c4506fe14ff634f30b9f<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_faf4c4506fe14ff634f30b9f<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_faf4c4506fe14ff634f30b9f<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_faf4c4506fe14ff634f30b9f.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_faf4c4506fe14ff634f30b9f<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Logger) return this.$a();
    const __neoPrimary = NeoContainer_faf4c4506fe14ff634f30b9f.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_faf4c4506fe14ff634f30b9f(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = Logger, __neoSeen); if (__neoG !== __neoSeen) { const __neoInst = __neoG as { dispose(): unknown }; const __neoR = __neoInst.dispose(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_faf4c4506fe14ff634f30b9f<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_faf4c4506fe14ff634f30b9f<unknown>[]>(tokens: T): __NeoValues_faf4c4506fe14ff634f30b9f<T>;
  public resolveMany(tokens: readonly __NeoToken_faf4c4506fe14ff634f30b9f<unknown>[]): unknown[] {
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
type NeoContainer_faf4c4506fe14ff634f30b9fAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_faf4c4506fe14ff634f30b9f extends NeoContainer_faf4c4506fe14ff634f30b9fAsyncDisposal {}

export const parent = /* @__PURE__ */ new (NeoContainer_faf4c4506fe14ff634f30b9f.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_faf4c4506fe14ff634f30b9f))("LegacyParent");





type __NeoToken_d79b8e2bdc7abcc0631bc182<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_d79b8e2bdc7abcc0631bc182<T extends readonly __NeoToken_d79b8e2bdc7abcc0631bc182<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_d79b8e2bdc7abcc0631bc182<infer V> ? V : never;
};
type __NeoOverrideEntry_d79b8e2bdc7abcc0631bc182 = readonly [__NeoToken_d79b8e2bdc7abcc0631bc182<unknown>, () => unknown];
type __NeoOverrideInvalid_d79b8e2bdc7abcc0631bc182<E> = E extends __NeoOverrideEntry_d79b8e2bdc7abcc0631bc182
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_d79b8e2bdc7abcc0631bc182<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_d79b8e2bdc7abcc0631bc182<E extends readonly __NeoOverrideEntry_d79b8e2bdc7abcc0631bc182[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_d79b8e2bdc7abcc0631bc182<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_d79b8e2bdc7abcc0631bc182 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_d79b8e2bdc7abcc0631bc182 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_d79b8e2bdc7abcc0631bc182 {
  static __neoInstalled?: typeof NeoContainer_d79b8e2bdc7abcc0631bc182;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_d79b8e2bdc7abcc0631bc182.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_d79b8e2bdc7abcc0631bc182.__neoNoListeners;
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
    const userFactory: (context: NeoContainer_d79b8e2bdc7abcc0631bc182FactoryContext) => Handler | PromiseLike<Handler> = (context) => new Handler(context.resolve(Logger));
    const __neoLease = __neoSharedLease(NeoContainer_d79b8e2bdc7abcc0631bc182.$O$g(), "Handler", this, NeoContainer_d79b8e2bdc7abcc0631bc182.$O$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._resolveInternal(Logger);
    const __neoResult = userFactory(__neoContext);
      __neoExpire();
      
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Handler" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static $O$p: __NeoSharedPolicy | undefined;
  private static $O$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_d79b8e2bdc7abcc0631bc182.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [[Logger, "simple"], ["Logger_4b74f82e", "simple"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_d79b8e2bdc7abcc0631bc182.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_d79b8e2bdc7abcc0631bc182, token: unknown, all: boolean): unknown {
    if (all) return [];
    return host._resolveInternal(token);
  }

  // -- Accessors --
  
  private $a(): Handler {
    let __neoValue: Handler;
    if (this.instances.has(Handler)) __neoValue = this.instances.get(Handler) as Handler;
    else {
      __neoValue = this.$O() as Handler;
      this.instances.set(Handler, __neoValue);
    }
    this.notifyResolve(Handler, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_d79b8e2bdc7abcc0631bc182[],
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

  private static __neoIdleSignal?: NeoContainer_d79b8e2bdc7abcc0631bc182Signal;

  private _neoSignal(): NeoContainer_d79b8e2bdc7abcc0631bc182Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_d79b8e2bdc7abcc0631bc182Signal } }).AbortController;
    return NeoContainer_d79b8e2bdc7abcc0631bc182.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_d79b8e2bdc7abcc0631bc182.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Handler_c8a61823", Handler, "Logger_4b74f82e", Logger];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_d79b8e2bdc7abcc0631bc182.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_d79b8e2bdc7abcc0631bc182 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_d79b8e2bdc7abcc0631bc182(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_d79b8e2bdc7abcc0631bc182<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_d79b8e2bdc7abcc0631bc182<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_d79b8e2bdc7abcc0631bc182<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_d79b8e2bdc7abcc0631bc182.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_d79b8e2bdc7abcc0631bc182<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === Handler) return this.$a();
    const __neoPrimary = NeoContainer_d79b8e2bdc7abcc0631bc182.__neoKey(token);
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

    throw new NeoServiceNotFoundError_d79b8e2bdc7abcc0631bc182(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = Handler, __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_d79b8e2bdc7abcc0631bc182<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_d79b8e2bdc7abcc0631bc182<unknown>[]>(tokens: T): __NeoValues_d79b8e2bdc7abcc0631bc182<T>;
  public resolveMany(tokens: readonly __NeoToken_d79b8e2bdc7abcc0631bc182<unknown>[]): unknown[] {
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
    
    const __neoPrimary = NeoContainer_d79b8e2bdc7abcc0631bc182.__neoKey(token);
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

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_d79b8e2bdc7abcc0631bc182AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_d79b8e2bdc7abcc0631bc182 extends NeoContainer_d79b8e2bdc7abcc0631bc182AsyncDisposal {}
type NeoContainer_d79b8e2bdc7abcc0631bc182Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_d79b8e2bdc7abcc0631bc182FactoryContext = { readonly signal: NeoContainer_d79b8e2bdc7abcc0631bc182Signal; resolve<T>(token: __NeoToken_d79b8e2bdc7abcc0631bc182<T>): T; resolveAll<T>(token: __NeoToken_d79b8e2bdc7abcc0631bc182<T>): T[]; resolveMany<const T extends readonly __NeoToken_d79b8e2bdc7abcc0631bc182<unknown>[]>(tokens: T): __NeoValues_d79b8e2bdc7abcc0631bc182<T>; };

export const child = /* @__PURE__ */ new (NeoContainer_d79b8e2bdc7abcc0631bc182.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_d79b8e2bdc7abcc0631bc182))([parent], "LegacyChild");
// #endregion container

function codeOf(error: unknown): string {
  return error instanceof Error ? error.message.split(':')[0] : String(error);
}

// #region run
export async function run() {
  // Singleton and test override.
  const real = container.resolve(Report).summary();

  // Candidate: wait for the reconfiguration. It needs the plugin option `testOverrides: true`.
  await container.override(Database, () => new FakeDatabase());
  const mocked = container.resolve(Report).summary();
  await container.clearOverrides();
  const restored = container.resolve(Report).summary();
  await container.destroy();
  let afterDestroy = 'no error';
  try {
    container.resolve(Report);
  } catch (error) {
    afterDestroy = codeOf(error);
  }

  // Async factory: initialize once, resolve synchronously, destroy closes the client.
  let asyncBeforeInit = 'no error';
  try {
    asyncApp.resolve(Client);
  } catch (error) {
    asyncBeforeInit = codeOf(error);
  }
  await asyncApp.initialize();
  const asyncEndpoint = asyncApp.resolve(Client).endpoint;
  await asyncApp.destroy();
  let asyncAfterDestroy = 'no error';
  try {
    asyncApp.resolve(Client);
  } catch (error) {
    asyncAfterDestroy = codeOf(error);
  }

  // Parent and child: the child reads the parent's Logger and never closes it.
  const sharedLogger = child.resolve(Handler).logger === parent.resolve(Logger);
  const childLine = child.resolve(Handler).line();
  await child.destroy();
  const parentClosedAfterChild = Logger.closed;
  await parent.destroy();

  return {
    real,
    mocked,
    restored,
    disposed: Database.closed,
    afterDestroy,
    asyncBeforeInit,
    asyncEndpoint,
    asyncClosed: clientsClosed,
    asyncAfterDestroy,
    childLine,
    sharedLogger,
    parentClosedAfterChild,
    parentClosedAfterParent: Logger.closed,
  };
}
// #endregion run
