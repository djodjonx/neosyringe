import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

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

interface Logger {
  log(message: string): string;
}

class ConsoleLogger implements Logger {
  log(message: string): string {
    return `console: ${message}`;
  }
}

class FileLogger implements Logger {
  log(message: string): string {
    return `file: ${message}`;
  }
}

class UserService {
  constructor(readonly logger: Logger) {}
}

class OrderService {
  constructor(readonly logger: Logger) {}
}

const logger = "Logger_e2e587d3";

// The parent owns the logger. Both modules ask it, so both get the same instance.




type __NeoToken_95bd6cf17ece1470eafa22fb<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_95bd6cf17ece1470eafa22fb<T extends readonly __NeoToken_95bd6cf17ece1470eafa22fb<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_95bd6cf17ece1470eafa22fb<infer V> ? V : never;
};
type __NeoOverrideEntry_95bd6cf17ece1470eafa22fb = readonly [__NeoToken_95bd6cf17ece1470eafa22fb<unknown>, () => unknown];
type __NeoOverrideInvalid_95bd6cf17ece1470eafa22fb<E> = E extends __NeoOverrideEntry_95bd6cf17ece1470eafa22fb
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_95bd6cf17ece1470eafa22fb<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_95bd6cf17ece1470eafa22fb<E extends readonly __NeoOverrideEntry_95bd6cf17ece1470eafa22fb[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_95bd6cf17ece1470eafa22fb<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_95bd6cf17ece1470eafa22fb extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_95bd6cf17ece1470eafa22fb {
  static __neoInstalled?: typeof NeoContainer_95bd6cf17ece1470eafa22fb;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_95bd6cf17ece1470eafa22fb.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_95bd6cf17ece1470eafa22fb.__neoNoListeners;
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
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("Logger_e2e587d3") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("Logger_e2e587d3", __neoValue);
    }
    this.notifyResolve("Logger_e2e587d3", __neoValue);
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

  public createScope(): NeoContainer_95bd6cf17ece1470eafa22fb {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_95bd6cf17ece1470eafa22fb(this.name);
  }

  public override<T>(token: __NeoToken_95bd6cf17ece1470eafa22fb<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_95bd6cf17ece1470eafa22fb<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_95bd6cf17ece1470eafa22fb<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_95bd6cf17ece1470eafa22fb.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_95bd6cf17ece1470eafa22fb<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Logger_e2e587d3") return this.$a();
    throw new NeoServiceNotFoundError_95bd6cf17ece1470eafa22fb(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_95bd6cf17ece1470eafa22fb<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_95bd6cf17ece1470eafa22fb<unknown>[]>(tokens: T): __NeoValues_95bd6cf17ece1470eafa22fb<T>;
  public resolveMany(tokens: readonly __NeoToken_95bd6cf17ece1470eafa22fb<unknown>[]): unknown[] {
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
type NeoContainer_95bd6cf17ece1470eafa22fbAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_95bd6cf17ece1470eafa22fb extends NeoContainer_95bd6cf17ece1470eafa22fbAsyncDisposal {}

export const sharedKernel = /* @__PURE__ */ new (NeoContainer_95bd6cf17ece1470eafa22fb.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_95bd6cf17ece1470eafa22fb))("SharedKernel");





type __NeoToken_f9aa558b1eb3814ce4bfc030<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_f9aa558b1eb3814ce4bfc030<T extends readonly __NeoToken_f9aa558b1eb3814ce4bfc030<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_f9aa558b1eb3814ce4bfc030<infer V> ? V : never;
};
type __NeoOverrideEntry_f9aa558b1eb3814ce4bfc030 = readonly [__NeoToken_f9aa558b1eb3814ce4bfc030<unknown>, () => unknown];
type __NeoOverrideInvalid_f9aa558b1eb3814ce4bfc030<E> = E extends __NeoOverrideEntry_f9aa558b1eb3814ce4bfc030
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_f9aa558b1eb3814ce4bfc030<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_f9aa558b1eb3814ce4bfc030<E extends readonly __NeoOverrideEntry_f9aa558b1eb3814ce4bfc030[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_f9aa558b1eb3814ce4bfc030<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_f9aa558b1eb3814ce4bfc030 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_f9aa558b1eb3814ce4bfc030 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_f9aa558b1eb3814ce4bfc030 {
  static __neoInstalled?: typeof NeoContainer_f9aa558b1eb3814ce4bfc030;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_f9aa558b1eb3814ce4bfc030.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_f9aa558b1eb3814ce4bfc030.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof UserService> {
    let __neoValue: InstanceType<typeof UserService> = this.instances.get(UserService) as InstanceType<typeof UserService>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof UserService>[0]>("Logger_e2e587d3"); const __neoBuilt = new UserService(__neoArg0); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(UserService, __neoValue);
    }
    this.notifyResolve(UserService, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_f9aa558b1eb3814ce4bfc030[],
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
    let __neoKeys = NeoContainer_f9aa558b1eb3814ce4bfc030.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["UserService_1ebdcf94", UserService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_f9aa558b1eb3814ce4bfc030.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_f9aa558b1eb3814ce4bfc030 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_f9aa558b1eb3814ce4bfc030(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_f9aa558b1eb3814ce4bfc030<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_f9aa558b1eb3814ce4bfc030<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_f9aa558b1eb3814ce4bfc030<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_f9aa558b1eb3814ce4bfc030.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_f9aa558b1eb3814ce4bfc030<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === UserService) return this.$a();
    const __neoPrimary = NeoContainer_f9aa558b1eb3814ce4bfc030.__neoKey(token);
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

    throw new NeoServiceNotFoundError_f9aa558b1eb3814ce4bfc030(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_f9aa558b1eb3814ce4bfc030<T>): T[];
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

    throw new NeoServiceNotFoundError_f9aa558b1eb3814ce4bfc030(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken_f9aa558b1eb3814ce4bfc030<unknown>[]>(tokens: T): __NeoValues_f9aa558b1eb3814ce4bfc030<T>;
  public resolveMany(tokens: readonly __NeoToken_f9aa558b1eb3814ce4bfc030<unknown>[]): unknown[] {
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
    
    const __neoPrimary = NeoContainer_f9aa558b1eb3814ce4bfc030.__neoKey(token);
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
type NeoContainer_f9aa558b1eb3814ce4bfc030AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_f9aa558b1eb3814ce4bfc030 extends NeoContainer_f9aa558b1eb3814ce4bfc030AsyncDisposal {}

export const userModule = /* @__PURE__ */ new (NeoContainer_f9aa558b1eb3814ce4bfc030.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_f9aa558b1eb3814ce4bfc030))([sharedKernel], "UserModule");





type __NeoToken_d03b044a1dbe284651c443f4<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_d03b044a1dbe284651c443f4<T extends readonly __NeoToken_d03b044a1dbe284651c443f4<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_d03b044a1dbe284651c443f4<infer V> ? V : never;
};
type __NeoOverrideEntry_d03b044a1dbe284651c443f4 = readonly [__NeoToken_d03b044a1dbe284651c443f4<unknown>, () => unknown];
type __NeoOverrideInvalid_d03b044a1dbe284651c443f4<E> = E extends __NeoOverrideEntry_d03b044a1dbe284651c443f4
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_d03b044a1dbe284651c443f4<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_d03b044a1dbe284651c443f4<E extends readonly __NeoOverrideEntry_d03b044a1dbe284651c443f4[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_d03b044a1dbe284651c443f4<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_d03b044a1dbe284651c443f4 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_d03b044a1dbe284651c443f4 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_d03b044a1dbe284651c443f4 {
  static __neoInstalled?: typeof NeoContainer_d03b044a1dbe284651c443f4;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_d03b044a1dbe284651c443f4.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_d03b044a1dbe284651c443f4.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof OrderService> {
    let __neoValue: InstanceType<typeof OrderService> = this.instances.get(OrderService) as InstanceType<typeof OrderService>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof OrderService>[0]>("Logger_e2e587d3"); const __neoBuilt = new OrderService(__neoArg0); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(OrderService, __neoValue);
    }
    this.notifyResolve(OrderService, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_d03b044a1dbe284651c443f4[],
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
    let __neoKeys = NeoContainer_d03b044a1dbe284651c443f4.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["OrderService_56c83bd2", OrderService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_d03b044a1dbe284651c443f4.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_d03b044a1dbe284651c443f4 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_d03b044a1dbe284651c443f4(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_d03b044a1dbe284651c443f4<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_d03b044a1dbe284651c443f4<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_d03b044a1dbe284651c443f4<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_d03b044a1dbe284651c443f4.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_d03b044a1dbe284651c443f4<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === OrderService) return this.$a();
    const __neoPrimary = NeoContainer_d03b044a1dbe284651c443f4.__neoKey(token);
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

    throw new NeoServiceNotFoundError_d03b044a1dbe284651c443f4(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_d03b044a1dbe284651c443f4<T>): T[];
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

    throw new NeoServiceNotFoundError_d03b044a1dbe284651c443f4(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken_d03b044a1dbe284651c443f4<unknown>[]>(tokens: T): __NeoValues_d03b044a1dbe284651c443f4<T>;
  public resolveMany(tokens: readonly __NeoToken_d03b044a1dbe284651c443f4<unknown>[]): unknown[] {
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
    
    const __neoPrimary = NeoContainer_d03b044a1dbe284651c443f4.__neoKey(token);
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
type NeoContainer_d03b044a1dbe284651c443f4AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_d03b044a1dbe284651c443f4 extends NeoContainer_d03b044a1dbe284651c443f4AsyncDisposal {}

export const orderModule = /* @__PURE__ */ new (NeoContainer_d03b044a1dbe284651c443f4.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_d03b044a1dbe284651c443f4))([sharedKernel], "OrderModule");
// #endregion container

// #region hierarchy
// Containers chain: the last one resolves its own services, then Domain's, then Infrastructure's.




type __NeoToken_cc59ea20d12f24c890daa0d6<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_cc59ea20d12f24c890daa0d6<T extends readonly __NeoToken_cc59ea20d12f24c890daa0d6<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_cc59ea20d12f24c890daa0d6<infer V> ? V : never;
};
type __NeoOverrideEntry_cc59ea20d12f24c890daa0d6 = readonly [__NeoToken_cc59ea20d12f24c890daa0d6<unknown>, () => unknown];
type __NeoOverrideInvalid_cc59ea20d12f24c890daa0d6<E> = E extends __NeoOverrideEntry_cc59ea20d12f24c890daa0d6
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_cc59ea20d12f24c890daa0d6<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_cc59ea20d12f24c890daa0d6<E extends readonly __NeoOverrideEntry_cc59ea20d12f24c890daa0d6[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_cc59ea20d12f24c890daa0d6<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_cc59ea20d12f24c890daa0d6 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_cc59ea20d12f24c890daa0d6 {
  static __neoInstalled?: typeof NeoContainer_cc59ea20d12f24c890daa0d6;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_cc59ea20d12f24c890daa0d6.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_cc59ea20d12f24c890daa0d6.__neoNoListeners;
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
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("Logger_e2e587d3") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("Logger_e2e587d3", __neoValue);
    }
    this.notifyResolve("Logger_e2e587d3", __neoValue);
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

  public createScope(): NeoContainer_cc59ea20d12f24c890daa0d6 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_cc59ea20d12f24c890daa0d6(this.name);
  }

  public override<T>(token: __NeoToken_cc59ea20d12f24c890daa0d6<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_cc59ea20d12f24c890daa0d6<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_cc59ea20d12f24c890daa0d6<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_cc59ea20d12f24c890daa0d6.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_cc59ea20d12f24c890daa0d6<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Logger_e2e587d3") return this.$a();
    throw new NeoServiceNotFoundError_cc59ea20d12f24c890daa0d6(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_cc59ea20d12f24c890daa0d6<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_cc59ea20d12f24c890daa0d6<unknown>[]>(tokens: T): __NeoValues_cc59ea20d12f24c890daa0d6<T>;
  public resolveMany(tokens: readonly __NeoToken_cc59ea20d12f24c890daa0d6<unknown>[]): unknown[] {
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
type NeoContainer_cc59ea20d12f24c890daa0d6AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_cc59ea20d12f24c890daa0d6 extends NeoContainer_cc59ea20d12f24c890daa0d6AsyncDisposal {}

export const infrastructure = /* @__PURE__ */ new (NeoContainer_cc59ea20d12f24c890daa0d6.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_cc59ea20d12f24c890daa0d6))("Infrastructure");





type __NeoToken_a71e7b64e5db603226cfd391<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_a71e7b64e5db603226cfd391<T extends readonly __NeoToken_a71e7b64e5db603226cfd391<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_a71e7b64e5db603226cfd391<infer V> ? V : never;
};
type __NeoOverrideEntry_a71e7b64e5db603226cfd391 = readonly [__NeoToken_a71e7b64e5db603226cfd391<unknown>, () => unknown];
type __NeoOverrideInvalid_a71e7b64e5db603226cfd391<E> = E extends __NeoOverrideEntry_a71e7b64e5db603226cfd391
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_a71e7b64e5db603226cfd391<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_a71e7b64e5db603226cfd391<E extends readonly __NeoOverrideEntry_a71e7b64e5db603226cfd391[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_a71e7b64e5db603226cfd391<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_a71e7b64e5db603226cfd391 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_a71e7b64e5db603226cfd391 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_a71e7b64e5db603226cfd391 {
  static __neoInstalled?: typeof NeoContainer_a71e7b64e5db603226cfd391;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_a71e7b64e5db603226cfd391.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_a71e7b64e5db603226cfd391.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof UserService> {
    let __neoValue: InstanceType<typeof UserService> = this.instances.get(UserService) as InstanceType<typeof UserService>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof UserService>[0]>("Logger_e2e587d3"); const __neoBuilt = new UserService(__neoArg0); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(UserService, __neoValue);
    }
    this.notifyResolve(UserService, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_a71e7b64e5db603226cfd391[],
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
    let __neoKeys = NeoContainer_a71e7b64e5db603226cfd391.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["UserService_1ebdcf94", UserService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_a71e7b64e5db603226cfd391.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_a71e7b64e5db603226cfd391 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_a71e7b64e5db603226cfd391(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_a71e7b64e5db603226cfd391<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_a71e7b64e5db603226cfd391<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_a71e7b64e5db603226cfd391<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_a71e7b64e5db603226cfd391.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_a71e7b64e5db603226cfd391<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === UserService) return this.$a();
    const __neoPrimary = NeoContainer_a71e7b64e5db603226cfd391.__neoKey(token);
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

    throw new NeoServiceNotFoundError_a71e7b64e5db603226cfd391(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_a71e7b64e5db603226cfd391<T>): T[];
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

    throw new NeoServiceNotFoundError_a71e7b64e5db603226cfd391(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken_a71e7b64e5db603226cfd391<unknown>[]>(tokens: T): __NeoValues_a71e7b64e5db603226cfd391<T>;
  public resolveMany(tokens: readonly __NeoToken_a71e7b64e5db603226cfd391<unknown>[]): unknown[] {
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
    
    const __neoPrimary = NeoContainer_a71e7b64e5db603226cfd391.__neoKey(token);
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
type NeoContainer_a71e7b64e5db603226cfd391AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_a71e7b64e5db603226cfd391 extends NeoContainer_a71e7b64e5db603226cfd391AsyncDisposal {}

export const domain = /* @__PURE__ */ new (NeoContainer_a71e7b64e5db603226cfd391.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_a71e7b64e5db603226cfd391))([infrastructure], "Domain");





type __NeoToken_c1c63a43a230ac8e32b629b1<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_c1c63a43a230ac8e32b629b1<T extends readonly __NeoToken_c1c63a43a230ac8e32b629b1<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_c1c63a43a230ac8e32b629b1<infer V> ? V : never;
};
type __NeoOverrideEntry_c1c63a43a230ac8e32b629b1 = readonly [__NeoToken_c1c63a43a230ac8e32b629b1<unknown>, () => unknown];
type __NeoOverrideInvalid_c1c63a43a230ac8e32b629b1<E> = E extends __NeoOverrideEntry_c1c63a43a230ac8e32b629b1
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_c1c63a43a230ac8e32b629b1<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_c1c63a43a230ac8e32b629b1<E extends readonly __NeoOverrideEntry_c1c63a43a230ac8e32b629b1[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_c1c63a43a230ac8e32b629b1<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_c1c63a43a230ac8e32b629b1 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_c1c63a43a230ac8e32b629b1 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_c1c63a43a230ac8e32b629b1 {
  static __neoInstalled?: typeof NeoContainer_c1c63a43a230ac8e32b629b1;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_c1c63a43a230ac8e32b629b1.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_c1c63a43a230ac8e32b629b1.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof OrderService> {
    let __neoValue: InstanceType<typeof OrderService> = this.instances.get(OrderService) as InstanceType<typeof OrderService>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof OrderService>[0]>("Logger_e2e587d3"); const __neoBuilt = new OrderService(__neoArg0); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(OrderService, __neoValue);
    }
    this.notifyResolve(OrderService, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_c1c63a43a230ac8e32b629b1[],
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
    let __neoKeys = NeoContainer_c1c63a43a230ac8e32b629b1.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["OrderService_56c83bd2", OrderService, "UserService_1ebdcf94", UserService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_c1c63a43a230ac8e32b629b1.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_c1c63a43a230ac8e32b629b1 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_c1c63a43a230ac8e32b629b1(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_c1c63a43a230ac8e32b629b1<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_c1c63a43a230ac8e32b629b1<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_c1c63a43a230ac8e32b629b1<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_c1c63a43a230ac8e32b629b1.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_c1c63a43a230ac8e32b629b1<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === OrderService) return this.$a();
    const __neoPrimary = NeoContainer_c1c63a43a230ac8e32b629b1.__neoKey(token);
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

    throw new NeoServiceNotFoundError_c1c63a43a230ac8e32b629b1(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_c1c63a43a230ac8e32b629b1<T>): T[];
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

    throw new NeoServiceNotFoundError_c1c63a43a230ac8e32b629b1(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken_c1c63a43a230ac8e32b629b1<unknown>[]>(tokens: T): __NeoValues_c1c63a43a230ac8e32b629b1<T>;
  public resolveMany(tokens: readonly __NeoToken_c1c63a43a230ac8e32b629b1<unknown>[]): unknown[] {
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
    
    const __neoPrimary = NeoContainer_c1c63a43a230ac8e32b629b1.__neoKey(token);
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
type NeoContainer_c1c63a43a230ac8e32b629b1AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_c1c63a43a230ac8e32b629b1 extends NeoContainer_c1c63a43a230ac8e32b629b1AsyncDisposal {}

export const application = /* @__PURE__ */ new (NeoContainer_c1c63a43a230ac8e32b629b1.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_c1c63a43a230ac8e32b629b1))([domain], "Application");
// #endregion hierarchy

// #region lifecycle
// `scoped: true` replaces the token for this container only, and may change its lifecycle.




type __NeoToken_df266e549c38b38e37c8a229<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_df266e549c38b38e37c8a229<T extends readonly __NeoToken_df266e549c38b38e37c8a229<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_df266e549c38b38e37c8a229<infer V> ? V : never;
};
type __NeoOverrideEntry_df266e549c38b38e37c8a229 = readonly [__NeoToken_df266e549c38b38e37c8a229<unknown>, () => unknown];
type __NeoOverrideInvalid_df266e549c38b38e37c8a229<E> = E extends __NeoOverrideEntry_df266e549c38b38e37c8a229
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_df266e549c38b38e37c8a229<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_df266e549c38b38e37c8a229<E extends readonly __NeoOverrideEntry_df266e549c38b38e37c8a229[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_df266e549c38b38e37c8a229<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_df266e549c38b38e37c8a229 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_df266e549c38b38e37c8a229 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_df266e549c38b38e37c8a229 {
  static __neoInstalled?: typeof NeoContainer_df266e549c38b38e37c8a229;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_df266e549c38b38e37c8a229.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_df266e549c38b38e37c8a229.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof FileLogger> {
    const __neoValue: InstanceType<typeof FileLogger> = new FileLogger();
    this.notifyResolve("Logger_e2e587d3", __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_df266e549c38b38e37c8a229[],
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

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_df266e549c38b38e37c8a229 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_df266e549c38b38e37c8a229(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_df266e549c38b38e37c8a229<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_df266e549c38b38e37c8a229<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_df266e549c38b38e37c8a229<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_df266e549c38b38e37c8a229.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_df266e549c38b38e37c8a229<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === "Logger_e2e587d3") return this.$a();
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

    throw new NeoServiceNotFoundError_df266e549c38b38e37c8a229(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_df266e549c38b38e37c8a229<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_df266e549c38b38e37c8a229<unknown>[]>(tokens: T): __NeoValues_df266e549c38b38e37c8a229<T>;
  public resolveMany(tokens: readonly __NeoToken_df266e549c38b38e37c8a229<unknown>[]): unknown[] {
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
type NeoContainer_df266e549c38b38e37c8a229AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_df266e549c38b38e37c8a229 extends NeoContainer_df266e549c38b38e37c8a229AsyncDisposal {}

export const fileModule = /* @__PURE__ */ new (NeoContainer_df266e549c38b38e37c8a229.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_df266e549c38b38e37c8a229))([sharedKernel], "FileModule");
// #endregion lifecycle

export async function run() {
  const shared = userModule.resolve(UserService).logger === orderModule.resolve(OrderService).logger;
  const chained = application.resolve(UserService).logger.log('from the chain');
  const kernelLogger = sharedKernel.resolve(logger) === sharedKernel.resolve(logger);
  const transient = fileModule.resolve(logger) !== fileModule.resolve(logger);
  const local = fileModule.resolve(logger).log('local');
  const result = { shared, chained, kernelLogger, transient, local };
  await fileModule.destroy();
  await orderModule.destroy();
  await userModule.destroy();
  await application.destroy();
  await domain.destroy();
  await infrastructure.destroy();
  await sharedKernel.destroy();
  return result;
}
