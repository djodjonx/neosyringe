// -- Shared helpers --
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
class Clock {
    now() { return 1; }
}
class Report {
    clock;
    constructor(clock) {
        this.clock = clock;
    }
}
class NeoServiceNotFoundError_00fbdbc2281318c4bbe6b20f extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_00fbdbc2281318c4bbe6b20f {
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
    _singleRoots = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoReadRootSets()[0];
    _multiRoots = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoReadRootSets()[1];
    // -- Factories --
    $O() {
        return new Clock();
    }
    $P() {
        return new Report(this.$a());
    }
    // -- Accessors --
    $u() {
        if (this.instances.has(Clock))
            return this.instances.get(Clock);
        const instance = this.$O();
        this.instances.set(Clock, instance);
        return instance;
    }
    $a() {
        const __neoValue = this.$u();
        this.notifyResolve(Clock, __neoValue);
        return __neoValue;
    }
    $v() {
        if (this.instances.has(Report))
            return this.instances.get(Report);
        const instance = this.$P();
        this.instances.set(Report, instance);
        return instance;
    }
    $b() {
        const __neoValue = this.$v();
        this.notifyResolve(Report, __neoValue);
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
    static __neoRootSets;
    static __neoReadRootSets() {
        let __neoSets = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoRootSets;
        if (__neoSets === undefined) {
            const __neoSingle = new Set();
            const __neoMulti = new Set();
            __neoSingle.add(Report);
            __neoSingle.add("Report_f3e69b5c");
            __neoSets = [__neoSingle, __neoMulti];
            if (!__neoSingle.has(undefined) && !__neoMulti.has(undefined))
                NeoContainer_00fbdbc2281318c4bbe6b20f.__neoRootSets = __neoSets;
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
        let __neoKeys = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["Clock_d614bff7", Clock, "Report_f3e69b5c", Report];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_00fbdbc2281318c4bbe6b20f.__neoKeys = __neoKeys;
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
        return new NeoContainer_00fbdbc2281318c4bbe6b20f(this.name);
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
        if (token === Report)
            return this.$b();
        const __neoPrimary = NeoContainer_00fbdbc2281318c4bbe6b20f.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this.resolve(__neoPrimary);
        throw new NeoServiceNotFoundError_00fbdbc2281318c4bbe6b20f(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
        this._assertRoot(token, true);
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        return [];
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
    // Debug data stripped at build time (see the plugin's `debug` option)
    get _graph() { return []; }
    get _dependencyGraph() { return []; }
}
export const report = /* @__PURE__ */ new (NeoContainer_00fbdbc2281318c4bbe6b20f.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_00fbdbc2281318c4bbe6b20f))("GoldenClosedMode");
