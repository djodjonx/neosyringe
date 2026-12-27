// #region services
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
class ConsoleLogger {
    name = 'console';
    lines = [];
    log(message) {
        this.lines.push(message);
        return `${this.name}: ${message}`;
    }
}
class Reporter {
    logger;
    constructor(logger) {
        this.logger = logger;
    }
}
const logger = "Logger_f36d6b9a";
const named = "Named_33671bcb";
class NeoServiceNotFoundError_c1b939a6fdef1c80140037fa extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_c1b939a6fdef1c80140037fa {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_c1b939a6fdef1c80140037fa.__neoNoOverrides;
    resolveListeners = NeoContainer_c1b939a6fdef1c80140037fa.__neoNoListeners;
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
    $O() {
        return new ConsoleLogger();
    }
    // -- Accessors --
    $u() {
        if (this.instances.has(ConsoleLogger))
            return this.instances.get(ConsoleLogger);
        const instance = this.$O();
        this.instances.set(ConsoleLogger, instance);
        return instance;
    }
    $b() {
        const __neoValue = this.$u();
        this.notifyResolve(ConsoleLogger, __neoValue);
        return __neoValue;
    }
    $c() {
        const __neoValue = this.$u();
        this.notifyResolve("Named_33671bcb", __neoValue);
        return __neoValue;
    }
    $a() {
        const __neoValue = this.$u();
        this.notifyResolve("Logger_f36d6b9a", __neoValue);
        return __neoValue;
    }
    $d() {
        let __neoValue = this.instances.get(Reporter);
        if (__neoValue === undefined) {
            __neoValue = new Reporter(this.$a());
            this.instances.set(Reporter, __neoValue);
        }
        this.notifyResolve(Reporter, __neoValue);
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
        let __neoKeys = NeoContainer_c1b939a6fdef1c80140037fa.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["ConsoleLogger_07918e37", ConsoleLogger, "Reporter_aad38711", Reporter];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_c1b939a6fdef1c80140037fa.__neoKeys = __neoKeys;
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
        return new NeoContainer_c1b939a6fdef1c80140037fa(this.name);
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
        if (this.resolveListeners === NeoContainer_c1b939a6fdef1c80140037fa.__neoNoListeners)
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
        if (token === ConsoleLogger)
            return this.$b();
        if (token === "Named_33671bcb")
            return this.$c();
        if (token === "Logger_f36d6b9a")
            return this.$a();
        if (token === Reporter)
            return this.$d();
        const __neoPrimary = NeoContainer_c1b939a6fdef1c80140037fa.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_c1b939a6fdef1c80140037fa(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
export const container = /* @__PURE__ */ new (NeoContainer_c1b939a6fdef1c80140037fa.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_c1b939a6fdef1c80140037fa))("AliasApp");
// #endregion container
export async function run() {
    // #region reads
    // Every token answers the one singleton of the target: the alias builds nothing and caches nothing.
    const direct = container.resolve(ConsoleLogger);
    const viaNamed = container.resolve(named);
    const viaLogger = container.resolve(logger);
    const reporter = container.resolve(Reporter);
    // #endregion reads
    reporter.logger.log('from the reporter');
    const answer = viaLogger.log('hello');
    const result = {
        sameInstance: direct === viaNamed && viaNamed === viaLogger,
        reporterSharesIt: reporter.logger === direct,
        answer,
        lines: direct.lines,
    };
    await container.destroy();
    return result;
}
