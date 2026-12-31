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
class Settings {
    region() {
        return 'eu';
    }
}
class ParentOnly {
    tag() {
        return 'NEO_T20_SENTINEL_PARENT_ONLY';
    }
}
class ChildOnly {
    tag() {
        return 'NEO_T20_SENTINEL_CHILD_ONLY';
    }
}
class Api {
    region;
    constructor(region) {
        this.region = region;
    }
}
class NeoServiceNotFoundError_5188e75e579f8baf99b1fefd extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_5188e75e579f8baf99b1fefd {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_5188e75e579f8baf99b1fefd.__neoNoOverrides;
    resolveListeners = NeoContainer_5188e75e579f8baf99b1fefd.__neoNoListeners;
    _failure;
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
    // -- Accessors --
    $a() {
        let __neoValue = this.instances.get(Settings);
        if (__neoValue === undefined) {
            __neoValue = new Settings();
            this.instances.set(Settings, __neoValue);
        }
        this.notifyResolve(Settings, __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue = this.instances.get(ParentOnly);
        if (__neoValue === undefined) {
            __neoValue = new ParentOnly();
            this.instances.set(ParentOnly, __neoValue);
        }
        this.notifyResolve(ParentOnly, __neoValue);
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
    _neoFail(code, detail, cause) {
        const error = new Error(code + ': [' + this.name + '] ' + detail);
        error.code = code;
        if (arguments.length >= 3)
            error.cause = cause;
        return error;
    }
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_5188e75e579f8baf99b1fefd.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["Settings_456fdb97", Settings, "ParentOnly_45b02815", ParentOnly];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_5188e75e579f8baf99b1fefd.__neoKeys = __neoKeys;
        }
        return __neoKeys.get(token);
    }
    initialize(options) {
        if (this._touchClosed(false))
            return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
        if (this._failure !== undefined)
            return Promise.reject(this._failure);
        if (options?.signal?.aborted)
            return Promise.reject(options.signal.reason);
        return Promise.resolve();
    }
    createScope() {
        if (this._failure !== undefined) {
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        }
        if (this._touchClosed(false)) {
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        }
        return new NeoContainer_5188e75e579f8baf99b1fefd(this.name);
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
        if (this.resolveListeners === NeoContainer_5188e75e579f8baf99b1fefd.__neoNoListeners)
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
        return this._resolveInternal(token);
    }
    _resolveInternal(token) {
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        if (token === Settings)
            return this.$a();
        if (token === ParentOnly)
            return this.$b();
        const __neoPrimary = NeoContainer_5188e75e579f8baf99b1fefd.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_5188e75e579f8baf99b1fefd(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    destroy() {
        if (this._destroyWork)
            return this._destroyWork;
        if (this._touchClosed(false))
            return Promise.resolve();
        this._touchClosed(true);
        this.instances.clear();
        this.overrides.clear();
        this.resolveListeners.clear();
        return Promise.resolve();
    }
    resolveAll(token) {
        return this._resolveAllInternal(token);
    }
    resolveMany(tokens) {
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        const __neoTokens = [...tokens];
        const __neoValues = [];
        for (const __neoToken of __neoTokens)
            __neoValues.push(this.resolve(__neoToken));
        return __neoValues;
    }
    _resolveAllInternal(token) {
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        return [];
    }
    // Debug data stripped at build time (see the plugin's `debug` option)
    get _graph() { return []; }
    get _dependencyGraph() { return []; }
}
export const parent = /* @__PURE__ */ new (NeoContainer_5188e75e579f8baf99b1fefd.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_5188e75e579f8baf99b1fefd))("SharedParent");
class NeoServiceNotFoundError_fc9f279a3285a1bdc36bd2d4 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_fc9f279a3285a1bdc36bd2d4 {
    legacy;
    name;
    static __neoInstalled;
    instances = new Map();
    overrides = new Map();
    resolveListeners = new Set();
    _failure;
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
    _singleRoots = NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoReadRootSets()[0];
    _multiRoots = NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoReadRootSets()[1];
    // -- Factories --
    $O() {
        const userFactory = (context) => new Api(context.resolve(Settings).region());
        const __neoLease = __neoSharedLease(NeoContainer_fc9f279a3285a1bdc36bd2d4.$O$g(), "Api", this, NeoContainer_fc9f279a3285a1bdc36bd2d4.$O$r, this._neoSignal);
        const __neoContext = __neoLease.context;
        const __neoExpire = __neoLease.expire;
        try {
            this._resolveInternal(Settings);
            const __neoResult = userFactory(__neoContext);
            __neoExpire();
            if (__neoResult instanceof Promise) {
                const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Api" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
                __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
                throw __neoRefused;
            }
            return __neoResult;
        }
        catch (__neoThrown) {
            __neoExpire();
            throw __neoThrown;
        }
    }
    static $O$p;
    static $O$g() {
        const __neoStored = NeoContainer_fc9f279a3285a1bdc36bd2d4.$O$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [[Settings, "simple"], ["Settings_456fdb97", "simple"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_fc9f279a3285a1bdc36bd2d4.$O$p = __neoPolicy;
        return __neoPolicy;
    }
    static $O$r(host, token, all) {
        if (all)
            return [];
        return host._resolveInternal(token);
    }
    // -- Accessors --
    $u() {
        if (this.instances.has(Api))
            return this.instances.get(Api);
        const instance = this.$O();
        this.instances.set(Api, instance);
        return instance;
    }
    $a() {
        const __neoValue = this.$u();
        this.notifyResolve(Api, __neoValue);
        return __neoValue;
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
    _neoFail(code, detail, cause) {
        const error = new Error(code + ': [' + this.name + '] ' + detail);
        error.code = code;
        if (arguments.length >= 3)
            error.cause = cause;
        return error;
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
    _neoSignal() {
        const __neoNative = globalThis.AbortController;
        return NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
    }
    static __neoRootSets;
    static __neoReadRootSets() {
        let __neoSets = NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoRootSets;
        if (__neoSets === undefined) {
            const __neoSingle = new Set();
            const __neoMulti = new Set();
            __neoSingle.add(Api);
            __neoSingle.add("Api_210fe22c");
            __neoSets = [__neoSingle, __neoMulti];
            if (!__neoSingle.has(undefined) && !__neoMulti.has(undefined))
                NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoRootSets = __neoSets;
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
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["Api_210fe22c", Api, "Settings_456fdb97", Settings, "ParentOnly_45b02815", ParentOnly];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoKeys = __neoKeys;
        }
        return __neoKeys.get(token);
    }
    initialize(options) {
        if (this._touchClosed(false))
            return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
        if (this._failure !== undefined)
            return Promise.reject(this._failure);
        if (options?.signal?.aborted)
            return Promise.reject(options.signal.reason);
        return Promise.resolve();
    }
    createScope() {
        if (this._failure !== undefined) {
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        }
        if (this._touchClosed(false)) {
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        }
        return new NeoContainer_fc9f279a3285a1bdc36bd2d4(this.legacy, this.name);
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
        this._assertRoot(token, false);
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        if (token === Api)
            return this.$a();
        const __neoPrimary = NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this.resolve(__neoPrimary);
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
        throw new NeoServiceNotFoundError_fc9f279a3285a1bdc36bd2d4(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    _resolveInternal(token) {
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        const __neoPrimary = NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoKey(token);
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
        throw new NeoServiceNotFoundError_fc9f279a3285a1bdc36bd2d4(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    async destroy() {
        if (this._destroyWork)
            return this._destroyWork;
        if (this._touchClosed(false))
            return Promise.resolve();
        this._touchClosed(true);
        const __neoRun = this._runDestroy();
        this._destroyWork = __neoRun;
        try {
            await __neoRun;
        }
        finally {
            this._destroyWork = undefined;
        }
    }
    async _runDestroy() {
        const __neoSeen = new Set();
        const __neoErrors = [];
        const __neoLost = [];
        let __neoK;
        const __neoPending = [];
        try {
            const __neoG = this._neoTake(__neoK = Api, __neoSeen);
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
        this._assertRoot(token, true);
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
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
    resolveMany(tokens) {
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        const __neoTokens = [...tokens];
        const __neoValues = [];
        for (const __neoToken of __neoTokens)
            __neoValues.push(this.resolve(__neoToken));
        return __neoValues;
    }
    // Debug data stripped at build time (see the plugin's `debug` option)
    get _graph() { return []; }
    get _dependencyGraph() { return []; }
}
export const child = /* @__PURE__ */ new (NeoContainer_fc9f279a3285a1bdc36bd2d4.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_fc9f279a3285a1bdc36bd2d4))([parent], "ClosedChild");
// #endregion containers
export async function run() {
    const region = child.resolve(Api).region;
    await child.destroy();
    await parent.destroy();
    return region;
}
