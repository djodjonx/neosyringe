import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';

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

class Mailer {
  constructor(readonly retries: number) {}

  send(to: string): string {
    return `mail to ${to}`;
  }
}

interface Clock {
  now(): number;
}

const clock = "Clock_6ae24581";
const retries = "PropertyToken:Mailer.retries_29b58b1f";





type __NeoToken_6d3f85488097259262f68fc2<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_6d3f85488097259262f68fc2<T extends readonly __NeoToken_6d3f85488097259262f68fc2<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_6d3f85488097259262f68fc2<infer V> ? V : never;
};
type __NeoOverrideEntry_6d3f85488097259262f68fc2 = readonly [__NeoToken_6d3f85488097259262f68fc2<unknown>, () => unknown];
type __NeoOverrideInvalid_6d3f85488097259262f68fc2<E> = E extends __NeoOverrideEntry_6d3f85488097259262f68fc2
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_6d3f85488097259262f68fc2<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_6d3f85488097259262f68fc2<E extends readonly __NeoOverrideEntry_6d3f85488097259262f68fc2[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_6d3f85488097259262f68fc2<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_6d3f85488097259262f68fc2 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_6d3f85488097259262f68fc2 {
  static __neoInstalled?: typeof NeoContainer_6d3f85488097259262f68fc2;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_6d3f85488097259262f68fc2.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_6d3f85488097259262f68fc2.__neoNoListeners;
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
    const userFactory: () => unknown = () => 3;
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:Mailer.retries" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }
  
  private $P(): unknown {
    const userFactory: () => Clock | PromiseLike<Clock> = () => ({ now: () => 1700 });
    
    const __neoResult = userFactory();
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Clock" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
  }

  // -- Accessors --
  
  private $a(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("PropertyToken:Mailer.retries_29b58b1f")) __neoValue = this.instances.get("PropertyToken:Mailer.retries_29b58b1f");
    else {
      __neoValue = this.$O();
      this.instances.set("PropertyToken:Mailer.retries_29b58b1f", __neoValue);
    }
    this.notifyResolve("PropertyToken:Mailer.retries_29b58b1f", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof Mailer> {
    let __neoValue: InstanceType<typeof Mailer> = this.instances.get(Mailer) as InstanceType<typeof Mailer>;
    if (__neoValue === undefined) {
      __neoValue = new Mailer(this.$a() as ConstructorParameters<typeof Mailer>[0]);
      this.instances.set(Mailer, __neoValue);
    }
    this.notifyResolve(Mailer, __neoValue);
    return __neoValue;
  }
  
  private $c(): Clock {
    let __neoValue: Clock;
    if (this.instances.has("Clock_6ae24581")) __neoValue = this.instances.get("Clock_6ae24581") as Clock;
    else {
      __neoValue = this.$P() as Clock;
      this.instances.set("Clock_6ae24581", __neoValue);
    }
    this.notifyResolve("Clock_6ae24581", __neoValue);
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

  private static __neoIdleSignal?: NeoContainer_6d3f85488097259262f68fc2Signal;

  private _neoSignal(): NeoContainer_6d3f85488097259262f68fc2Signal {
    const __neoNative = (globalThis as { AbortController?: new () => { readonly signal: NeoContainer_6d3f85488097259262f68fc2Signal } }).AbortController;
    return NeoContainer_6d3f85488097259262f68fc2.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() {}, removeEventListener() {} };
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_6d3f85488097259262f68fc2.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Mailer_991d2b82", Mailer];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_6d3f85488097259262f68fc2.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_6d3f85488097259262f68fc2 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_6d3f85488097259262f68fc2(this.name);
  }

  public override<T>(token: __NeoToken_6d3f85488097259262f68fc2<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_6d3f85488097259262f68fc2<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_6d3f85488097259262f68fc2<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_6d3f85488097259262f68fc2.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_6d3f85488097259262f68fc2<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "PropertyToken:Mailer.retries_29b58b1f") return this.$a();
    if (token === Mailer) return this.$b();
    if (token === "Clock_6ae24581") return this.$c();
    const __neoPrimary = NeoContainer_6d3f85488097259262f68fc2.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_6d3f85488097259262f68fc2(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = "Clock_6ae24581", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    try { const __neoG = this._neoTake(__neoK = "PropertyToken:Mailer.retries_29b58b1f", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_6d3f85488097259262f68fc2<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_6d3f85488097259262f68fc2<unknown>[]>(tokens: T): __NeoValues_6d3f85488097259262f68fc2<T>;
  public resolveMany(tokens: readonly __NeoToken_6d3f85488097259262f68fc2<unknown>[]): unknown[] {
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
type NeoContainer_6d3f85488097259262f68fc2AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_6d3f85488097259262f68fc2 extends NeoContainer_6d3f85488097259262f68fc2AsyncDisposal {}
type NeoContainer_6d3f85488097259262f68fc2Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_6d3f85488097259262f68fc2FactoryContext = { readonly signal: NeoContainer_6d3f85488097259262f68fc2Signal; resolve<T>(token: __NeoToken_6d3f85488097259262f68fc2<T>): T; resolveAll<T>(token: __NeoToken_6d3f85488097259262f68fc2<T>): T[]; resolveMany<const T extends readonly __NeoToken_6d3f85488097259262f68fc2<unknown>[]>(tokens: T): __NeoValues_6d3f85488097259262f68fc2<T>; };

export const container = /* @__PURE__ */ new (NeoContainer_6d3f85488097259262f68fc2.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_6d3f85488097259262f68fc2))("ResolveManyApp");
// #endregion container

export async function run() {
  // #region resolve-many
  // One call, one typed tuple: each position has the type of its token. The list must be a literal.
  const [mailer, time, attempts] = container.resolveMany([Mailer, clock, retries]);
  const sent: string = mailer.send('ana');
  const at: number = time.now();
  const tries: number = attempts;
  // #endregion resolve-many

  const [first, second] = container.resolveMany([Mailer, Mailer]);
  const none = container.resolveMany([]);

  // A scope has the same method, over its own caches.
  const scopeA = container.createScope();
  const scopeB = container.createScope();
  const [fromA] = scopeA.resolveMany([Mailer]);
  const [fromB] = scopeB.resolveMany([Mailer]);
  const scopedOnce = scopeA.resolveMany([Mailer])[0] === fromA;

  await scopeA.destroy();
  await scopeB.destroy();
  await container.destroy();
  return {
    sent,
    at,
    tries,
    sameInstance: first === second,
    empty: none.length,
    scopesIsolated: fromA !== fromB,
    scopedOnce,
  };
}
