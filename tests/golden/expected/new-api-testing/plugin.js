/// <reference lib="esnext.disposable" />
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// -- Shared helpers --
type __NeoSharedSignal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type __NeoSharedController = { readonly signal: __NeoSharedSignal; abort(reason?: unknown): void };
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

interface Mailer {
  send(to: string): string;
}

interface Sms {
  send(to: string): string;
}

class SmtpMailer implements Mailer {
  send(to: string): string {
    return `smtp:${to}`;
  }
}

class TwilioSms implements Sms {
  send(to: string): string {
    return `sms:${to}`;
  }
}

class Welcome {
  constructor(readonly mailer: Mailer) {}

  run(to: string): string {
    return this.mailer.send(to);
  }
}

// #region smallest
const mailer = "Mailer_ba5b38e1";
const sms = "Sms_4b8ce18e";





type __NeoToken_aa012bb04df38f8bbdc2cd07<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_aa012bb04df38f8bbdc2cd07<T extends readonly __NeoToken_aa012bb04df38f8bbdc2cd07<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_aa012bb04df38f8bbdc2cd07<infer V> ? V : never;
};
type __NeoOverrideEntry_aa012bb04df38f8bbdc2cd07 = readonly [__NeoToken_aa012bb04df38f8bbdc2cd07<unknown>, () => unknown];
type __NeoOverrideInvalid_aa012bb04df38f8bbdc2cd07<E> = E extends __NeoOverrideEntry_aa012bb04df38f8bbdc2cd07
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_aa012bb04df38f8bbdc2cd07<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_aa012bb04df38f8bbdc2cd07<E extends readonly __NeoOverrideEntry_aa012bb04df38f8bbdc2cd07[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_aa012bb04df38f8bbdc2cd07<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_aa012bb04df38f8bbdc2cd07 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_aa012bb04df38f8bbdc2cd07 {
  static __neoInstalled?: typeof NeoContainer_aa012bb04df38f8bbdc2cd07;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_aa012bb04df38f8bbdc2cd07.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_aa012bb04df38f8bbdc2cd07.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof SmtpMailer> {
    let __neoValue: InstanceType<typeof SmtpMailer> = this.instances.get("Mailer_ba5b38e1") as InstanceType<typeof SmtpMailer>;
    if (__neoValue === undefined) {
      __neoValue = new SmtpMailer();
      this.instances.set("Mailer_ba5b38e1", __neoValue);
    }
    this.notifyResolve("Mailer_ba5b38e1", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof TwilioSms> {
    let __neoValue: InstanceType<typeof TwilioSms> = this.instances.get("Sms_4b8ce18e") as InstanceType<typeof TwilioSms>;
    if (__neoValue === undefined) {
      __neoValue = new TwilioSms();
      this.instances.set("Sms_4b8ce18e", __neoValue);
    }
    this.notifyResolve("Sms_4b8ce18e", __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof Welcome> {
    let __neoValue: InstanceType<typeof Welcome> = this.instances.get(Welcome) as InstanceType<typeof Welcome>;
    if (__neoValue === undefined) {
      __neoValue = new Welcome(this.$a());
      this.instances.set(Welcome, __neoValue);
    }
    this.notifyResolve(Welcome, __neoValue);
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

  public createScope(): NeoContainer_aa012bb04df38f8bbdc2cd07 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_aa012bb04df38f8bbdc2cd07(this.name);
  }

  public override<T>(token: __NeoToken_aa012bb04df38f8bbdc2cd07<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_aa012bb04df38f8bbdc2cd07<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_aa012bb04df38f8bbdc2cd07<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_aa012bb04df38f8bbdc2cd07.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_aa012bb04df38f8bbdc2cd07<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Mailer_ba5b38e1") return this.$a();
    if (token === "Sms_4b8ce18e") return this.$b();
    if (token === Welcome) return this.$c();
    throw new NeoServiceNotFoundError_aa012bb04df38f8bbdc2cd07(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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

  public resolveAll<T>(token: __NeoToken_aa012bb04df38f8bbdc2cd07<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_aa012bb04df38f8bbdc2cd07<unknown>[]>(tokens: T): __NeoValues_aa012bb04df38f8bbdc2cd07<T>;
  public resolveMany(tokens: readonly __NeoToken_aa012bb04df38f8bbdc2cd07<unknown>[]): unknown[] {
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
type NeoContainer_aa012bb04df38f8bbdc2cd07AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_aa012bb04df38f8bbdc2cd07 extends NeoContainer_aa012bb04df38f8bbdc2cd07AsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_aa012bb04df38f8bbdc2cd07.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_aa012bb04df38f8bbdc2cd07))("TestedApp");

// Build with `testOverrides: true`. Await the override, then resolve: the consumer is rebuilt around the mock.
export async function smallest(): Promise<string> {
  await container.override(mailer, () => ({ send: (to: string) => `fake:${to}` }));
  const sent = container.resolve(Welcome).run('ana'); // 'fake:ana'
  await container.clearOverrides();
  return sent;
}
// #endregion smallest

// #region reset
export async function reset(): Promise<string[]> {
  await container.overrideMany([
    [mailer, () => ({ send: (to: string) => `a:${to}` })],
    [sms, () => ({ send: (to: string) => `b:${to}` })],
  ]);
  const mocked = [container.resolve(mailer).send('ana'), container.resolve(sms).send('ana')];
  await container.clearOverrides();
  return [...mocked, container.resolve(mailer).send('ana')]; // the real mailer is back
}
// #endregion reset

// #region disposable
class Connection {
  closed = false;

  dispose(): void {
    this.closed = true;
  }
}





type __NeoToken_d8193158f1ce6738df094638<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_d8193158f1ce6738df094638<T extends readonly __NeoToken_d8193158f1ce6738df094638<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_d8193158f1ce6738df094638<infer V> ? V : never;
};
type __NeoOverrideEntry_d8193158f1ce6738df094638 = readonly [__NeoToken_d8193158f1ce6738df094638<unknown>, () => unknown];
type __NeoOverrideInvalid_d8193158f1ce6738df094638<E> = E extends __NeoOverrideEntry_d8193158f1ce6738df094638
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_d8193158f1ce6738df094638<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_d8193158f1ce6738df094638<E extends readonly __NeoOverrideEntry_d8193158f1ce6738df094638[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_d8193158f1ce6738df094638<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_d8193158f1ce6738df094638 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_d8193158f1ce6738df094638 {
  static __neoInstalled?: typeof NeoContainer_d8193158f1ce6738df094638;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_d8193158f1ce6738df094638.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_d8193158f1ce6738df094638.__neoNoListeners;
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
  
  private $a(): InstanceType<typeof Connection> {
    let __neoValue: InstanceType<typeof Connection> = this.instances.get(Connection) as InstanceType<typeof Connection>;
    if (__neoValue === undefined) {
      __neoValue = new Connection();
      this.instances.set(Connection, __neoValue);
    }
    this.notifyResolve(Connection, __neoValue);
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

  public createScope(): NeoContainer_d8193158f1ce6738df094638 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_d8193158f1ce6738df094638(this.name);
  }

  public override<T>(token: __NeoToken_d8193158f1ce6738df094638<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_d8193158f1ce6738df094638<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_d8193158f1ce6738df094638<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_d8193158f1ce6738df094638.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_d8193158f1ce6738df094638<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Connection) return this.$a();
    throw new NeoServiceNotFoundError_d8193158f1ce6738df094638(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = Connection, __neoSeen); if (__neoG !== __neoSeen) { const __neoInst = __neoG as { dispose(): unknown }; const __neoR = __neoInst.dispose(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_d8193158f1ce6738df094638<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_d8193158f1ce6738df094638<unknown>[]>(tokens: T): __NeoValues_d8193158f1ce6738df094638<T>;
  public resolveMany(tokens: readonly __NeoToken_d8193158f1ce6738df094638<unknown>[]): unknown[] {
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
type NeoContainer_d8193158f1ce6738df094638AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_d8193158f1ce6738df094638 extends NeoContainer_d8193158f1ce6738df094638AsyncDisposal {}

export const disposables = /* @__PURE__ */ new (NeoContainer_d8193158f1ce6738df094638.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_d8193158f1ce6738df094638))("Disposables");

// A scope closes what it built. `await using` calls `scope.destroy()` when the block ends.
export async function disposable(): Promise<boolean> {
  let built: Connection;
  {
    await using scope = disposables.createScope();
    built = scope.resolve(Connection);
  }
  return built.closed; // true
}
// #endregion disposable

// #region async
interface Client {
  id: string;
}

const client = "Client_ad611069";





type __NeoToken_cdf5a732645ae7dcdda2f459<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_cdf5a732645ae7dcdda2f459<T extends readonly __NeoToken_cdf5a732645ae7dcdda2f459<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_cdf5a732645ae7dcdda2f459<infer V> ? V : never;
};
type __NeoOverrideEntry_cdf5a732645ae7dcdda2f459 = readonly [__NeoToken_cdf5a732645ae7dcdda2f459<unknown>, () => unknown];
type __NeoOverrideInvalid_cdf5a732645ae7dcdda2f459<E> = E extends __NeoOverrideEntry_cdf5a732645ae7dcdda2f459
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_cdf5a732645ae7dcdda2f459<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_cdf5a732645ae7dcdda2f459<E extends readonly __NeoOverrideEntry_cdf5a732645ae7dcdda2f459[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_cdf5a732645ae7dcdda2f459<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_cdf5a732645ae7dcdda2f459 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_cdf5a732645ae7dcdda2f459 {
  static __neoInstalled?: typeof NeoContainer_cdf5a732645ae7dcdda2f459;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_cdf5a732645ae7dcdda2f459.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_cdf5a732645ae7dcdda2f459.__neoNoListeners;
  private _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: NeoContainer_cdf5a732645ae7dcdda2f459Controller | undefined; signal?: NeoContainer_cdf5a732645ae7dcdda2f459Signal | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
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
    const userFactory: () => Client | PromiseLike<Client> = async (): Promise<Client> => ({ id: 'real' });
    
    this._syncInit = (this._syncInit ?? 0) + 1;
    try {
      const __neoResult = userFactory();
      if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
        return Promise.resolve(__neoResult);
      }
      return __neoResult;
    } finally {
      this._syncInit = (this._syncInit ?? 0) - 1;
    }
  }

  // -- Accessors --
  
  private $a(): Client {
    if (!this.instances.has("Client_ad611069")) throw new Error('async singleton is not prepared: ' + __neoSharedFormatToken("Client_ad611069"));
    const __neoValue: Client = this.instances.get("Client_ad611069") as Client;
    this.notifyResolve("Client_ad611069", __neoValue);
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

  private static __neoIdleSignal?: NeoContainer_cdf5a732645ae7dcdda2f459Signal;

  private static __neoIdle(): NeoContainer_cdf5a732645ae7dcdda2f459Signal {
    return NeoContainer_cdf5a732645ae7dcdda2f459.__neoIdleSignal ??= __neoSharedController().signal;
  }

  private _neoSignal(): NeoContainer_cdf5a732645ae7dcdda2f459Signal {
    if (!this._initRunning) return NeoContainer_cdf5a732645ae7dcdda2f459.__neoIdle();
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

  public initialize(options?: { readonly signal?: NeoContainer_cdf5a732645ae7dcdda2f459Signal }): Promise<void> {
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

  private _startInitialize(__neoUser: NeoContainer_cdf5a732645ae7dcdda2f459Signal | undefined): Promise<void> {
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
      if (!this.overrides.has("Client_ad611069")) { try { const __neoValue = await this.$O(); this.instances.set("Client_ad611069", __neoValue); if (this._initRunning) this._initJournal.push("Client_ad611069"); } catch (__neoThrown) { this._neoFailedAt ??= "Client_ad611069"; throw __neoThrown; } }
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

  public createScope(): NeoContainer_cdf5a732645ae7dcdda2f459 {
    if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)));
  }
  if (this._state === 'initializing' || this._state === 'cancelling') {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
    return new NeoContainer_cdf5a732645ae7dcdda2f459(this.name);
  }

  public override<T>(token: __NeoToken_cdf5a732645ae7dcdda2f459<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_cdf5a732645ae7dcdda2f459<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_cdf5a732645ae7dcdda2f459<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_cdf5a732645ae7dcdda2f459.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_cdf5a732645ae7dcdda2f459<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._guardPublic();
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Client_ad611069") return this.$a();
    throw new NeoServiceNotFoundError_cdf5a732645ae7dcdda2f459(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = "Client_ad611069", __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_cdf5a732645ae7dcdda2f459<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_cdf5a732645ae7dcdda2f459<unknown>[]>(tokens: T): __NeoValues_cdf5a732645ae7dcdda2f459<T>;
  public resolveMany(tokens: readonly __NeoToken_cdf5a732645ae7dcdda2f459<unknown>[]): unknown[] {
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
type NeoContainer_cdf5a732645ae7dcdda2f459AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_cdf5a732645ae7dcdda2f459 extends NeoContainer_cdf5a732645ae7dcdda2f459AsyncDisposal {}
type NeoContainer_cdf5a732645ae7dcdda2f459Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_cdf5a732645ae7dcdda2f459Controller = { readonly signal: NeoContainer_cdf5a732645ae7dcdda2f459Signal; abort(reason?: unknown): void };
type NeoContainer_cdf5a732645ae7dcdda2f459FactoryContext = { readonly signal: NeoContainer_cdf5a732645ae7dcdda2f459Signal; resolve<T>(token: __NeoToken_cdf5a732645ae7dcdda2f459<T>): T; resolveAll<T>(token: __NeoToken_cdf5a732645ae7dcdda2f459<T>): T[]; resolveMany<const T extends readonly __NeoToken_cdf5a732645ae7dcdda2f459<unknown>[]>(tokens: T): __NeoValues_cdf5a732645ae7dcdda2f459<T>; };

export const asyncApp = /* @__PURE__ */ new (NeoContainer_cdf5a732645ae7dcdda2f459.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_cdf5a732645ae7dcdda2f459))("AsyncTested");

// After a reconfiguration of an async container, initialize again before you resolve.
export async function asyncService() {
  await asyncApp.initialize();
  const real = asyncApp.resolve(client).id;
  await asyncApp.override(client, () => ({ id: 'fake' }));
  await asyncApp.initialize();
  const fake = asyncApp.resolve(client).id;
  await asyncApp.clearOverrides();
  await asyncApp.initialize();
  return { real, fake, restored: asyncApp.resolve(client).id };
}
// #endregion async

export async function run() {
  const first = await smallest();
  const many = await reset();
  const closed = await disposable();
  const service = await asyncService();
  await container.destroy();
  await disposables.destroy();
  await asyncApp.destroy();
  return { smallest: first, many, closed, service };
}
