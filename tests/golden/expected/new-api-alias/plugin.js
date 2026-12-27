import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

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

interface Logger {
  log(message: string): string;
}

interface Named {
  log(message: string): string;
  name: string;
}

class ConsoleLogger implements Named {
  readonly name = 'console';
  readonly lines: string[] = [];

  log(message: string): string {
    this.lines.push(message);
    return `${this.name}: ${message}`;
  }
}

class Reporter {
  constructor(readonly logger: Logger) {}
}

const logger = "Logger_f36d6b9a";
const named = "Named_33671bcb";
// #endregion services

// #region container




type __NeoToken_c1b939a6fdef1c80140037fa<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_c1b939a6fdef1c80140037fa<T extends readonly __NeoToken_c1b939a6fdef1c80140037fa<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_c1b939a6fdef1c80140037fa<infer V> ? V : never;
};
type __NeoOverrideEntry_c1b939a6fdef1c80140037fa = readonly [__NeoToken_c1b939a6fdef1c80140037fa<unknown>, () => unknown];
type __NeoOverrideInvalid_c1b939a6fdef1c80140037fa<E> = E extends __NeoOverrideEntry_c1b939a6fdef1c80140037fa
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_c1b939a6fdef1c80140037fa<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_c1b939a6fdef1c80140037fa<E extends readonly __NeoOverrideEntry_c1b939a6fdef1c80140037fa[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_c1b939a6fdef1c80140037fa<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_c1b939a6fdef1c80140037fa extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_c1b939a6fdef1c80140037fa {
  static __neoInstalled?: typeof NeoContainer_c1b939a6fdef1c80140037fa;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_c1b939a6fdef1c80140037fa.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_c1b939a6fdef1c80140037fa.__neoNoListeners;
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
  
  private $O(): InstanceType<typeof ConsoleLogger> {
    return new ConsoleLogger();
  }

  // -- Accessors --
  
  private $u(): InstanceType<typeof ConsoleLogger> {
    if (this.instances.has(ConsoleLogger)) return this.instances.get(ConsoleLogger) as InstanceType<typeof ConsoleLogger>;
    const instance = this.$O();
    this.instances.set(ConsoleLogger, instance);
    return instance;
  }
  
  private $b(): InstanceType<typeof ConsoleLogger> {
    const __neoValue = this.$u();
    this.notifyResolve(ConsoleLogger, __neoValue);
    return __neoValue;
  }
  
  private $c(): Named {
    const __neoValue: Named = this.$u();
    this.notifyResolve("Named_33671bcb", __neoValue);
    return __neoValue;
  }
  
  private $a(): Logger {
    const __neoValue: Logger = this.$u();
    this.notifyResolve("Logger_f36d6b9a", __neoValue);
    return __neoValue;
  }
  
  private $d(): InstanceType<typeof Reporter> {
    let __neoValue: InstanceType<typeof Reporter> = this.instances.get(Reporter) as InstanceType<typeof Reporter>;
    if (__neoValue === undefined) {
      __neoValue = new Reporter(this.$a());
      this.instances.set(Reporter, __neoValue);
    }
    this.notifyResolve(Reporter, __neoValue);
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
    let __neoKeys = NeoContainer_c1b939a6fdef1c80140037fa.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ConsoleLogger_07918e37", ConsoleLogger, "Reporter_aad38711", Reporter];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_c1b939a6fdef1c80140037fa.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_c1b939a6fdef1c80140037fa {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_c1b939a6fdef1c80140037fa(this.name);
  }

  public override<T>(token: __NeoToken_c1b939a6fdef1c80140037fa<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_c1b939a6fdef1c80140037fa<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_c1b939a6fdef1c80140037fa<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_c1b939a6fdef1c80140037fa.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_c1b939a6fdef1c80140037fa<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === ConsoleLogger) return this.$b();
    if (token === "Named_33671bcb") return this.$c();
    if (token === "Logger_f36d6b9a") return this.$a();
    if (token === Reporter) return this.$d();
    const __neoPrimary = NeoContainer_c1b939a6fdef1c80140037fa.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_c1b939a6fdef1c80140037fa(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_c1b939a6fdef1c80140037fa<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_c1b939a6fdef1c80140037fa<unknown>[]>(tokens: T): __NeoValues_c1b939a6fdef1c80140037fa<T>;
  public resolveMany(tokens: readonly __NeoToken_c1b939a6fdef1c80140037fa<unknown>[]): unknown[] {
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
type NeoContainer_c1b939a6fdef1c80140037faAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_c1b939a6fdef1c80140037fa extends NeoContainer_c1b939a6fdef1c80140037faAsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_c1b939a6fdef1c80140037fa.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_c1b939a6fdef1c80140037fa))("AliasApp");
// #endregion container

export async function run() {
  // #region reads
  // Every token answers the one singleton of the target: the alias builds nothing and caches nothing.
  const direct = container.resolve(ConsoleLogger);
  const viaNamed = container.resolve(named);
  const viaLogger = container.resolve(logger);
  const reporter = container.resolve(Reporter);
  // #endregion reads

  reporter.logger.log('from the reporter');
  const answer: string = viaLogger.log('hello');
  const result = {
    sameInstance: direct === viaNamed && viaNamed === viaLogger,
    reporterSharesIt: reporter.logger === direct,
    answer,
    lines: direct.lines,
  };
  await container.destroy();
  return result;
}
