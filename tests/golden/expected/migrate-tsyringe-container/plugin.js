import 'reflect-metadata';
import { container as legacyContainer, injectable } from 'tsyringe';
import { declareContainerTokens, defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region legacy
// Your existing tsyringe setup stays as it is.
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

@injectable()
class AuthService {
  validateToken(token: string): boolean {
    return token === 'valid-token';
  }
}

@injectable()
class LegacyUserRepository {
  findById(id: string): { id: string; name: string } {
    return { id, name: 'John' };
  }
}

legacyContainer.registerSingleton(AuthService);
legacyContainer.registerSingleton(LegacyUserRepository);
// #endregion legacy

// #region declare
// Say which classes tsyringe provides. The build checks `resolve(AuthService)` against this list.
const legacy = declareContainerTokens<{
  AuthService: AuthService;
  LegacyUserRepository: LegacyUserRepository;
}>(legacyContainer);
// #endregion declare

// #region bridge
interface UserRepository {
  findById(id: string): { id: string; name: string };
}

interface Logger {
  log(message: string): string;
}

class ConsoleLogger implements Logger {
  log(message: string): string {
    return `console: ${message}`;
  }
}

class UserService {
  constructor(
    private repo: UserRepository, // an interface: the factory below reads it from tsyringe
    private logger: Logger,
    readonly auth: AuthService, // a declared class: the tsyringe instance itself
  ) {}

  greet(id: string): string {
    return this.logger.log(`hello ${this.repo.findById(id).name}`);
  }
}





type __NeoToken_db8e1b8f7f6987fcc3582ded<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_db8e1b8f7f6987fcc3582ded<T extends readonly __NeoToken_db8e1b8f7f6987fcc3582ded<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_db8e1b8f7f6987fcc3582ded<infer V> ? V : never;
};
type __NeoOverrideEntry_db8e1b8f7f6987fcc3582ded = readonly [__NeoToken_db8e1b8f7f6987fcc3582ded<unknown>, () => unknown];
type __NeoOverrideInvalid_db8e1b8f7f6987fcc3582ded<E> = E extends __NeoOverrideEntry_db8e1b8f7f6987fcc3582ded
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_db8e1b8f7f6987fcc3582ded<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_db8e1b8f7f6987fcc3582ded<E extends readonly __NeoOverrideEntry_db8e1b8f7f6987fcc3582ded[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_db8e1b8f7f6987fcc3582ded<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_db8e1b8f7f6987fcc3582ded = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_db8e1b8f7f6987fcc3582ded extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_db8e1b8f7f6987fcc3582ded {
  static __neoInstalled?: typeof NeoContainer_db8e1b8f7f6987fcc3582ded;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoNoListeners;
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
    const userFactory: () => UserRepository | PromiseLike<UserRepository> = () => legacyContainer.resolve(LegacyUserRepository);
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "UserRepository" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private $a(): UserRepository {
    let __neoValue: UserRepository;
    if (this.instances.has("UserRepository_d5e87a45")) __neoValue = this.instances.get("UserRepository_d5e87a45") as UserRepository;
    else {
      __neoValue = this.$O() as UserRepository;
      this.instances.set("UserRepository_d5e87a45", __neoValue);
    }
    this.notifyResolve("UserRepository_d5e87a45", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof ConsoleLogger> {
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("Logger_f435351c") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("Logger_f435351c", __neoValue);
    }
    this.notifyResolve("Logger_f435351c", __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof UserService> {
    let __neoValue: InstanceType<typeof UserService> = this.instances.get(UserService) as InstanceType<typeof UserService>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg2 = this._neoCtorArg<ConstructorParameters<typeof UserService>[2]>(AuthService); const __neoBuilt = new UserService(this.$a(), this.$b(), __neoArg2); if ((__neoBuilt as unknown) === __neoArg2) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(UserService, __neoValue);
    }
    this.notifyResolve(UserService, __neoValue);
    return __neoValue;
  }

  constructor(
    private legacy?: NeoLegacyParent_db8e1b8f7f6987fcc3582ded[],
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

  private static __neoIdleSignal?: NeoContainer_db8e1b8f7f6987fcc3582dedSignal;

  private _neoSignal(): NeoContainer_db8e1b8f7f6987fcc3582dedSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_db8e1b8f7f6987fcc3582dedSignal } }).AbortController;
    return NeoContainer_db8e1b8f7f6987fcc3582ded.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["UserService_d95d4d9c", UserService, "AuthService_3e42965d", AuthService, "LegacyUserRepository_af5d7189", LegacyUserRepository];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_db8e1b8f7f6987fcc3582ded.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_db8e1b8f7f6987fcc3582ded {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_db8e1b8f7f6987fcc3582ded(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_db8e1b8f7f6987fcc3582ded<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_db8e1b8f7f6987fcc3582ded<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_db8e1b8f7f6987fcc3582ded<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_db8e1b8f7f6987fcc3582ded.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_db8e1b8f7f6987fcc3582ded<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    
    
    if (token === "UserRepository_d5e87a45") return this.$a();
    if (token === "Logger_f435351c") return this.$b();
    if (token === UserService) return this.$c();
    const __neoPrimary = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoKey(token);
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

    throw new NeoServiceNotFoundError_db8e1b8f7f6987fcc3582ded(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = "UserRepository_d5e87a45", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_db8e1b8f7f6987fcc3582ded<T>): T[];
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

    throw new NeoServiceNotFoundError_db8e1b8f7f6987fcc3582ded(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken_db8e1b8f7f6987fcc3582ded<unknown>[]>(tokens: T): __NeoValues_db8e1b8f7f6987fcc3582ded<T>;
  public resolveMany(tokens: readonly __NeoToken_db8e1b8f7f6987fcc3582ded<unknown>[]): unknown[] {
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
    
    const __neoPrimary = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoKey(token);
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
type NeoContainer_db8e1b8f7f6987fcc3582dedAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_db8e1b8f7f6987fcc3582ded extends NeoContainer_db8e1b8f7f6987fcc3582dedAsyncDisposal {}
type NeoContainer_db8e1b8f7f6987fcc3582dedSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_db8e1b8f7f6987fcc3582dedFactoryContext = { readonly signal: NeoContainer_db8e1b8f7f6987fcc3582dedSignal; resolve<T>(token: __NeoToken_db8e1b8f7f6987fcc3582ded<T>): T; resolveAll<T>(token: __NeoToken_db8e1b8f7f6987fcc3582ded<T>): T[]; resolveMany<const T extends readonly __NeoToken_db8e1b8f7f6987fcc3582ded<unknown>[]>(tokens: T): __NeoValues_db8e1b8f7f6987fcc3582ded<T>; };

export const appContainer = /* @__PURE__ */ new (NeoContainer_db8e1b8f7f6987fcc3582ded.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_db8e1b8f7f6987fcc3582ded))([legacy], "AppContainer");
// #endregion bridge

// #region run
const auth = appContainer.resolve(AuthService); // the tsyringe instance
auth.validateToken('valid-token'); // true

const userService = appContainer.resolve(UserService);
userService.greet('1'); // 'console: hello John'
// #endregion run

export function run() {
  return {
    validToken: appContainer.resolve(AuthService).validateToken('valid-token'),
    wrongToken: appContainer.resolve(AuthService).validateToken('wrong-token'),
    sameInstance: appContainer.resolve(AuthService) === legacyContainer.resolve(AuthService),
    sameInService: appContainer.resolve(UserService).auth === legacyContainer.resolve(AuthService),
    greeting: appContainer.resolve(UserService).greet('1'),
  };
}
