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

class ConsoleLogger implements Logger {
  log(message: string): string {
    return `console: ${message}`;
  }
}

class SilentLogger implements Logger {
  log(): string {
    return 'silent';
  }
}

const logger = "Logger_25112f3e";





type __NeoToken_932032aed5ce422c3ab20d70<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_932032aed5ce422c3ab20d70<T extends readonly __NeoToken_932032aed5ce422c3ab20d70<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_932032aed5ce422c3ab20d70<infer V> ? V : never;
};
type __NeoOverrideEntry_932032aed5ce422c3ab20d70 = readonly [__NeoToken_932032aed5ce422c3ab20d70<unknown>, () => unknown];
type __NeoOverrideInvalid_932032aed5ce422c3ab20d70<E> = E extends __NeoOverrideEntry_932032aed5ce422c3ab20d70
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_932032aed5ce422c3ab20d70<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_932032aed5ce422c3ab20d70<E extends readonly __NeoOverrideEntry_932032aed5ce422c3ab20d70[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_932032aed5ce422c3ab20d70<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_932032aed5ce422c3ab20d70 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_932032aed5ce422c3ab20d70 {
  static __neoInstalled?: typeof NeoContainer_932032aed5ce422c3ab20d70;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_932032aed5ce422c3ab20d70.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_932032aed5ce422c3ab20d70.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof ConsoleLogger> {
    const __neoValue = this.$u();
    this.notifyResolve(ConsoleLogger, __neoValue);
    return __neoValue;
  }
  
  private $b(): Logger {
    const __neoValue: Logger = this.$u();
    this.notifyResolve("Logger_25112f3e", __neoValue);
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
    let __neoKeys = NeoContainer_932032aed5ce422c3ab20d70.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ConsoleLogger_8c65915a", ConsoleLogger];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_932032aed5ce422c3ab20d70.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_932032aed5ce422c3ab20d70 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_932032aed5ce422c3ab20d70(this.name);
  }

  public override<T>(token: __NeoToken_932032aed5ce422c3ab20d70<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_932032aed5ce422c3ab20d70<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_932032aed5ce422c3ab20d70<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_932032aed5ce422c3ab20d70.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_932032aed5ce422c3ab20d70<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === ConsoleLogger) return this.$a();
    if (token === "Logger_25112f3e") return this.$b();
    const __neoPrimary = NeoContainer_932032aed5ce422c3ab20d70.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_932032aed5ce422c3ab20d70(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_932032aed5ce422c3ab20d70<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_932032aed5ce422c3ab20d70<unknown>[]>(tokens: T): __NeoValues_932032aed5ce422c3ab20d70<T>;
  public resolveMany(tokens: readonly __NeoToken_932032aed5ce422c3ab20d70<unknown>[]): unknown[] {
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
type NeoContainer_932032aed5ce422c3ab20d70AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_932032aed5ce422c3ab20d70 extends NeoContainer_932032aed5ce422c3ab20d70AsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_932032aed5ce422c3ab20d70.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_932032aed5ce422c3ab20d70))("AliasOverrideApp");
// #endregion services

export async function run() {
  // #region alias
  // Override the target: the alias, and every service that reads it, see the mock.
  await container.override(ConsoleLogger, () => new SilentLogger());
  const viaAlias = container.resolve(logger).log('hi');
  const viaTarget = container.resolve(ConsoleLogger).log('hi');

  // Override the alias itself: refused, nothing changes. The message names the target.
  const refused = await container.override(logger, () => new SilentLogger()).then(
    () => 'accepted',
    (error: unknown) => (error instanceof Error && 'code' in error ? String(error.code) : 'no code'),
  );
  await container.clearOverrides();
  // #endregion alias
  const restored = container.resolve(logger).log('hi').split(':')[0];
  await container.destroy();
  return { viaAlias, viaTarget, refused, restored };
}
