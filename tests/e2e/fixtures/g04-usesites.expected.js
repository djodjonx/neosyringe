class Box {
    id() { return 1; }
}

// -- Shared helpers --
function __neoSharedFormatToken(token) {
    if (typeof token === 'function')
        return token.name || String(token);
    if (typeof token !== 'string')
        return String(token);
    const parts = token.split('_');
    const last = parts[parts.length - 1];
    if (parts.length > 1 && /^[a-f0-9]{6,12}$/i.test(last)) {
        return parts.slice(0, -1).join('_');
    }
    return token;
}
function __neoSharedInstallAsyncDispose(ctor) {
    const key = Symbol.asyncDispose;
    if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
        Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value() { return this.destroy(); } });
    }
    return ctor;
}
class NeoServiceNotFoundError_ca67a3a56f201b242129f496 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_ca67a3a56f201b242129f496 {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_ca67a3a56f201b242129f496.__neoNoOverrides;
    resolveListeners = NeoContainer_ca67a3a56f201b242129f496.__neoNoListeners;
    _failure;
    _closed = false;
    _borrowed = new WeakSet();
    _neoBorrow(__neoHeld) {
        if (typeof __neoHeld === 'function')
            this._borrowed.add(__neoHeld);
        else if (typeof __neoHeld === 'object' && __neoHeld !== null)
            this._borrowed.add(__neoHeld);
    }
    _destroyWork;
    // -- Factories --
    // -- Accessors --
    _get_IBox_236d062a() {
        let __neoValue;
        if (this.instances.has("IBox_236d062a"))
            __neoValue = this.instances.get("IBox_236d062a");
        else {
            __neoValue = new Box();
            this.instances.set("IBox_236d062a", __neoValue);
        }
        this.notifyResolve("IBox_236d062a", __neoValue);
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
        return new NeoContainer_ca67a3a56f201b242129f496(this.name);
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
        if (this.resolveListeners === NeoContainer_ca67a3a56f201b242129f496.__neoNoListeners)
            this.resolveListeners = new Set();
        this.resolveListeners.add(listener);
        return () => { this.resolveListeners.delete(listener); };
    }
    notifyResolve(token, instance) {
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
        if (token === "IBox_236d062a")
            return this._get_IBox_236d062a();
        throw new NeoServiceNotFoundError_ca67a3a56f201b242129f496(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
const container = /* @__PURE__ */ new (NeoContainer_ca67a3a56f201b242129f496.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_ca67a3a56f201b242129f496))(undefined);

const v0 = () => container.resolve("IBox_236d062a").id();

const v1 = () => container.resolve("IBox_236d062a").id();

const v2 = () => container.resolve("IBox_236d062a").id();

const v3 = () => container.resolve("IBox_236d062a").id();

const v4 = () => container.resolve("IBox_236d062a").id();

const v5 = () => container.resolve("IBox_236d062a").id();

const v6 = () => container.resolve("IBox_236d062a").id();

const v7 = () => container.resolve("IBox_236d062a").id();

const v8 = () => container.resolve("IBox_236d062a").id();

const v9 = () => container.resolve("IBox_236d062a").id();

const v10 = () => container.resolve("IBox_236d062a").id();

const v11 = () => container.resolve("IBox_236d062a").id();

const v12 = () => container.resolve("IBox_236d062a").id();

const v13 = () => container.resolve("IBox_236d062a").id();

const v14 = () => container.resolve("IBox_236d062a").id();

const v15 = () => container.resolve("IBox_236d062a").id();

const v16 = () => container.resolve("IBox_236d062a").id();

const v17 = () => container.resolve("IBox_236d062a").id();

const v18 = () => container.resolve("IBox_236d062a").id();

const v19 = () => container.resolve("IBox_236d062a").id();

export { container, v0, v1, v10, v11, v12, v13, v14, v15, v16, v17, v18, v19, v2, v3, v4, v5, v6, v7, v8, v9 };
