import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';

// #region property-token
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

class ApiService {
  constructor(
    readonly apiUrl: string,
    readonly timeout: number,
  ) {}
}

const apiUrl = "PropertyToken:ApiService.apiUrl_9f0ec228";
const timeout = "PropertyToken:ApiService.timeout_aa2acf96";



const __neoCapture_Container_16a7219e_1 = 5000;

type __NeoToken_a289110f4f1c69fcf74a79fe<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_a289110f4f1c69fcf74a79fe<T extends readonly __NeoToken_a289110f4f1c69fcf74a79fe<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_a289110f4f1c69fcf74a79fe<infer V> ? V : never;
};
type __NeoOverrideEntry_a289110f4f1c69fcf74a79fe = readonly [__NeoToken_a289110f4f1c69fcf74a79fe<unknown>, () => unknown];
type __NeoOverrideInvalid_a289110f4f1c69fcf74a79fe<E> = E extends __NeoOverrideEntry_a289110f4f1c69fcf74a79fe
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_a289110f4f1c69fcf74a79fe<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_a289110f4f1c69fcf74a79fe<E extends readonly __NeoOverrideEntry_a289110f4f1c69fcf74a79fe[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_a289110f4f1c69fcf74a79fe<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_a289110f4f1c69fcf74a79fe extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_a289110f4f1c69fcf74a79fe {
  static __neoInstalled?: typeof NeoContainer_a289110f4f1c69fcf74a79fe;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_a289110f4f1c69fcf74a79fe.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_a289110f4f1c69fcf74a79fe.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = new WeakSet<object>(((__neoSeeds: readonly unknown[]) => __neoSeeds.filter((__neoHeld): __neoHeld is object => (typeof __neoHeld === 'object' && __neoHeld !== null) || typeof __neoHeld === 'function'))([__neoCapture_Container_16a7219e_1]));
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
    return __neoCapture_Container_16a7219e_1;
  }

  // -- Accessors --
  
  private $a(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiService.apiUrl_9f0ec228")) __neoValue = this.instances.get("PropertyToken:ApiService.apiUrl_9f0ec228");
    else {
      __neoValue = this.$O();
      this.instances.set("PropertyToken:ApiService.apiUrl_9f0ec228", __neoValue);
    }
    this.notifyResolve("PropertyToken:ApiService.apiUrl_9f0ec228", __neoValue);
    return __neoValue;
  }
  
  private $b(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:ApiService.timeout_aa2acf96")) __neoValue = this.instances.get("PropertyToken:ApiService.timeout_aa2acf96");
    else {
      __neoValue = this.$P();
      this.instances.set("PropertyToken:ApiService.timeout_aa2acf96", __neoValue); this._neoBorrow(__neoValue);
    }
    this.notifyResolve("PropertyToken:ApiService.timeout_aa2acf96", __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof ApiService> {
    let __neoValue: InstanceType<typeof ApiService> = this.instances.get(ApiService) as InstanceType<typeof ApiService>;
    if (__neoValue === undefined) {
      __neoValue = new ApiService(this.$a() as ConstructorParameters<typeof ApiService>[0], this.$b() as ConstructorParameters<typeof ApiService>[1]);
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

  private static __neoIdleSignal?: NeoContainer_a289110f4f1c69fcf74a79feSignal;

  private _neoSignal(): NeoContainer_a289110f4f1c69fcf74a79feSignal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_a289110f4f1c69fcf74a79feSignal } }).AbortController;
    return NeoContainer_a289110f4f1c69fcf74a79fe.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_a289110f4f1c69fcf74a79fe.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["ApiService_be3eb895", ApiService];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_a289110f4f1c69fcf74a79fe.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_a289110f4f1c69fcf74a79fe {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_a289110f4f1c69fcf74a79fe(this.name);
  }

  public override<T>(token: __NeoToken_a289110f4f1c69fcf74a79fe<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_a289110f4f1c69fcf74a79fe<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_a289110f4f1c69fcf74a79fe<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_a289110f4f1c69fcf74a79fe.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_a289110f4f1c69fcf74a79fe<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "PropertyToken:ApiService.apiUrl_9f0ec228") return this.$a();
    if (token === "PropertyToken:ApiService.timeout_aa2acf96") return this.$b();
    if (token === ApiService) return this.$c();
    const __neoPrimary = NeoContainer_a289110f4f1c69fcf74a79fe.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_a289110f4f1c69fcf74a79fe(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = "PropertyToken:ApiService.apiUrl_9f0ec228", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_a289110f4f1c69fcf74a79fe<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_a289110f4f1c69fcf74a79fe<unknown>[]>(tokens: T): __NeoValues_a289110f4f1c69fcf74a79fe<T>;
  public resolveMany(tokens: readonly __NeoToken_a289110f4f1c69fcf74a79fe<unknown>[]): unknown[] {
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
type NeoContainer_a289110f4f1c69fcf74a79feAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_a289110f4f1c69fcf74a79fe extends NeoContainer_a289110f4f1c69fcf74a79feAsyncDisposal {}
type NeoContainer_a289110f4f1c69fcf74a79feSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_a289110f4f1c69fcf74a79feFactoryContext = { readonly signal: NeoContainer_a289110f4f1c69fcf74a79feSignal; resolve<T>(token: __NeoToken_a289110f4f1c69fcf74a79fe<T>): T; resolveAll<T>(token: __NeoToken_a289110f4f1c69fcf74a79fe<T>): T[]; resolveMany<const T extends readonly __NeoToken_a289110f4f1c69fcf74a79fe<unknown>[]>(tokens: T): __NeoValues_a289110f4f1c69fcf74a79fe<T>; };

export const container = /* @__PURE__ */ new (NeoContainer_a289110f4f1c69fcf74a79fe.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_a289110f4f1c69fcf74a79fe))("PropertyTokenApp");
// #endregion property-token

export function run(): string {
  // #region resolve
  const service = container.resolve(ApiService);
  const line = `${service.apiUrl} ${service.timeout}`;
  // #endregion resolve
  return line;
}
