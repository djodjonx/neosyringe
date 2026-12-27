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

class ApiService {
  constructor(private readonly logger: Logger) {}

  call(): string {
    return `api via ${this.logger.log('call').split(':')[0]}`;
  }
}

const logger = "Logger_bf244d93";
// #endregion services

// #region container
// You write this. The build plugin replaces the call with a generated container class.




type __NeoToken_4252eeb6d4ebb6aae4007d08<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_4252eeb6d4ebb6aae4007d08<T extends readonly __NeoToken_4252eeb6d4ebb6aae4007d08<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_4252eeb6d4ebb6aae4007d08<infer V> ? V : never;
};
type __NeoOverrideEntry_4252eeb6d4ebb6aae4007d08 = readonly [__NeoToken_4252eeb6d4ebb6aae4007d08<unknown>, () => unknown];
type __NeoOverrideInvalid_4252eeb6d4ebb6aae4007d08<E> = E extends __NeoOverrideEntry_4252eeb6d4ebb6aae4007d08
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_4252eeb6d4ebb6aae4007d08<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_4252eeb6d4ebb6aae4007d08<E extends readonly __NeoOverrideEntry_4252eeb6d4ebb6aae4007d08[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_4252eeb6d4ebb6aae4007d08<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_4252eeb6d4ebb6aae4007d08 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_4252eeb6d4ebb6aae4007d08 {
  static __neoInstalled?: typeof NeoContainer_4252eeb6d4ebb6aae4007d08;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_4252eeb6d4ebb6aae4007d08.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_4252eeb6d4ebb6aae4007d08.__neoNoListeners;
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
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("Logger_bf244d93") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("Logger_bf244d93", __neoValue);
    }
    this.notifyResolve("Logger_bf244d93", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof ApiService> {
    let __neoValue: InstanceType<typeof ApiService> = this.instances.get(ApiService) as InstanceType<typeof ApiService>;
    if (__neoValue === undefined) {
      __neoValue = new ApiService(this.$a());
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

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_4252eeb6d4ebb6aae4007d08.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ApiService_d4d1fcfa", ApiService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_4252eeb6d4ebb6aae4007d08.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_4252eeb6d4ebb6aae4007d08 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_4252eeb6d4ebb6aae4007d08(this.name);
  }

  public override<T>(token: __NeoToken_4252eeb6d4ebb6aae4007d08<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_4252eeb6d4ebb6aae4007d08<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_4252eeb6d4ebb6aae4007d08<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_4252eeb6d4ebb6aae4007d08.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_4252eeb6d4ebb6aae4007d08<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Logger_bf244d93") return this.$a();
    if (token === ApiService) return this.$b();
    const __neoPrimary = NeoContainer_4252eeb6d4ebb6aae4007d08.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_4252eeb6d4ebb6aae4007d08(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_4252eeb6d4ebb6aae4007d08<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_4252eeb6d4ebb6aae4007d08<unknown>[]>(tokens: T): __NeoValues_4252eeb6d4ebb6aae4007d08<T>;
  public resolveMany(tokens: readonly __NeoToken_4252eeb6d4ebb6aae4007d08<unknown>[]): unknown[] {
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
type NeoContainer_4252eeb6d4ebb6aae4007d08AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_4252eeb6d4ebb6aae4007d08 extends NeoContainer_4252eeb6d4ebb6aae4007d08AsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_4252eeb6d4ebb6aae4007d08.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_4252eeb6d4ebb6aae4007d08))("AppContainer");
// #endregion container

// #region use
export async function run() {
  const answer = container.resolve(ApiService).call();
  await container.destroy();
  return answer;
}
// #endregion use
