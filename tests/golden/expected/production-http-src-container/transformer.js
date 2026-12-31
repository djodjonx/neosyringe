import { AppAuditor, AppCounter, AppLogger, OrderService, RequestLogger, RequestService, TenantHook, TraceHook, } from './domain';
import { createPorts, MockPool } from './ports';
import { MemoryAudit } from './shared/kit';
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
export const pilotPorts = createPorts();
const tenantRequest = "TenantRequest_abaafea3";
const logger = "Logger_066208f4";
const probe = "Probe_ed58426c";
const pool = "Pool_51384877";
const transaction = "Transaction_1d978695";
const hook = "RequestHook_ab114bd0";
const __neoCapture_Container_5772bfd8_0 = pilotPorts.probe;
class NeoServiceNotFoundError_da10a1e7c649912d19847a19 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_da10a1e7c649912d19847a19 {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_da10a1e7c649912d19847a19.__neoNoOverrides;
    resolveListeners = NeoContainer_da10a1e7c649912d19847a19.__neoNoListeners;
    _state = 'created';
    _initWork;
    _failure;
    _neoFailedAt;
    _initRunning = false;
    _initJournal = [];
    _closed = false;
    _borrowed = new WeakSet(((__neoSeeds) => __neoSeeds.filter((__neoHeld) => (typeof __neoHeld === 'object' && __neoHeld !== null) || typeof __neoHeld === 'function'))([__neoCapture_Container_5772bfd8_0]));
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
        return __neoCapture_Container_5772bfd8_0;
    }
    $P() {
        const userFactory = async () => {
            await Promise.resolve();
            return new MockPool(pilotPorts);
        };
        this._syncInit = (this._syncInit ?? 0) + 1;
        try {
            const __neoResult = userFactory();
            if (__neoResult && typeof __neoResult.then === 'function') {
                return Promise.resolve(__neoResult);
            }
            return __neoResult;
        }
        finally {
            this._syncInit = (this._syncInit ?? 0) - 1;
        }
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has("Probe_ed58426c"))
            __neoValue = this.instances.get("Probe_ed58426c");
        else {
            __neoValue = this.$O();
            this.instances.set("Probe_ed58426c", __neoValue);
            this._neoBorrow(__neoValue);
            if (this._initRunning)
                this._initJournal.push("Probe_ed58426c");
        }
        this.notifyResolve("Probe_ed58426c", __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue = this.instances.get("Audit_3c589a3c");
        if (__neoValue === undefined) {
            __neoValue = new MemoryAudit();
            this.instances.set("Audit_3c589a3c", __neoValue);
            if (this._initRunning)
                this._initJournal.push("Audit_3c589a3c");
        }
        this.notifyResolve("Audit_3c589a3c", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue = this.instances.get("Logger_066208f4");
        if (__neoValue === undefined) {
            __neoValue = new AppLogger(this.$a());
            this.instances.set("Logger_066208f4", __neoValue);
            if (this._initRunning)
                this._initJournal.push("Logger_066208f4");
        }
        this.notifyResolve("Logger_066208f4", __neoValue);
        return __neoValue;
    }
    $d() {
        let __neoValue = this.instances.get(AppCounter);
        if (__neoValue === undefined) {
            __neoValue = new AppCounter(this.$a());
            this.instances.set(AppCounter, __neoValue);
            if (this._initRunning)
                this._initJournal.push(AppCounter);
        }
        this.notifyResolve(AppCounter, __neoValue);
        return __neoValue;
    }
    $e() {
        let __neoValue = this.instances.get(AppAuditor);
        if (__neoValue === undefined) {
            __neoValue = new AppAuditor(this.$b(), this.$c());
            this.instances.set(AppAuditor, __neoValue);
            if (this._initRunning)
                this._initJournal.push(AppAuditor);
        }
        this.notifyResolve(AppAuditor, __neoValue);
        return __neoValue;
    }
    $f() {
        if (!this.instances.has("Pool_51384877"))
            throw new Error('async singleton is not prepared: ' + __neoSharedFormatToken("Pool_51384877"));
        const __neoValue = this.instances.get("Pool_51384877");
        this.notifyResolve("Pool_51384877", __neoValue);
        return __neoValue;
    }
    constructor(name = 'NeoContainer') {
        this.name = name;
    }
    _touchClosed(mark) {
        if (mark)
            this._closed = true;
        return this._closed;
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
        return NeoContainer_da10a1e7c649912d19847a19.__neoIdleSignal ??= __neoSharedController().signal;
    }
    _neoSignal() {
        if (!this._initRunning)
            return NeoContainer_da10a1e7c649912d19847a19.__neoIdle();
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
        let __neoKeys = NeoContainer_da10a1e7c649912d19847a19.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["AppCounter_daaa873c", AppCounter, "AppAuditor_59308011", AppAuditor];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_da10a1e7c649912d19847a19.__neoKeys = __neoKeys;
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
            if (this._neoCheck())
                return;
            if (!this.overrides.has("Pool_51384877")) {
                try {
                    const __neoValue = await this.$P();
                    this.instances.set("Pool_51384877", __neoValue);
                    if (this._initRunning)
                        this._initJournal.push("Pool_51384877");
                }
                catch (__neoThrown) {
                    this._neoFailedAt ??= "Pool_51384877";
                    throw __neoThrown;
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
        return new NeoContainer_da10a1e7c649912d19847a19(this.name);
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
        if (this.resolveListeners === NeoContainer_da10a1e7c649912d19847a19.__neoNoListeners)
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
        if (token === "Probe_ed58426c")
            return this.$a();
        if (token === "Audit_3c589a3c")
            return this.$c();
        if (token === "Logger_066208f4")
            return this.$b();
        if (token === AppCounter)
            return this.$d();
        if (token === AppAuditor)
            return this.$e();
        if (token === "Pool_51384877")
            return this.$f();
        const __neoPrimary = NeoContainer_da10a1e7c649912d19847a19.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_da10a1e7c649912d19847a19(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "Pool_51384877", __neoSeen);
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
    resolveMany(tokens) {
        this._guardPublic('resolveMany()');
        const __neoTokens = [...tokens];
        const __neoValues = [];
        for (const __neoToken of __neoTokens)
            __neoValues.push(this.resolve(__neoToken));
        return __neoValues;
    }
    _resolveAllInternal(token) {
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        return [];
    }
    // Debug data stripped at build time (see the plugin's `debug` option)
    get _graph() { return []; }
    get _dependencyGraph() { return []; }
}
export const app = /* @__PURE__ */ new (NeoContainer_da10a1e7c649912d19847a19.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_da10a1e7c649912d19847a19))("PilotApp");
// #endregion app
// #region requests
// The request model: a scope per request, bound to the request it serves. It owns what its scopes build (the transaction,
// the request service) and borrows the request and everything the application owns. `AppAuditor` is not registered here:
// it stays the application's, with the application's logger, even though this container has a logger of its own.
import * as __neo_Import_0 from './domain';
class NeoServiceNotFoundError_2a19e8b1b4ca69a48500c1cd extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_2a19e8b1b4ca69a48500c1cd {
    legacy;
    name;
    _inputs;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoNoOverrides;
    resolveListeners = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoNoListeners;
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
        return this._readInput(0);
    }
    $P() {
        const userFactory = (context) => (context.resolve(pool).acquire(context.resolve(tenantRequest), context.signal));
        const __neoLease = __neoSharedLease(NeoContainer_2a19e8b1b4ca69a48500c1cd.$P$g(), "Transaction", this, NeoContainer_2a19e8b1b4ca69a48500c1cd.$P$r, this._neoSignal);
        const __neoContext = __neoLease.context;
        const __neoExpire = __neoLease.expire;
        try {
            this._resolveInternal("Pool_51384877");
            this.$a();
            this._syncInit = (this._syncInit ?? 0) + 1;
            try {
                const __neoResult = userFactory(__neoContext);
                if (__neoResult && typeof __neoResult.then === 'function') {
                    return Promise.resolve(__neoResult).then((value) => { __neoExpire(); return value; }, (err) => { __neoExpire(); throw err; });
                }
                __neoExpire();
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
    static $P$p;
    static $P$g() {
        const __neoStored = NeoContainer_2a19e8b1b4ca69a48500c1cd.$P$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [["Pool_51384877", "simple"], ["TenantRequest_abaafea3", "simple"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_2a19e8b1b4ca69a48500c1cd.$P$p = __neoPolicy;
        return __neoPolicy;
    }
    static $P$r(host, token, all) {
        if (all)
            return [];
        if (token === "TenantRequest_abaafea3")
            return host.$a();
        return host._resolveInternal(token);
    }
    $Q() {
        return new TenantHook(this.$a());
    }
    $R() {
        return new TraceHook(this.$a());
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has("TenantRequest_abaafea3"))
            __neoValue = this.instances.get("TenantRequest_abaafea3");
        else {
            __neoValue = this.$O();
            this.instances.set("TenantRequest_abaafea3", __neoValue);
            this._neoBorrow(__neoValue);
            if (this._initRunning)
                this._initJournal.push("TenantRequest_abaafea3");
        }
        this.notifyResolve("TenantRequest_abaafea3", __neoValue);
        return __neoValue;
    }
    $d() {
        let __neoValue = this.instances.get("Logger_066208f4");
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg1 = this._neoCtorArg("Probe_ed58426c"); const __neoBuilt = new RequestLogger(this.$a(), __neoArg1); if (__neoBuilt === __neoArg1)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set("Logger_066208f4", __neoValue);
            if (this._initRunning)
                this._initJournal.push("Logger_066208f4");
        }
        this.notifyResolve("Logger_066208f4", __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue = this.instances.get(RequestService);
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg1 = this._neoCtorArg("Probe_ed58426c"); const __neoBuilt = new RequestService(this.$a(), __neoArg1); if (__neoBuilt === __neoArg1)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set(RequestService, __neoValue);
            if (this._initRunning)
                this._initJournal.push(RequestService);
        }
        this.notifyResolve(RequestService, __neoValue);
        return __neoValue;
    }
    $b() {
        if (!this.instances.has("Transaction_1d978695"))
            throw new Error('async singleton is not prepared: ' + __neoSharedFormatToken("Transaction_1d978695"));
        const __neoValue = this.instances.get("Transaction_1d978695");
        this.notifyResolve("Transaction_1d978695", __neoValue);
        return __neoValue;
    }
    $e() {
        let __neoValue = this.instances.get(OrderService);
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg2 = this._neoCtorArg(__neo_Import_0.AppCounter); const __neoArg3 = this._neoCtorArg(__neo_Import_0.AppAuditor); const __neoBuilt = new OrderService(this.$b(), this.$c(), __neoArg2, __neoArg3, this.$d()); if (__neoBuilt === __neoArg2 || __neoBuilt === __neoArg3)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set(OrderService, __neoValue);
            if (this._initRunning)
                this._initJournal.push(OrderService);
        }
        this.notifyResolve(OrderService, __neoValue);
        return __neoValue;
    }
    $u() {
        const k = "sources/production-http-src-container/container.ts:2494#0";
        if (this.instances.has(k))
            return this.instances.get(k);
        const inst = this.$Q();
        this.instances.set(k, inst);
        if (this._initRunning)
            this._initJournal.push(k);
        return inst;
    }
    $v() {
        const k = "sources/production-http-src-container/container.ts:2550#1";
        if (this.instances.has(k))
            return this.instances.get(k);
        const inst = this.$R();
        this.instances.set(k, inst);
        if (this._initRunning)
            this._initJournal.push(k);
        return inst;
    }
    constructor(legacy, name = 'NeoContainer', _inputs) {
        this.legacy = legacy;
        this.name = name;
        this._inputs = _inputs;
        this._scope = _inputs !== undefined;
    }
    _scope;
    static _inputPlan = NeoContainer_2a19e8b1b4ca69a48500c1cd._createInputPlan([{ token: "TenantRequest_abaafea3", slot: 0 }]);
    static _createInputPlan(schema) {
        const slots = new Map(schema.map((rule) => [rule.token, rule.slot]));
        return {
            names: schema.map((rule) => __neoSharedFormatToken(rule.token)).join(', '),
            bind(options, fail) {
                let list = [];
                if (options !== undefined) {
                    if (typeof options !== 'object' || options === null)
                        throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
                    list = Reflect.get(options, 'values') ?? [];
                }
                if (!Array.isArray(list))
                    throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
                const entries = [];
                for (const entry of [...list]) {
                    if (typeof entry !== 'object' || entry === null)
                        throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
                    entries.push([Reflect.get(entry, 'token'), Reflect.get(entry, 'useValue')]);
                }
                const values = new Map();
                for (const [token, value] of entries) {
                    const slot = typeof token === 'string' ? slots.get(token) : undefined;
                    if (slot === undefined)
                        throw fail('NEO_SCOPE_INPUT_UNKNOWN', "scope input '" + __neoSharedFormatToken(token) + "' is not declared");
                    if (values.has(slot))
                        throw fail('NEO_SCOPE_INPUT_DUPLICATE', "scope input '" + __neoSharedFormatToken(token) + "' is given twice");
                    values.set(slot, value);
                }
                const missing = schema.filter((rule) => !values.has(rule.slot)).map((rule) => __neoSharedFormatToken(rule.token));
                if (missing.length > 0)
                    throw fail('NEO_SCOPE_INPUT_MISSING', 'scope inputs missing: ' + missing.join(', '));
                return values;
            },
        };
    }
    _unbound(operation) {
        return this._neoFail('NEO_SCOPE_INPUTS_UNBOUND', operation + ' needs scope inputs: ' + NeoContainer_2a19e8b1b4ca69a48500c1cd._inputPlan.names + '; call createScope({ values })');
    }
    _assertBound(operation) {
        if (!this._scope)
            throw this._unbound(operation);
    }
    _readInput(slot) {
        return this._inputs?.get(slot);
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
        return NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoIdleSignal ??= __neoSharedController().signal;
    }
    _neoSignal() {
        if (!this._initRunning)
            return NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoIdle();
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
        let __neoKeys = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["RequestService_9d6c6a36", RequestService, "OrderService_c7ba961e", OrderService, "AppCounter_daaa873c", __neo_Import_0.AppCounter, "AppAuditor_59308011", __neo_Import_0.AppAuditor];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoKeys = __neoKeys;
        }
        return __neoKeys.get(token);
    }
    initialize(options) {
        if (!this._scope)
            return Promise.reject(this._unbound('initialize()'));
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
            if (!this.overrides.has("Transaction_1d978695")) {
                try {
                    const __neoValue = await this.$P();
                    this.instances.set("Transaction_1d978695", __neoValue);
                    if (this._initRunning)
                        this._initJournal.push("Transaction_1d978695");
                }
                catch (__neoThrown) {
                    this._neoFailedAt ??= "Transaction_1d978695";
                    throw __neoThrown;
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
    createScope(options) {
        if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        }
        if (this._state === 'failed') {
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + __neoSharedFormatToken(this._neoFailedAt)));
        }
        if (this._state === 'initializing' || this._state === 'cancelling') {
            throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
        }
        this._assertParents();
        const __neoValues = NeoContainer_2a19e8b1b4ca69a48500c1cd._inputPlan.bind(options, (code, detail) => this._neoFail(code, detail));
        return new NeoContainer_2a19e8b1b4ca69a48500c1cd(this.legacy, this.name, __neoValues);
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
        if (this.resolveListeners === NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoNoListeners)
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
        this._assertBound('resolve()');
        this._guardPublic();
        return this._resolveInternal(token);
    }
    _resolveInternal(token) {
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        if (token === "RequestHook_ab114bd0") {
            throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll');
        }
        if (token === "TenantRequest_abaafea3")
            return this.$a();
        if (token === "Logger_066208f4")
            return this.$d();
        if (token === RequestService)
            return this.$c();
        if (token === "Transaction_1d978695")
            return this.$b();
        if (token === OrderService)
            return this.$e();
        const __neoPrimary = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoKey(token);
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
        throw new NeoServiceNotFoundError_2a19e8b1b4ca69a48500c1cd(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    destroy() {
        const __neoWork = this._destroyScope();
        const __neoRelease = () => {
            if (!this._touchClosed(false))
                return;
            for (const __neoValue of this._inputs?.values() ?? [])
                this._borrowed?.delete(__neoValue);
            this._inputs = undefined;
        };
        void __neoWork.then(__neoRelease, __neoRelease);
        return __neoWork;
    }
    _destroyScope() {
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
            const __neoG = this._neoTake(__neoK = "Transaction_1d978695", __neoSeen);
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
        this._assertBound('resolveAll()');
        this._guardPublic('resolveAll()');
        return this._resolveAllInternal(token);
    }
    _neoCtorArg(token) {
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        if (token === "RequestHook_ab114bd0") {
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
        throw new NeoServiceNotFoundError_2a19e8b1b4ca69a48500c1cd(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    resolveMany(tokens) {
        this._assertBound('resolveMany()');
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
        if (token === "RequestHook_ab114bd0") {
            const __neoAll = [this.$u(), this.$v()];
            for (const __neoNoted of __neoAll)
                this.notifyResolve(token, __neoNoted);
            return __neoAll.slice();
        }
        const __neoPrimary = NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoKey(token);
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
export const requests = /* @__PURE__ */ new (NeoContainer_2a19e8b1b4ca69a48500c1cd.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_2a19e8b1b4ca69a48500c1cd))([app], "PilotRequest");
// #region bind
/** Binds a scope to `request`. The scope is created, not initialized: the caller initializes and destroys it. */
export function bindRequest(request) {
    const scope = requests.createScope({ values: [{ token: tenantRequest, useValue: request }] });
    return {
        request,
        initialize: (options) => scope.initialize(options),
        destroy: () => scope.destroy(),
        services: () => ({
            request,
            orders: scope.resolve(OrderService),
            requestService: scope.resolve(RequestService),
            hooks: scope.resolveAll(hook),
            auditor: scope.resolve(AppAuditor),
        }),
    };
}
// #endregion bind
/**
 * The scope the observation hangs on. A sink taken through a scope sees the whole tree, and the scope lets the sink go
 * when it is destroyed, so it lives as long as the pilot. It counts itself among the active scopes.
 */
export function bindObserver(request) {
    const scope = requests.createScope({ values: [{ token: tenantRequest, useValue: request }] });
    return {
        initialize: (options) => scope.initialize(options),
        destroy: () => scope.destroy(),
        observe: scope.observe?.bind(scope),
        stateSnapshot: scope.stateSnapshot?.bind(scope),
    };
}
