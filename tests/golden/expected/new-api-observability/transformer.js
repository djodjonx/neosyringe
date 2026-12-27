import { observationChannel } from '@djodjonx/neosyringe';
// #region container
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
class Mailer {
    send() {
        return 'sent';
    }
}
class NeoServiceNotFoundError_caf8684150212548b70b7f43 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_caf8684150212548b70b7f43 {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_caf8684150212548b70b7f43.__neoNoOverrides;
    resolveListeners = NeoContainer_caf8684150212548b70b7f43.__neoNoListeners;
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
        let __neoValue = this.instances.get(Mailer);
        if (__neoValue === undefined) {
            __neoValue = new Mailer();
            this.instances.set(Mailer, __neoValue);
        }
        this.notifyResolve(Mailer, __neoValue);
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
        let __neoKeys = NeoContainer_caf8684150212548b70b7f43.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["Mailer_6139f026", Mailer];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_caf8684150212548b70b7f43.__neoKeys = __neoKeys;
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
        return new NeoContainer_caf8684150212548b70b7f43(this.name);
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
        if (this.resolveListeners === NeoContainer_caf8684150212548b70b7f43.__neoNoListeners)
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
        if (token === Mailer)
            return this.$a();
        const __neoPrimary = NeoContainer_caf8684150212548b70b7f43.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_caf8684150212548b70b7f43(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
export const container = /* @__PURE__ */ new (NeoContainer_caf8684150212548b70b7f43.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_caf8684150212548b70b7f43))("ObservedApp");
// #endregion container
export async function run() {
    // #region subscribe
    // Both members exist only in a build with the option `observation`: write `observe?.` and `stateSnapshot?.`.
    const stop = container.observe?.((event) => {
        if (event.kind === 'end' && event.outcome === 'error')
            console.warn(event.phase, event.registrationId, event.errorCode ?? 'no NEO code');
    });
    const snapshot = container.stateSnapshot?.();
    // #endregion subscribe
    // #region trace
    // The adapter forwards each event, as it is, to anything with `publish(message)`.
    const channel = { messages: [], publish(message) { this.messages.push(message); } };
    const stopTrace = container.observe?.(observationChannel(channel));
    // #endregion trace
    container.resolve(Mailer).send();
    stop?.();
    stopTrace?.();
    const result = { observe: typeof container.observe, stateSnapshot: typeof container.stateSnapshot };
    void snapshot;
    await container.destroy();
    return result;
}
