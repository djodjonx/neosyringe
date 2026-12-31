import { store } from '../store/store.container';
import { orderListenerToken } from '../tokens';
import { Cart } from './cart';
import { Checkout } from './checkout';
import { LoyaltyPoints, OrderEvents, ReceiptSender } from './listeners';
import { PaymentGateway } from './payment';
import { ShippingCalculator } from './shipping';
import { TaxCalculator } from './tax';
function __neoSharedController() {
    const n = globalThis.AbortController;
    if (n !== undefined)
        return new n();
    const l = new Set();
    let a = false;
    let r;
    return {
        signal: {
            get aborted() { return a; },
            get reason() { return r; },
            addEventListener(_t, f) { l.add(f); },
            removeEventListener(_t, f) { l.delete(f); },
        },
        abort(x) {
            if (a)
                return;
            a = true;
            r = x;
            const c = [...l];
            l.clear();
            for (const f of c) {
                try {
                    f();
                }
                catch (e) {
                    void Promise.reject(e);
                }
            }
        },
    };
}
function __neoSharedFormatToken(token) {
    if (typeof token === 'function')
        return token.name || '(anonymous)';
    if (typeof token !== 'string')
        return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
}
function __neoSharedInstallAsyncDispose(ctor) {
    const key = Symbol.asyncDispose;
    if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
        Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value() { return this.destroy(); } });
    }
    return ctor;
}
function __neoSharedPolicyOf(entries) {
    const allowed = new Map();
    for (const [token, mode] of entries)
        allowed.set(token, allowed.get(token) === 'all' ? 'all' : mode);
    return Object.freeze({ mode: (token) => allowed.get(token) });
}
class __neoSharedContext {
    __neoRead;
    resolve;
    resolveAll;
    resolveMany;
    constructor(__neoRead, resolve, resolveAll, resolveMany) {
        this.__neoRead = __neoRead;
        this.resolve = resolve;
        this.resolveAll = resolveAll;
        this.resolveMany = resolveMany;
    }
    get signal() {
        return this.__neoRead();
    }
}
function __neoSharedLease(policy, label, host, read, hostSignal) {
    let expired = false;
    const fail = (code, detail) => {
        const error = new Error(code + ': factory ' + label + ' ' + detail);
        error.code = code;
        throw error;
    };
    const resolve = (token) => {
        if (expired)
            fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
        const mode = policy.mode(token);
        if (mode !== 'simple' && mode !== 'all')
            fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolve an undeclared dependency' + ': ' + __neoSharedFormatToken(token));
        return read(host, token, false);
    };
    const resolveAll = (token) => {
        if (expired)
            fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
        if (policy.mode(token) !== 'all')
            fail('NEO_UNDECLARED_FACTORY_DEP', 'cannot resolveAll an undeclared dependency' + ': ' + __neoSharedFormatToken(token));
        return read(host, token, true);
    };
    function resolveMany(tokens) {
        if (expired)
            fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
        const __neoTokens = [...tokens];
        const __neoValues = [];
        for (const __neoToken of __neoTokens)
            __neoValues.push(resolve(__neoToken));
        return __neoValues;
    }
    const readSignal = () => {
        if (expired)
            fail('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');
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
class NeoServiceNotFoundError_7215246acc9cc75ae96c6536 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_7215246acc9cc75ae96c6536 {
    legacy;
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_7215246acc9cc75ae96c6536.__neoNoOverrides;
    resolveListeners = NeoContainer_7215246acc9cc75ae96c6536.__neoNoListeners;
    _state = 'created';
    _initWork;
    _failure;
    _neoFailedAt;
    _initRunning = false;
    _initJournal = [];
    _closed = false;
    _borrowed = undefined;
    _neoBorrow(__neoHeld) {
        if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
            if (this._borrowed === undefined)
                this._borrowed = new WeakSet();
            this._borrowed.add(__neoHeld);
        }
    }
    _destroyWork;
    // -- Factories --
    $O() {
        const userFactory = (context) => new OrderEvents(context.resolveAll(orderListenerToken));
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
                    const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "OrderEvents" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
                    __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
                    throw __neoRefused;
                }
                return __neoResult;
            }
            finally {
                this._syncInit = (this._syncInit ?? 0) - 1;
            }
        }
        catch (__neoThrown) {
            __neoExpire();
            throw __neoThrown;
        }
    }
    static $O$p;
    static $O$g() {
        const __neoStored = NeoContainer_7215246acc9cc75ae96c6536.$O$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [["OrderListener_b788b1e4", "all"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_7215246acc9cc75ae96c6536.$O$p = __neoPolicy;
        return __neoPolicy;
    }
    static $O$r(host, token, all) {
        if (all)
            return host._resolveAllInternal(token);
        return host._resolveInternal(token);
    }
    $P() {
        const __neoArg0 = this._neoCtorArg(__neo_Import_7.Mailer);
        const __neoBuilt = new ReceiptSender(__neoArg0);
        if (__neoBuilt === __neoArg0)
            this._neoBorrow(__neoBuilt);
        return __neoBuilt;
    }
    $Q() {
        const __neoArg0 = this._neoCtorArg("Logger_60625d22");
        const __neoBuilt = new LoyaltyPoints(__neoArg0);
        if (__neoBuilt === __neoArg0)
            this._neoBorrow(__neoBuilt);
        return __neoBuilt;
    }
    // -- Accessors --
    $a() {
        let __neoValue = this.instances.get(Cart);
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg0 = this._neoCtorArg(__neo_Import_1.PriceList); const __neoBuilt = new Cart(__neoArg0); if (__neoBuilt === __neoArg0)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set(Cart, __neoValue);
            if (this._initRunning)
                this._initJournal.push(Cart);
        }
        this.notifyResolve(Cart, __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue = this.instances.get(TaxCalculator);
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg0 = this._neoCtorArg("Config_a19b3706"); const __neoBuilt = new TaxCalculator(__neoArg0); if (__neoBuilt === __neoArg0)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set(TaxCalculator, __neoValue);
            if (this._initRunning)
                this._initJournal.push(TaxCalculator);
        }
        this.notifyResolve(TaxCalculator, __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue = this.instances.get(ShippingCalculator);
        if (__neoValue === undefined) {
            __neoValue = new ShippingCalculator();
            this.instances.set(ShippingCalculator, __neoValue);
            if (this._initRunning)
                this._initJournal.push(ShippingCalculator);
        }
        this.notifyResolve(ShippingCalculator, __neoValue);
        return __neoValue;
    }
    $d() {
        let __neoValue = this.instances.get(PaymentGateway);
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg0 = this._neoCtorArg(__neo_Import_1.PriceList); const __neoArg1 = this._neoCtorArg("Logger_60625d22"); const __neoBuilt = new PaymentGateway(__neoArg0, __neoArg1); if (__neoBuilt === __neoArg0 || __neoBuilt === __neoArg1)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set(PaymentGateway, __neoValue);
            if (this._initRunning)
                this._initJournal.push(PaymentGateway);
        }
        this.notifyResolve(PaymentGateway, __neoValue);
        return __neoValue;
    }
    $e() {
        let __neoValue;
        if (this.instances.has(OrderEvents))
            __neoValue = this.instances.get(OrderEvents);
        else {
            __neoValue = this.$O();
            this.instances.set(OrderEvents, __neoValue);
            if (this._initRunning)
                this._initJournal.push(OrderEvents);
        }
        this.notifyResolve(OrderEvents, __neoValue);
        return __neoValue;
    }
    $f() {
        let __neoValue = this.instances.get(Checkout);
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg4 = this._neoCtorArg(__neo_Import_2.StockService); const __neoArg5 = this._neoCtorArg(__neo_Import_3.OrderRepository); const __neoBuilt = new Checkout(this.$a(), this.$b(), this.$c(), this.$d(), __neoArg4, __neoArg5, this.$e()); if (__neoBuilt === __neoArg4 || __neoBuilt === __neoArg5)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set(Checkout, __neoValue);
            if (this._initRunning)
                this._initJournal.push(Checkout);
        }
        this.notifyResolve(Checkout, __neoValue);
        return __neoValue;
    }
    $u() {
        const k = "sources/shop-src-checkout-checkout.container/checkout/checkout.container.ts:708#0";
        if (this.instances.has(k))
            return this.instances.get(k);
        const inst = this.$P();
        this.instances.set(k, inst);
        if (this._initRunning)
            this._initJournal.push(k);
        return inst;
    }
    $v() {
        const k = "sources/shop-src-checkout-checkout.container/checkout/checkout.container.ts:781#1";
        if (this.instances.has(k))
            return this.instances.get(k);
        const inst = this.$Q();
        this.instances.set(k, inst);
        if (this._initRunning)
            this._initJournal.push(k);
        return inst;
    }
    constructor(legacy, name = 'NeoContainer') {
        this.legacy = legacy;
        this.name = name;
    }
    _touchClosed(mark) {
        if (mark)
            this._closed = true;
        return this._closed;
    }
    _assertParents() {
        if (!this.legacy)
            return;
        for (const legacyContainer of this.legacy) {
            if (legacyContainer && legacyContainer._closed) {
                throw this._neoFail('NEO_SCOPE_PARENT_DESTROYED', 'parent is destroyed: ' + legacyContainer.name);
            }
        }
    }
    _neoDisposer(value) {
        if (value === null || (typeof value !== 'object' && typeof value !== 'function'))
            return undefined;
        const target = value;
        const legacy = Reflect.get(target, 'dispose');
        if (typeof legacy === 'function')
            return () => Reflect.apply(legacy, target, []);
        const symbols = Symbol;
        for (const key of [symbols.asyncDispose, symbols.dispose]) {
            if (key === undefined)
                continue;
            const method = Reflect.get(target, key);
            if (method === undefined || method === null)
                continue;
            if (typeof method !== 'function')
                throw new TypeError('disposal protocol must be callable');
            return () => Reflect.apply(method, target, []);
        }
        return undefined;
    }
    static __neoIdleSignal;
    static __neoIdle() {
        return NeoContainer_7215246acc9cc75ae96c6536.__neoIdleSignal ??= __neoSharedController().signal;
    }
    _neoSignal() {
        if (!this._initRunning)
            return NeoContainer_7215246acc9cc75ae96c6536.__neoIdle();
        const __neoSlot = this._ic ??= {};
        let __neoController = __neoSlot.controller;
        if (__neoController === undefined) {
            __neoController = __neoSharedController();
            __neoSlot.controller = __neoController;
            if (__neoSlot.aborted !== undefined)
                __neoController.abort(__neoSlot.aborted.reason);
        }
        return __neoController.signal;
    }
    _neoAbort(reason) {
        const __neoSlot = this._ic ??= {};
        __neoSlot.aborted ??= { reason };
        __neoSlot.controller?.abort(reason);
    }
    _neoCheck() {
        const __neoCancel = this._ic?.cancel;
        if (__neoCancel !== undefined)
            throw __neoCancel.reason;
        return this._state === 'destroying';
    }
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_7215246acc9cc75ae96c6536.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["Cart_65f89310", Cart, "TaxCalculator_41e1d95c", TaxCalculator, "ShippingCalculator_38657ccd", ShippingCalculator, "PaymentGateway_027e23a8", PaymentGateway, "OrderEvents_5cc18a17", OrderEvents, "Checkout_10a3484b", Checkout, "ProductRepository_e1006c44", __neo_Import_0.ProductRepository, "PriceList_d1ca1c61", __neo_Import_1.PriceList, "StockService_f00eeb1c", __neo_Import_2.StockService, "OrderRepository_23e61af9", __neo_Import_3.OrderRepository, "CatalogSearch_926add8a", __neo_Import_4.CatalogSearch, "Clock_e89c6d13", __neo_Import_5.Clock, "Database_02c69833", __neo_Import_6.Database, "Mailer_30fd5672", __neo_Import_7.Mailer];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_7215246acc9cc75ae96c6536.__neoKeys = __neoKeys;
        }
        return __neoKeys.get(token);
    }
    initialize(options) {
        if ((this._state === 'initializing' || this._state === 'cancelling') && this._syncInit > 0)
            return Promise.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));
        const __neoUser = options?.signal;
        if (this._state === 'initializing' || this._state === 'cancelling') {
            if (__neoUser !== undefined && __neoUser !== this._ic?.signal)
                return Promise.reject(this._neoFail('NEO_INIT_OPTIONS_CONFLICT', 'initialize() is running with another signal'));
            return this._initObserved ?? this._neoEarlyJoin();
        }
        if (this._state === 'ready')
            return Promise.resolve();
        if (this._state === 'failed')
            return Promise.reject(this._failure);
        if (this._state === 'destroying' || this._state === 'destroyed') {
            return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
        }
        if (__neoUser !== undefined && (__neoUser === null || typeof __neoUser.addEventListener !== 'function' || typeof __neoUser.removeEventListener !== 'function'))
            return Promise.reject(new TypeError('initialize() needs an AbortSignal in options.signal'));
        return this._startInitialize(__neoUser);
    }
    _startInitialize(__neoUser) {
        this._state = 'initializing';
        if (__neoUser !== undefined) {
            const __neoSlot = this._ic ??= {};
            __neoSlot.signal = __neoUser;
            __neoSlot.cancel = undefined;
            __neoSlot.aborted = undefined;
            __neoSlot.early = undefined;
        }
        else if (this._ic !== undefined) {
            this._ic.signal = undefined;
            this._ic.cancel = undefined;
            this._ic.aborted = undefined;
            this._ic.early = undefined;
        }
        if (__neoUser === undefined) {
            this._initObserved = undefined;
            const __neoRun = this._runInitialize();
            this._initWork = __neoRun;
            const __neoEarly = this._ic?.early;
            if (__neoEarly === undefined) {
                this._initObserved = __neoRun;
                return __neoRun;
            }
            if (this._ic !== undefined)
                this._ic.early = undefined;
            void __neoRun.then(__neoEarly.resolve, __neoEarly.reject);
            this._initObserved = __neoEarly.promise;
            return __neoEarly.promise;
        }
        let __neoResolve = () => { };
        let __neoReject = () => { };
        const __neoObserved = new Promise((resolve, reject) => {
            __neoResolve = resolve;
            __neoReject = reject;
        });
        this._initObserved = __neoObserved;
        const __neoRelay = () => {
            if (!this._initRunning && this._state !== 'initializing')
                return;
            const __neoReason = __neoUser?.reason;
            const __neoSlot = this._ic ??= {};
            __neoSlot.cancel = { reason: __neoReason };
            if (this._state === 'initializing')
                this._state = 'cancelling';
            __neoReject(__neoReason);
            this._neoAbort(__neoReason);
        };
        if (__neoUser.aborted)
            __neoRelay();
        else
            __neoUser.addEventListener('abort', __neoRelay, { once: true });
        const __neoWork = this._runInitialize();
        this._initWork = __neoWork;
        const __neoSettle = () => {
            __neoUser?.removeEventListener('abort', __neoRelay);
            const __neoSlot = this._ic;
            if (__neoSlot !== undefined && __neoSlot.signal === __neoUser)
                __neoSlot.signal = undefined;
        };
        void __neoWork.then(() => { __neoSettle(); __neoResolve(); }, (__neoError) => { __neoSettle(); __neoReject(__neoError); });
        return __neoObserved;
    }
    _neoEarlyJoin() {
        const __neoSlot = this._ic ??= {};
        let __neoEarly = __neoSlot.early;
        if (__neoEarly === undefined) {
            let __neoResolve = () => { };
            let __neoReject = () => { };
            const __neoPromise = new Promise((resolve, reject) => {
                __neoResolve = resolve;
                __neoReject = reject;
            });
            __neoEarly = { promise: __neoPromise, resolve: __neoResolve, reject: __neoReject };
            __neoSlot.early = __neoEarly;
        }
        return __neoEarly.promise;
    }
    async _runInitialize() {
        this._initRunning = true;
        this._neoFailedAt = undefined;
        try {
            this._neoCheck();
            if (this.legacy) {
                for (const c of this.legacy) {
                    if (typeof c?.initialize === 'function') {
                        await c.initialize();
                    }
                }
            }
            if (this._neoCheck())
                return;
            if (this._state === 'initializing')
                this._state = 'ready';
        }
        catch (__neoInitError) {
            this._failure = __neoInitError;
            if (this._state === 'destroying')
                throw __neoInitError;
            const __neoCleanup = [];
            const __neoSeen = new Set();
            for (const __neoKey of [...this._initJournal].reverse()) {
                const __neoInst = this.instances.get(__neoKey);
                this.instances.delete(__neoKey);
                if (__neoInst == null || this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst))
                    continue;
                __neoSeen.add(__neoInst);
                try {
                    const __neoRun = this._neoDisposer(__neoInst);
                    if (__neoRun) {
                        const __neoResult = __neoRun();
                        if (__neoResult && typeof __neoResult.then === 'function')
                            await __neoResult;
                    }
                }
                catch (__neoDisposeError) {
                    __neoCleanup.push(__neoDisposeError);
                }
            }
            if (__neoCleanup.length === 0) {
                if (this._state !== 'destroying')
                    this._state = 'failed';
                throw __neoInitError;
            }
            const __neoWrapped = new Error(__neoInitError instanceof Error ? __neoInitError.message : String(__neoInitError));
            __neoWrapped.cause = __neoInitError;
            __neoWrapped.cleanupErrors = __neoCleanup;
            this._failure = __neoWrapped;
            if (this._state !== 'destroying')
                this._state = 'failed';
            throw __neoWrapped;
        }
        finally {
            this._initRunning = false;
            if (this._ic !== undefined)
                this._ic.controller = undefined;
        }
    }
    _guardPublic(op = 'resolve()') {
        if (this._state !== 'ready')
            this._neoRefuse(op);
    }
    _neoRefuse(op) {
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
    _neoFail(code, detail, cause) {
        const error = new Error(code + ': [' + this.name + '] ' + detail);
        error.code = code;
        if (arguments.length >= 3)
            error.cause = cause;
        return error;
    }
    createScope() {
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
    override(_token, _factory) {
        return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
    }
    overrideMany(_entries) {
        return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
    }
    clearOverrides() {
        return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
    }
    on(event, listener) {
        if (this.resolveListeners === NeoContainer_7215246acc9cc75ae96c6536.__neoNoListeners)
            this.resolveListeners = new Set();
        this.resolveListeners.add(listener);
        return () => { this.resolveListeners.delete(listener); };
    }
    notifyResolve(token, instance) {
        if (this.resolveListeners.size === 0)
            return;
        for (const listener of this.resolveListeners) {
            try {
                listener(token, instance);
            }
            catch {
                // A listener's own bug must never break the resolution it's observing.
            }
        }
    }
    resolve(token) {
        this._guardPublic();
        return this._resolveInternal(token);
    }
    _resolveInternal(token) {
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        if (token === "OrderListener_b788b1e4") {
            throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll');
        }
        if (token === Cart)
            return this.$a();
        if (token === TaxCalculator)
            return this.$b();
        if (token === ShippingCalculator)
            return this.$c();
        if (token === PaymentGateway)
            return this.$d();
        if (token === OrderEvents)
            return this.$e();
        if (token === Checkout)
            return this.$f();
        const __neoPrimary = NeoContainer_7215246acc9cc75ae96c6536.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        if (this.legacy) {
            for (const legacyContainer of this.legacy) {
                try {
                    if (legacyContainer.resolve) {
                        const legacyResult = legacyContainer.resolve(token);
                        this._neoBorrow(legacyResult);
                        this.notifyResolve(token, legacyResult);
                        return legacyResult;
                    }
                }
                catch (e) {
                    if (!(e instanceof Error && e.name === 'NeoServiceNotFoundError'))
                        throw e;
                }
            }
        }
        throw new NeoServiceNotFoundError_7215246acc9cc75ae96c6536(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    destroy() {
        if (this._destroyWork)
            return this._destroyWork;
        if (this._touchClosed(false))
            return Promise.resolve();
        this._touchClosed(true);
        if (this._state === 'destroyed')
            return Promise.resolve();
        if (this._state === 'created') {
            this._state = 'destroyed';
            return Promise.resolve();
        }
        this._state = 'destroying';
        const __neoRun = (async () => {
            if (this._initWork) {
                try {
                    await this._initWork;
                }
                catch { /* initialization failure stays on _failure */ }
            }
            try {
                await this._close();
            }
            finally {
                if (this._state === 'destroying')
                    this._state = 'destroyed';
            }
        })();
        this._destroyWork = __neoRun;
        const __neoClear = () => { if (this._destroyWork === __neoRun)
            this._destroyWork = undefined; };
        void __neoRun.then(__neoClear, __neoClear);
        // The terminal state and the work are installed: a listener that calls destroy() or resolve() sees both.
        if (this._initRunning)
            this._neoAbort(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
        return __neoRun;
    }
    async _close() {
        const __neoSeen = new Set();
        const __neoErrors = [];
        const __neoLost = [];
        let __neoK;
        const __neoPending = [];
        try {
            const __neoG = this._neoTake(__neoK = OrderEvents, __neoSeen);
            if (__neoG !== __neoSeen) {
                const __neoD = this._neoDisposer(__neoG);
                if (__neoD) {
                    const __neoR = __neoD();
                    if (__neoR)
                        this._neoPend(__neoR, __neoPending, __neoK);
                }
            }
        }
        catch (__neoE) {
            this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK);
        }
        for (const __neoPendingItem of __neoPending) {
            const [__neoHeld, __neoKey] = __neoPendingItem;
            try {
                await __neoHeld;
            }
            catch (__neoDisposeError) {
                this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey);
            }
        }
        this.instances.clear();
        this.overrides.clear();
        this.resolveListeners.clear();
        if (__neoErrors.length > 0) {
            const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(__neoSharedFormatToken).join(', '));
            throw __neoDisposeFailure;
        }
    }
    _neoMiss(__neoErrors, __neoLost, __neoError, __neoKey) { __neoErrors.push(__neoError); __neoLost.push(__neoKey); }
    _neoTake(__neoKey, __neoSeen) {
        const __neoInst = this.instances.get(__neoKey);
        if (__neoInst === undefined && !this.instances.has(__neoKey))
            return __neoSeen;
        if (__neoInst != null) {
            const __neoN = __neoSeen.size;
            if (this._borrowed?.has(__neoInst) || __neoSeen.add(__neoInst).size === __neoN)
                return __neoSeen;
        }
        return __neoInst;
    }
    _neoPend(__neoResult, __neoPending, __neoKey) {
        if (__neoResult && typeof __neoResult.then === 'function') {
            const __neoHeld = Promise.resolve(__neoResult);
            void __neoHeld.then(undefined, () => { });
            __neoPending.push([__neoHeld, __neoKey]);
        }
    }
    resolveAll(token) {
        this._guardPublic('resolveAll()');
        return this._resolveAllInternal(token);
    }
    _neoCtorArg(token) {
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        if (token === "OrderListener_b788b1e4") {
            throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll');
        }
        if (this.legacy) {
            for (const legacyContainer of this.legacy) {
                try {
                    if (legacyContainer.resolve) {
                        const legacyResult = legacyContainer.resolve(token);
                        this.notifyResolve(token, legacyResult);
                        return legacyResult;
                    }
                }
                catch (e) {
                    if (!(e instanceof Error && e.name === 'NeoServiceNotFoundError'))
                        throw e;
                }
            }
        }
        throw new NeoServiceNotFoundError_7215246acc9cc75ae96c6536(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    resolveMany(tokens) {
        this._guardPublic('resolveMany()');
        this._assertParents();
        const __neoTokens = [...tokens];
        const __neoValues = [];
        for (const __neoToken of __neoTokens)
            __neoValues.push(this.resolve(__neoToken));
        return __neoValues;
    }
    _resolveAllInternal(token) {
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        if (token === "OrderListener_b788b1e4") {
            const __neoAll = [this.$u(), this.$v()];
            for (const __neoNoted of __neoAll)
                this.notifyResolve(token, __neoNoted);
            return __neoAll.slice();
        }
        const __neoPrimary = NeoContainer_7215246acc9cc75ae96c6536.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveAllInternal(__neoPrimary);
        if (this.legacy) {
            for (const __neoLegacy of this.legacy) {
                if (typeof __neoLegacy?.resolveAll === 'function') {
                    const __neoListed = __neoLegacy.resolveAll(token);
                    if (Array.isArray(__neoListed)) {
                        for (const __neoItem of __neoListed)
                            this._neoBorrow(__neoItem);
                        for (const __neoItem of __neoListed)
                            this.notifyResolve(token, __neoItem);
                        return __neoListed.slice();
                    }
                }
            }
        }
        return [];
    }
    // Debug data stripped at build time (see the plugin's `debug` option)
    get _graph() { return []; }
    get _dependencyGraph() { return []; }
}
export const checkout = /* @__PURE__ */ new (NeoContainer_7215246acc9cc75ae96c6536.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_7215246acc9cc75ae96c6536))([store], "Checkout");
