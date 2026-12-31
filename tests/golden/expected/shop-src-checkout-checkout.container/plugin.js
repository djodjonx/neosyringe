import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { store } from '../store/store.container';
import { orderListenerToken } from '../tokens';
import { Cart } from './cart';
import { Checkout } from './checkout';
import { LoyaltyPoints, OrderEvents, ReceiptSender } from './listeners';
import { PaymentGateway } from './payment';
import { ShippingCalculator } from './shipping';
import { TaxCalculator } from './tax';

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

/** One order, from the cart to the receipt. */

import * as __neo_Import_0 from '../store/products';
import * as __neo_Import_1 from '../store/prices';
import * as __neo_Import_2 from '../store/stock';
import * as __neo_Import_3 from '../store/orders';
import * as __neo_Import_4 from '../store/search';
import * as __neo_Import_5 from '../shared/clock';
import * as __neo_Import_6 from '../shared/database';
import * as __neo_Import_7 from '../shared/mailer';


type __NeoToken_7215246acc9cc75ae96c6536<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_7215246acc9cc75ae96c6536<T extends readonly __NeoToken_7215246acc9cc75ae96c6536<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_7215246acc9cc75ae96c6536<infer V> ? V : never;
};
type __NeoOverrideEntry_7215246acc9cc75ae96c6536 = readonly [__NeoToken_7215246acc9cc75ae96c6536<unknown>, () => unknown];
type __NeoOverrideInvalid_7215246acc9cc75ae96c6536<E> = E extends __NeoOverrideEntry_7215246acc9cc75ae96c6536
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_7215246acc9cc75ae96c6536<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_7215246acc9cc75ae96c6536<E extends readonly __NeoOverrideEntry_7215246acc9cc75ae96c6536[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_7215246acc9cc75ae96c6536<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

type NeoLegacyParent_7215246acc9cc75ae96c6536 = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};

class NeoServiceNotFoundError_7215246acc9cc75ae96c6536 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_7215246acc9cc75ae96c6536 {
  static __neoInstalled?: typeof NeoContainer_7215246acc9cc75ae96c6536;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_7215246acc9cc75ae96c6536.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_7215246acc9cc75ae96c6536.__neoNoListeners;
  private _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: NeoContainer_7215246acc9cc75ae96c6536Controller | undefined; signal?: NeoContainer_7215246acc9cc75ae96c6536Signal | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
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
    const userFactory: (context: NeoContainer_7215246acc9cc75ae96c6536FactoryContext) => OrderEvents | PromiseLike<OrderEvents> = (context) => new OrderEvents(context.resolveAll(orderListenerToken));
    const __neoLease = __neoSharedLease(NeoContainer_7215246acc9cc75ae96c6536.$O$g(), "OrderEvents", this, NeoContainer_7215246acc9cc75ae96c6536.$O$r, this._neoSignal);
    const __neoContext = __neoLease.context;
    const __neoExpire = __neoLease.expire;
    
    try {
    this._resolveAllInternal("OrderListener_b788b1e4");
    this._syncInit = (this._syncInit ?? 0) + 1;
    try {
      const __neoResult = userFactory(__neoContext);
      __neoExpire();
      
      if (__neoResult instanceof Promise) {
        const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "OrderEvents" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }
      return __neoResult;
    } finally {
      this._syncInit = (this._syncInit ?? 0) - 1;
    }
  } catch (__neoThrown) { __neoExpire();  throw __neoThrown; }
  }
  private static $O$p: __NeoSharedPolicy | undefined;
  private static $O$g(): __NeoSharedPolicy {
    const __neoStored = NeoContainer_7215246acc9cc75ae96c6536.$O$p;
    if (__neoStored !== undefined) return __neoStored;
    const __neoRows: Array<readonly [unknown, 'simple' | 'all']> = [["OrderListener_b788b1e4", "all"]];
    const __neoPolicy = __neoSharedPolicyOf(__neoRows);
    if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined)) NeoContainer_7215246acc9cc75ae96c6536.$O$p = __neoPolicy;
    return __neoPolicy;
  }
  private static $O$r(host: NeoContainer_7215246acc9cc75ae96c6536, token: unknown, all: boolean): unknown {
    if (all) return host._resolveAllInternal(token);
    return host._resolveInternal(token);
  }
  
  private $P(): InstanceType<typeof ReceiptSender> {
    const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof ReceiptSender>[0]>(__neo_Import_7.Mailer);
    const __neoBuilt = new ReceiptSender(__neoArg0);
    if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt);
    return __neoBuilt;
  }
  
  private $Q(): InstanceType<typeof LoyaltyPoints> {
    const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof LoyaltyPoints>[0]>("Logger_60625d22");
    const __neoBuilt = new LoyaltyPoints(__neoArg0);
    if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt);
    return __neoBuilt;
  }

  // -- Accessors --
  
  private $a(): InstanceType<typeof Cart> {
    let __neoValue: InstanceType<typeof Cart> = this.instances.get(Cart) as InstanceType<typeof Cart>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof Cart>[0]>(__neo_Import_1.PriceList); const __neoBuilt = new Cart(__neoArg0); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(Cart, __neoValue); if (this._initRunning) this._initJournal.push(Cart);
    }
    this.notifyResolve(Cart, __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof TaxCalculator> {
    let __neoValue: InstanceType<typeof TaxCalculator> = this.instances.get(TaxCalculator) as InstanceType<typeof TaxCalculator>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof TaxCalculator>[0]>("Config_a19b3706"); const __neoBuilt = new TaxCalculator(__neoArg0); if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(TaxCalculator, __neoValue); if (this._initRunning) this._initJournal.push(TaxCalculator);
    }
    this.notifyResolve(TaxCalculator, __neoValue);
    return __neoValue;
  }
  
  private $c(): InstanceType<typeof ShippingCalculator> {
    let __neoValue: InstanceType<typeof ShippingCalculator> = this.instances.get(ShippingCalculator) as InstanceType<typeof ShippingCalculator>;
    if (__neoValue === undefined) {
      __neoValue = new ShippingCalculator();
      this.instances.set(ShippingCalculator, __neoValue); if (this._initRunning) this._initJournal.push(ShippingCalculator);
    }
    this.notifyResolve(ShippingCalculator, __neoValue);
    return __neoValue;
  }
  
  private $d(): InstanceType<typeof PaymentGateway> {
    let __neoValue: InstanceType<typeof PaymentGateway> = this.instances.get(PaymentGateway) as InstanceType<typeof PaymentGateway>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg0 = this._neoCtorArg<ConstructorParameters<typeof PaymentGateway>[0]>(__neo_Import_1.PriceList); const __neoArg1 = this._neoCtorArg<ConstructorParameters<typeof PaymentGateway>[1]>("Logger_60625d22"); const __neoBuilt = new PaymentGateway(__neoArg0, __neoArg1); if ((__neoBuilt as unknown) === __neoArg0 || (__neoBuilt as unknown) === __neoArg1) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(PaymentGateway, __neoValue); if (this._initRunning) this._initJournal.push(PaymentGateway);
    }
    this.notifyResolve(PaymentGateway, __neoValue);
    return __neoValue;
  }
  
  private $e(): OrderEvents {
    let __neoValue: OrderEvents;
    if (this.instances.has(OrderEvents)) __neoValue = this.instances.get(OrderEvents) as OrderEvents;
    else {
      __neoValue = this.$O() as OrderEvents;
      this.instances.set(OrderEvents, __neoValue); if (this._initRunning) this._initJournal.push(OrderEvents);
    }
    this.notifyResolve(OrderEvents, __neoValue);
    return __neoValue;
  }
  
  private $f(): InstanceType<typeof Checkout> {
    let __neoValue: InstanceType<typeof Checkout> = this.instances.get(Checkout) as InstanceType<typeof Checkout>;
    if (__neoValue === undefined) {
      __neoValue = (() => { const __neoArg4 = this._neoCtorArg<ConstructorParameters<typeof Checkout>[4]>(__neo_Import_2.StockService); const __neoArg5 = this._neoCtorArg<ConstructorParameters<typeof Checkout>[5]>(__neo_Import_3.OrderRepository); const __neoBuilt = new Checkout(this.$a(), this.$b(), this.$c(), this.$d(), __neoArg4, __neoArg5, this.$e()); if ((__neoBuilt as unknown) === __neoArg4 || (__neoBuilt as unknown) === __neoArg5) this._neoBorrow(__neoBuilt); return __neoBuilt; })();
      this.instances.set(Checkout, __neoValue); if (this._initRunning) this._initJournal.push(Checkout);
    }
    this.notifyResolve(Checkout, __neoValue);
    return __neoValue;
  }
  
  private $u(): InstanceType<typeof ReceiptSender> {
    const k = "sources/shop-src-checkout-checkout.container/checkout/checkout.container.ts:708#0";
    if (this.instances.has(k)) return this.instances.get(k) as InstanceType<typeof ReceiptSender>;
    const inst = this.$P();
    this.instances.set(k, inst); if (this._initRunning) this._initJournal.push(k);
    return inst;
  }
  
  private $v(): InstanceType<typeof LoyaltyPoints> {
    const k = "sources/shop-src-checkout-checkout.container/checkout/checkout.container.ts:781#1";
    if (this.instances.has(k)) return this.instances.get(k) as InstanceType<typeof LoyaltyPoints>;
    const inst = this.$Q();
    this.instances.set(k, inst); if (this._initRunning) this._initJournal.push(k);
    return inst;
  }

  constructor(
    private legacy?: NeoLegacyParent_7215246acc9cc75ae96c6536[],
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

  private static __neoIdleSignal?: NeoContainer_7215246acc9cc75ae96c6536Signal;

  private static __neoIdle(): NeoContainer_7215246acc9cc75ae96c6536Signal {
    return NeoContainer_7215246acc9cc75ae96c6536.__neoIdleSignal ??= __neoSharedController().signal;
  }

  private _neoSignal(): NeoContainer_7215246acc9cc75ae96c6536Signal {
    if (!this._initRunning) return NeoContainer_7215246acc9cc75ae96c6536.__neoIdle();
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
    let __neoKeys = NeoContainer_7215246acc9cc75ae96c6536.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Cart_65f89310", Cart, "TaxCalculator_41e1d95c", TaxCalculator, "ShippingCalculator_38657ccd", ShippingCalculator, "PaymentGateway_027e23a8", PaymentGateway, "OrderEvents_5cc18a17", OrderEvents, "Checkout_10a3484b", Checkout, "ProductRepository_e1006c44", __neo_Import_0.ProductRepository, "PriceList_d1ca1c61", __neo_Import_1.PriceList, "StockService_f00eeb1c", __neo_Import_2.StockService, "OrderRepository_23e61af9", __neo_Import_3.OrderRepository, "CatalogSearch_926add8a", __neo_Import_4.CatalogSearch, "Clock_e89c6d13", __neo_Import_5.Clock, "Database_02c69833", __neo_Import_6.Database, "Mailer_30fd5672", __neo_Import_7.Mailer];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_7215246acc9cc75ae96c6536.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: NeoContainer_7215246acc9cc75ae96c6536Signal }): Promise<void> {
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

  private _startInitialize(__neoUser: NeoContainer_7215246acc9cc75ae96c6536Signal | undefined): Promise<void> {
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
      if (this.legacy) { for (const c of this.legacy) { if (typeof c?.initialize === 'function') { await c.initialize(); } } }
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

  public createScope(): NeoContainer_7215246acc9cc75ae96c6536 {
    if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)));
  }
  if (this._state === 'initializing' || this._state === 'cancelling') {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
    return new NeoContainer_7215246acc9cc75ae96c6536(this.legacy, this.name);
  }

  public override<T>(token: __NeoToken_7215246acc9cc75ae96c6536<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_7215246acc9cc75ae96c6536<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_7215246acc9cc75ae96c6536<E>): Promise<void>;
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
    if (this.resolveListeners === NeoContainer_7215246acc9cc75ae96c6536.__neoNoListeners) this.resolveListeners = new Set();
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

  public resolve<T>(token: __NeoToken_7215246acc9cc75ae96c6536<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._guardPublic();
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    if (token === "OrderListener_b788b1e4") { throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll'); }
    
    if (token === Cart) return this.$a();
    if (token === TaxCalculator) return this.$b();
    if (token === ShippingCalculator) return this.$c();
    if (token === PaymentGateway) return this.$d();
    if (token === OrderEvents) return this.$e();
    if (token === Checkout) return this.$f();
    const __neoPrimary = NeoContainer_7215246acc9cc75ae96c6536.__neoKey(token);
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

    throw new NeoServiceNotFoundError_7215246acc9cc75ae96c6536(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    try { const __neoG = this._neoTake(__neoK = OrderEvents, __neoSeen); if (__neoG !== __neoSeen) { const __neoD = this._neoDisposer(__neoG); if (__neoD) { const __neoR = __neoD(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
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

  public resolveAll<T>(token: __NeoToken_7215246acc9cc75ae96c6536<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  private _neoCtorArg<T>(token: unknown): T;
  private _neoCtorArg(token: unknown): unknown {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    if (token === "OrderListener_b788b1e4") { throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll'); }
    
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

    throw new NeoServiceNotFoundError_7215246acc9cc75ae96c6536(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public resolveMany<const T extends readonly __NeoToken_7215246acc9cc75ae96c6536<unknown>[]>(tokens: T): __NeoValues_7215246acc9cc75ae96c6536<T>;
  public resolveMany(tokens: readonly __NeoToken_7215246acc9cc75ae96c6536<unknown>[]): unknown[] {
    this._guardPublic('resolveMany()');
    this._assertParents();
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    this._assertParents();
    if (token === "OrderListener_b788b1e4") { const __neoAll = [this.$u(), this.$v()]; for (const __neoNoted of __neoAll) this.notifyResolve(token, __neoNoted); return __neoAll.slice(); }
    const __neoPrimary = NeoContainer_7215246acc9cc75ae96c6536.__neoKey(token);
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
type NeoContainer_7215246acc9cc75ae96c6536AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_7215246acc9cc75ae96c6536 extends NeoContainer_7215246acc9cc75ae96c6536AsyncDisposal {}
type NeoContainer_7215246acc9cc75ae96c6536Signal = { readonly aborted: boolean; readonly reason?: unknown; addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void; removeEventListener(type: 'abort', listener: () => void): void };
type NeoContainer_7215246acc9cc75ae96c6536Controller = { readonly signal: NeoContainer_7215246acc9cc75ae96c6536Signal; abort(reason?: unknown): void };
type NeoContainer_7215246acc9cc75ae96c6536FactoryContext = { readonly signal: NeoContainer_7215246acc9cc75ae96c6536Signal; resolve<T>(token: __NeoToken_7215246acc9cc75ae96c6536<T>): T; resolveAll<T>(token: __NeoToken_7215246acc9cc75ae96c6536<T>): T[]; resolveMany<const T extends readonly __NeoToken_7215246acc9cc75ae96c6536<unknown>[]>(tokens: T): __NeoValues_7215246acc9cc75ae96c6536<T>; };

export const checkout = /* @__PURE__ */ new (NeoContainer_7215246acc9cc75ae96c6536.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_7215246acc9cc75ae96c6536))([store], "Checkout");
