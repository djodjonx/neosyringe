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
const middleware = "Middleware_980194bf";
const pipeline = "Pipeline_f8237c01";
const worker = "Worker_f723810d";
const report = "Report_0b6e7d24";
const banner = "Banner_43b18d56";
let workerStarts = 0;
let bannerStamps = 0;
function stamp(title) {
    bannerStamps += 1;
    return { title };
}
const __neoCapture_Container_3973e3f5_5 = stamp('NEO_T20_SENTINEL_BANNER');
class NeoServiceNotFoundError_70c888c6fee78fcfe6af0b9a extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_70c888c6fee78fcfe6af0b9a {
    name;
    static __neoInstalled;
    instances = new Map();
    overrides = new Map();
    resolveListeners = new Set();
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
    _singleRoots = NeoContainer_70c888c6fee78fcfe6af0b9a.__neoReadRootSets()[0];
    _multiRoots = NeoContainer_70c888c6fee78fcfe6af0b9a.__neoReadRootSets()[1];
    // -- Factories --
    $P() {
        const userFactory = (context) => ({ names: context.resolveAll(middleware).map((item) => item.name) });
        const __neoLease = __neoSharedLease(NeoContainer_70c888c6fee78fcfe6af0b9a.$P$g(), "Pipeline", this, NeoContainer_70c888c6fee78fcfe6af0b9a.$P$r, this._neoSignal);
        const __neoContext = __neoLease.context;
        const __neoExpire = __neoLease.expire;
        try {
            this._resolveAllInternal("Middleware_980194bf");
            this._syncInit = (this._syncInit ?? 0) + 1;
            try {
                const __neoResult = userFactory(__neoContext);
                __neoExpire();
                if (__neoResult instanceof Promise) {
                    const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Pipeline" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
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
    static $P$p;
    static $P$g() {
        const __neoStored = NeoContainer_70c888c6fee78fcfe6af0b9a.$P$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [["Middleware_980194bf", "all"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_70c888c6fee78fcfe6af0b9a.$P$p = __neoPolicy;
        return __neoPolicy;
    }
    static $P$r(host, token, all) {
        if (all)
            return host._resolveAllInternal(token);
        return host._resolveInternal(token);
    }
    $O() {
        const userFactory = async () => {
            workerStarts += 1;
            return { started: workerStarts };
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
    $Q() {
        const userFactory = () => ({ name: 'auth' });
        this._syncInit = (this._syncInit ?? 0) + 1;
        try {
            const __neoResult = userFactory();
            if (__neoResult instanceof Promise) {
                const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Middleware" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
                __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
                throw __neoRefused;
            }
            return __neoResult;
        }
        finally {
            this._syncInit = (this._syncInit ?? 0) - 1;
        }
    }
    $R() {
        const userFactory = () => ({ name: 'log' });
        this._syncInit = (this._syncInit ?? 0) + 1;
        try {
            const __neoResult = userFactory();
            if (__neoResult instanceof Promise) {
                const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Middleware" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
                __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
                throw __neoRefused;
            }
            return __neoResult;
        }
        finally {
            this._syncInit = (this._syncInit ?? 0) - 1;
        }
    }
    // -- Accessors --
    $u() {
        if (this.instances.has("Pipeline_f8237c01"))
            return this.instances.get("Pipeline_f8237c01");
        const instance = this.$P();
        this.instances.set("Pipeline_f8237c01", instance);
        if (this._initRunning)
            this._initJournal.push("Pipeline_f8237c01");
        return instance;
    }
    $a() {
        const __neoValue = this.$u();
        this.notifyResolve("Pipeline_f8237c01", __neoValue);
        return __neoValue;
    }
    $v() {
        if (!this.instances.has("Worker_f723810d"))
            throw new Error('async singleton is not prepared: ' + __neoSharedFormatToken("Worker_f723810d"));
        return this.instances.get("Worker_f723810d");
    }
    $b() {
        const __neoValue = this.$v();
        this.notifyResolve("Worker_f723810d", __neoValue);
        return __neoValue;
    }
    $w() {
        const k = "sources/new-api-closed/closed.ts:888#0";
        if (this.instances.has(k))
            return this.instances.get(k);
        const inst = this.$Q();
        this.instances.set(k, inst);
        if (this._initRunning)
            this._initJournal.push(k);
        return inst;
    }
    $x() {
        const k = "sources/new-api-closed/closed.ts:1000#1";
        if (this.instances.has(k))
            return this.instances.get(k);
        const inst = this.$R();
        this.instances.set(k, inst);
        if (this._initRunning)
            this._initJournal.push(k);
        return inst;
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
        return NeoContainer_70c888c6fee78fcfe6af0b9a.__neoIdleSignal ??= __neoSharedController().signal;
    }
    _neoSignal() {
        if (!this._initRunning)
            return NeoContainer_70c888c6fee78fcfe6af0b9a.__neoIdle();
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
    static __neoRootSets;
    static __neoReadRootSets() {
        let __neoSets = NeoContainer_70c888c6fee78fcfe6af0b9a.__neoRootSets;
        if (__neoSets === undefined) {
            const __neoSingle = new Set();
            const __neoMulti = new Set();
            __neoSingle.add("Pipeline_f8237c01");
            __neoSets = [__neoSingle, __neoMulti];
            if (!__neoSingle.has(undefined) && !__neoMulti.has(undefined))
                NeoContainer_70c888c6fee78fcfe6af0b9a.__neoRootSets = __neoSets;
        }
        return __neoSets;
    }
    _assertRoot(token, all) {
        if ((all ? this._multiRoots : this._singleRoots).has(token))
            return;
        const error = new Error('NEO_ROOT_NOT_EXPORTED: [' + this.name + '] token is not an exported root');
        error.code = 'NEO_ROOT_NOT_EXPORTED';
        throw error;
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
            if (!this.overrides.has("Worker_f723810d")) {
                try {
                    const __neoValue = await this.$O();
                    this.instances.set("Worker_f723810d", __neoValue);
                    if (this._initRunning)
                        this._initJournal.push("Worker_f723810d");
                }
                catch (__neoThrown) {
                    this._neoFailedAt ??= "Worker_f723810d";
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
        return new NeoContainer_70c888c6fee78fcfe6af0b9a(this.name);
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
        this._assertRoot(token, false);
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        if (token === "Pipeline_f8237c01")
            return this.$a();
        throw new NeoServiceNotFoundError_70c888c6fee78fcfe6af0b9a(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    _resolveInternal(token) {
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        if (token === "Middleware_980194bf") {
            throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll');
        }
        throw new NeoServiceNotFoundError_70c888c6fee78fcfe6af0b9a(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "Worker_f723810d", __neoSeen);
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
        {
            let __neoLate;
            try {
                const __neoG = this._neoTake(__neoK = "Pipeline_f8237c01", __neoSeen);
                if (__neoG !== __neoSeen) {
                    const __neoD = this._neoDisposer(__neoG);
                    if (__neoD) {
                        __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK);
                    }
                }
            }
            catch (__neoE) {
                this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK);
            }
            if (__neoLate)
                await __neoLate;
        }
        {
            let __neoLate;
            try {
                const __neoG = this._neoTake(__neoK = "sources/new-api-closed/closed.ts:888#0", __neoSeen);
                if (__neoG !== __neoSeen) {
                    const __neoD = this._neoDisposer(__neoG);
                    if (__neoD) {
                        __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK);
                    }
                }
            }
            catch (__neoE) {
                this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK);
            }
            if (__neoLate)
                await __neoLate;
        }
        {
            let __neoLate;
            try {
                const __neoG = this._neoTake(__neoK = "sources/new-api-closed/closed.ts:1000#1", __neoSeen);
                if (__neoG !== __neoSeen) {
                    const __neoD = this._neoDisposer(__neoG);
                    if (__neoD) {
                        __neoLate = this._neoLateEnd(__neoD(), __neoErrors, __neoLost, __neoK);
                    }
                }
            }
            catch (__neoE) {
                this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK);
            }
            if (__neoLate)
                await __neoLate;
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
    _neoLateEnd(__neoResult, __neoErrors, __neoLost, __neoKey) {
        if (!(__neoResult && typeof __neoResult.then === 'function'))
            return undefined;
        return Promise.resolve(__neoResult).then(undefined, (__neoDisposeError) => { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); });
    }
    resolveAll(token) {
        this._guardPublic('resolveAll()');
        this._assertRoot(token, true);
        if (!this._initRunning && this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        return [];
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
        if (token === "Middleware_980194bf") {
            const __neoAll = [this.$w(), this.$x()];
            for (const __neoNoted of __neoAll)
                this.notifyResolve(token, __neoNoted);
            return __neoAll.slice();
        }
        return [];
    }
    // Debug data stripped at build time (see the plugin's `debug` option)
    get _graph() { return []; }
    get _dependencyGraph() { return []; }
}
export const container = /* @__PURE__ */ new (NeoContainer_70c888c6fee78fcfe6af0b9a.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_70c888c6fee78fcfe6af0b9a))("ClosedApp");
// #endregion container
export async function run() {
    await container.initialize();
    await container.initialize();
    const names = container.resolve(pipeline).names;
    await container.destroy();
    return { names, workerStarts, bannerStamps };
}
