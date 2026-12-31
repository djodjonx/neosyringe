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
class ConsoleLogger {
    kind = 'console';
}
class HttpClient {
    logger;
    baseUrl;
    constructor(logger, baseUrl) {
        this.logger = logger;
        this.baseUrl = baseUrl;
    }
    describe() {
        return `client for ${this.baseUrl} via ${this.logger.kind}`;
    }
}
class DatabaseConnection {
    url;
    constructor(url) {
        this.url = url;
    }
    status() {
        return `connected to ${this.url}`;
    }
}
class Pipeline {
    middleware;
    constructor(middleware) {
        this.middleware = middleware;
    }
    names() {
        return this.middleware.map((item) => item.name);
    }
}
class NeoServiceNotFoundError_fa2385242009d16aeebc2adc extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_fa2385242009d16aeebc2adc {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_fa2385242009d16aeebc2adc.__neoNoOverrides;
    resolveListeners = NeoContainer_fa2385242009d16aeebc2adc.__neoNoListeners;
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
        const userFactory = () => ({ apiUrl: 'http://localhost', timeout: 5000 });
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IConfig" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has("IConfig_819caac2"))
            __neoValue = this.instances.get("IConfig_819caac2");
        else {
            __neoValue = this.$O();
            this.instances.set("IConfig_819caac2", __neoValue);
        }
        this.notifyResolve("IConfig_819caac2", __neoValue);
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
        return NeoContainer_fa2385242009d16aeebc2adc.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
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
        return new NeoContainer_fa2385242009d16aeebc2adc(this.name);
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
        if (this.resolveListeners === NeoContainer_fa2385242009d16aeebc2adc.__neoNoListeners)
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
        if (token === "IConfig_819caac2")
            return this.$a();
        throw new NeoServiceNotFoundError_fa2385242009d16aeebc2adc(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "IConfig_819caac2", __neoSeen);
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
export const arrow = /* @__PURE__ */ new (NeoContainer_fa2385242009d16aeebc2adc.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_fa2385242009d16aeebc2adc))("FactoryArrow");
class NeoServiceNotFoundError_dee338afe261c10664f4fa4a extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_dee338afe261c10664f4fa4a {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_dee338afe261c10664f4fa4a.__neoNoOverrides;
    resolveListeners = NeoContainer_dee338afe261c10664f4fa4a.__neoNoListeners;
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
        const userFactory = () => ({ apiUrl: 'http://localhost', timeout: 5000 });
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IConfig" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    $P() {
        const userFactory = (context) => {
            const config = context.resolve("IConfig_819caac2");
            const logger = context.resolve("ILogger_aa8ca248");
            return new HttpClient(logger, config.apiUrl);
        };
        const __neoLease = __neoSharedLease(NeoContainer_dee338afe261c10664f4fa4a.$P$g(), "IHttpClient", this, NeoContainer_dee338afe261c10664f4fa4a.$P$r, this._neoSignal);
        const __neoContext = __neoLease.context;
        const __neoExpire = __neoLease.expire;
        try {
            this.$a();
            this.$b();
            const __neoResult = userFactory(__neoContext);
            __neoExpire();
            if (__neoResult instanceof Promise) {
                const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IHttpClient" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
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
    static $P$p;
    static $P$g() {
        const __neoStored = NeoContainer_dee338afe261c10664f4fa4a.$P$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [["IConfig_819caac2", "simple"], ["ILogger_aa8ca248", "simple"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_dee338afe261c10664f4fa4a.$P$p = __neoPolicy;
        return __neoPolicy;
    }
    static $P$r(host, token, all) {
        if (all)
            return [];
        if (token === "IConfig_819caac2")
            return host.$a();
        return host.$b();
    }
    // -- Accessors --
    $b() {
        let __neoValue = this.instances.get("ILogger_aa8ca248");
        if (__neoValue === undefined) {
            __neoValue = new ConsoleLogger();
            this.instances.set("ILogger_aa8ca248", __neoValue);
        }
        this.notifyResolve("ILogger_aa8ca248", __neoValue);
        return __neoValue;
    }
    $a() {
        let __neoValue;
        if (this.instances.has("IConfig_819caac2"))
            __neoValue = this.instances.get("IConfig_819caac2");
        else {
            __neoValue = this.$O();
            this.instances.set("IConfig_819caac2", __neoValue);
        }
        this.notifyResolve("IConfig_819caac2", __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue;
        if (this.instances.has("IHttpClient_966e9872"))
            __neoValue = this.instances.get("IHttpClient_966e9872");
        else {
            __neoValue = this.$P();
            this.instances.set("IHttpClient_966e9872", __neoValue);
        }
        this.notifyResolve("IHttpClient_966e9872", __neoValue);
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
        return NeoContainer_dee338afe261c10664f4fa4a.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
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
        return new NeoContainer_dee338afe261c10664f4fa4a(this.name);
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
        if (this.resolveListeners === NeoContainer_dee338afe261c10664f4fa4a.__neoNoListeners)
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
        if (token === "ILogger_aa8ca248")
            return this.$b();
        if (token === "IConfig_819caac2")
            return this.$a();
        if (token === "IHttpClient_966e9872")
            return this.$c();
        throw new NeoServiceNotFoundError_dee338afe261c10664f4fa4a(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
        {
            let __neoLate;
            try {
                const __neoG = this._neoTake(__neoK = "IHttpClient_966e9872", __neoSeen);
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
                const __neoG = this._neoTake(__neoK = "IConfig_819caac2", __neoSeen);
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
    _neoLateEnd(__neoResult, __neoErrors, __neoLost, __neoKey) {
        if (!(__neoResult && typeof __neoResult.then === 'function'))
            return undefined;
        return Promise.resolve(__neoResult).then(undefined, (__neoDisposeError) => { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); });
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
export const withDependencies = /* @__PURE__ */ new (NeoContainer_dee338afe261c10664f4fa4a.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_dee338afe261c10664f4fa4a))("FactoryWithDependencies");
// #endregion with-dependencies
// #region named-function
function createDatabaseConnection(context) {
    const config = context.resolve("IDbConfig_61d7f95f");
    return new DatabaseConnection(config.connectionString);
}
const __neoCapture_Container_7669a3f3_0 = { connectionString: 'db://main' };
class NeoServiceNotFoundError_39ac5da72946e10558b9abe6 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_39ac5da72946e10558b9abe6 {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_39ac5da72946e10558b9abe6.__neoNoOverrides;
    resolveListeners = NeoContainer_39ac5da72946e10558b9abe6.__neoNoListeners;
    _failure;
    _closed = false;
    _borrowed = new WeakSet(((__neoSeeds) => __neoSeeds.filter((__neoHeld) => (typeof __neoHeld === 'object' && __neoHeld !== null) || typeof __neoHeld === 'function'))([__neoCapture_Container_7669a3f3_0]));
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
        return __neoCapture_Container_7669a3f3_0;
    }
    $P() {
        const userFactory = createDatabaseConnection;
        const __neoLease = __neoSharedLease(NeoContainer_39ac5da72946e10558b9abe6.$P$g(), "IDatabase", this, NeoContainer_39ac5da72946e10558b9abe6.$P$r, this._neoSignal);
        const __neoContext = __neoLease.context;
        const __neoExpire = __neoLease.expire;
        try {
            this.$a();
            const __neoResult = userFactory(__neoContext);
            __neoExpire();
            if (__neoResult instanceof Promise) {
                const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IDatabase" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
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
    static $P$p;
    static $P$g() {
        const __neoStored = NeoContainer_39ac5da72946e10558b9abe6.$P$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [["IDbConfig_61d7f95f", "simple"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_39ac5da72946e10558b9abe6.$P$p = __neoPolicy;
        return __neoPolicy;
    }
    static $P$r(host, token, all) {
        if (all)
            return [];
        return host.$a();
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has("IDbConfig_61d7f95f"))
            __neoValue = this.instances.get("IDbConfig_61d7f95f");
        else {
            __neoValue = this.$O();
            this.instances.set("IDbConfig_61d7f95f", __neoValue);
            this._neoBorrow(__neoValue);
        }
        this.notifyResolve("IDbConfig_61d7f95f", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue;
        if (this.instances.has("IDatabase_68edc6bd"))
            __neoValue = this.instances.get("IDatabase_68edc6bd");
        else {
            __neoValue = this.$P();
            this.instances.set("IDatabase_68edc6bd", __neoValue);
        }
        this.notifyResolve("IDatabase_68edc6bd", __neoValue);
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
        return NeoContainer_39ac5da72946e10558b9abe6.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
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
        return new NeoContainer_39ac5da72946e10558b9abe6(this.name);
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
        if (this.resolveListeners === NeoContainer_39ac5da72946e10558b9abe6.__neoNoListeners)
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
        if (token === "IDbConfig_61d7f95f")
            return this.$a();
        if (token === "IDatabase_68edc6bd")
            return this.$b();
        throw new NeoServiceNotFoundError_39ac5da72946e10558b9abe6(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "IDatabase_68edc6bd", __neoSeen);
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
export const namedFunction = /* @__PURE__ */ new (NeoContainer_39ac5da72946e10558b9abe6.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_39ac5da72946e10558b9abe6))("FactoryNamed");
// #endregion named-function
// #region existing-instance
class SomeConcreteClass {
    label;
    constructor(label) {
        this.label = label;
    }
}
const someInstance = new SomeConcreteClass('prebuilt');
class NeoServiceNotFoundError_8ff11dc1f2cc7e2d069fd5b7 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_8ff11dc1f2cc7e2d069fd5b7 {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoNoOverrides;
    resolveListeners = NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoNoListeners;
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
        const userFactory = () => someInstance;
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "SomeConcreteClass" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has(SomeConcreteClass))
            __neoValue = this.instances.get(SomeConcreteClass);
        else {
            __neoValue = this.$O();
            this.instances.set(SomeConcreteClass, __neoValue);
        }
        this.notifyResolve(SomeConcreteClass, __neoValue);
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
        return NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
    }
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["SomeConcreteClass_1b99a7d0", SomeConcreteClass];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoKeys = __neoKeys;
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
        return new NeoContainer_8ff11dc1f2cc7e2d069fd5b7(this.name);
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
        if (this.resolveListeners === NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoNoListeners)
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
        if (token === SomeConcreteClass)
            return this.$a();
        const __neoPrimary = NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_8ff11dc1f2cc7e2d069fd5b7(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = SomeConcreteClass, __neoSeen);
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
export const existingInstance = /* @__PURE__ */ new (NeoContainer_8ff11dc1f2cc7e2d069fd5b7.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_8ff11dc1f2cc7e2d069fd5b7))("FactoryExistingInstance");
// #endregion existing-instance
// #region properties
class ApiService {
    apiUrl;
    timeout;
    retryCount;
    constructor(apiUrl, timeout, retryCount) {
        this.apiUrl = apiUrl;
        this.timeout = timeout;
        this.retryCount = retryCount;
    }
    describe() {
        return `${this.apiUrl} ${this.timeout} ${this.retryCount}`;
    }
}
const apiUrl = "PropertyToken:ApiService.apiUrl_6accd648";
const timeout = "PropertyToken:ApiService.timeout_3b1b3552";
const retryCount = "PropertyToken:ApiService.retryCount_761479b1";
class NeoServiceNotFoundError_038b1f08b35bb7848c34c499 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_038b1f08b35bb7848c34c499 {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_038b1f08b35bb7848c34c499.__neoNoOverrides;
    resolveListeners = NeoContainer_038b1f08b35bb7848c34c499.__neoNoListeners;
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
        const userFactory = () => 'https://api.example.com';
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiService.apiUrl" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    $P() {
        const userFactory = () => 5000;
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiService.timeout" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    $Q() {
        const userFactory = () => 3;
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiService.retryCount" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has("PropertyToken:ApiService.apiUrl_6accd648"))
            __neoValue = this.instances.get("PropertyToken:ApiService.apiUrl_6accd648");
        else {
            __neoValue = this.$O();
            this.instances.set("PropertyToken:ApiService.apiUrl_6accd648", __neoValue);
        }
        this.notifyResolve("PropertyToken:ApiService.apiUrl_6accd648", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue;
        if (this.instances.has("PropertyToken:ApiService.timeout_3b1b3552"))
            __neoValue = this.instances.get("PropertyToken:ApiService.timeout_3b1b3552");
        else {
            __neoValue = this.$P();
            this.instances.set("PropertyToken:ApiService.timeout_3b1b3552", __neoValue);
        }
        this.notifyResolve("PropertyToken:ApiService.timeout_3b1b3552", __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue;
        if (this.instances.has("PropertyToken:ApiService.retryCount_761479b1"))
            __neoValue = this.instances.get("PropertyToken:ApiService.retryCount_761479b1");
        else {
            __neoValue = this.$Q();
            this.instances.set("PropertyToken:ApiService.retryCount_761479b1", __neoValue);
        }
        this.notifyResolve("PropertyToken:ApiService.retryCount_761479b1", __neoValue);
        return __neoValue;
    }
    $d() {
        let __neoValue = this.instances.get(ApiService);
        if (__neoValue === undefined) {
            __neoValue = new ApiService(this.$a(), this.$b(), this.$c());
            this.instances.set(ApiService, __neoValue);
        }
        this.notifyResolve(ApiService, __neoValue);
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
        return NeoContainer_038b1f08b35bb7848c34c499.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
    }
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_038b1f08b35bb7848c34c499.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["ApiService_fa2cf845", ApiService];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_038b1f08b35bb7848c34c499.__neoKeys = __neoKeys;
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
        return new NeoContainer_038b1f08b35bb7848c34c499(this.name);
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
        if (this.resolveListeners === NeoContainer_038b1f08b35bb7848c34c499.__neoNoListeners)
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
        if (token === "PropertyToken:ApiService.apiUrl_6accd648")
            return this.$a();
        if (token === "PropertyToken:ApiService.timeout_3b1b3552")
            return this.$b();
        if (token === "PropertyToken:ApiService.retryCount_761479b1")
            return this.$c();
        if (token === ApiService)
            return this.$d();
        const __neoPrimary = NeoContainer_038b1f08b35bb7848c34c499.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_038b1f08b35bb7848c34c499(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "PropertyToken:ApiService.retryCount_761479b1", __neoSeen);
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
        try {
            const __neoG = this._neoTake(__neoK = "PropertyToken:ApiService.timeout_3b1b3552", __neoSeen);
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
        try {
            const __neoG = this._neoTake(__neoK = "PropertyToken:ApiService.apiUrl_6accd648", __neoSeen);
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
export const properties = /* @__PURE__ */ new (NeoContainer_038b1f08b35bb7848c34c499.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_038b1f08b35bb7848c34c499))("FactoryProperties");
// #endregion properties
// #region transient
let requestCount = 0;
class NeoServiceNotFoundError_ae1ccf4f4df07756e767f445 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_ae1ccf4f4df07756e767f445 {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_ae1ccf4f4df07756e767f445.__neoNoOverrides;
    resolveListeners = NeoContainer_ae1ccf4f4df07756e767f445.__neoNoListeners;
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
        const userFactory = () => ({ id: `request-${(requestCount += 1)}` });
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IRequest" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    // -- Accessors --
    $a() {
        const __neoValue = this.$O();
        this.notifyResolve("IRequest_ecb172c8", __neoValue);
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
    static __neoIdleSignal;
    _neoSignal() {
        const __neoNative = globalThis.AbortController;
        return NeoContainer_ae1ccf4f4df07756e767f445.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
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
        return new NeoContainer_ae1ccf4f4df07756e767f445(this.name);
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
        if (this.resolveListeners === NeoContainer_ae1ccf4f4df07756e767f445.__neoNoListeners)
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
        if (token === "IRequest_ecb172c8")
            return this.$a();
        throw new NeoServiceNotFoundError_ae1ccf4f4df07756e767f445(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
export const transient = /* @__PURE__ */ new (NeoContainer_ae1ccf4f4df07756e767f445.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_ae1ccf4f4df07756e767f445))("FactoryTransient");
// #endregion transient
// #region typed-factory
const loggedConfig = (context) => ({
    apiUrl: 'http://localhost',
    logger: context.resolve("ILogger_aa8ca248"),
});
class NeoServiceNotFoundError_a159bf755bf75a502656c3ea extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_a159bf755bf75a502656c3ea {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_a159bf755bf75a502656c3ea.__neoNoOverrides;
    resolveListeners = NeoContainer_a159bf755bf75a502656c3ea.__neoNoListeners;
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
        const userFactory = loggedConfig;
        const __neoLease = __neoSharedLease(NeoContainer_a159bf755bf75a502656c3ea.$O$g(), "ILoggedConfig", this, NeoContainer_a159bf755bf75a502656c3ea.$O$r, this._neoSignal);
        const __neoContext = __neoLease.context;
        const __neoExpire = __neoLease.expire;
        try {
            this.$a();
            const __neoResult = userFactory(__neoContext);
            __neoExpire();
            if (__neoResult instanceof Promise) {
                const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "ILoggedConfig" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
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
        const __neoStored = NeoContainer_a159bf755bf75a502656c3ea.$O$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [["ILogger_aa8ca248", "simple"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_a159bf755bf75a502656c3ea.$O$p = __neoPolicy;
        return __neoPolicy;
    }
    static $O$r(host, token, all) {
        if (all)
            return [];
        return host.$a();
    }
    // -- Accessors --
    $a() {
        let __neoValue = this.instances.get("ILogger_aa8ca248");
        if (__neoValue === undefined) {
            __neoValue = new ConsoleLogger();
            this.instances.set("ILogger_aa8ca248", __neoValue);
        }
        this.notifyResolve("ILogger_aa8ca248", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue;
        if (this.instances.has("ILoggedConfig_86c11ace"))
            __neoValue = this.instances.get("ILoggedConfig_86c11ace");
        else {
            __neoValue = this.$O();
            this.instances.set("ILoggedConfig_86c11ace", __neoValue);
        }
        this.notifyResolve("ILoggedConfig_86c11ace", __neoValue);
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
        return NeoContainer_a159bf755bf75a502656c3ea.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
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
        return new NeoContainer_a159bf755bf75a502656c3ea(this.name);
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
        if (this.resolveListeners === NeoContainer_a159bf755bf75a502656c3ea.__neoNoListeners)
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
        if (token === "ILogger_aa8ca248")
            return this.$a();
        if (token === "ILoggedConfig_86c11ace")
            return this.$b();
        throw new NeoServiceNotFoundError_a159bf755bf75a502656c3ea(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "ILoggedConfig_86c11ace", __neoSeen);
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
export const typedFactory = /* @__PURE__ */ new (NeoContainer_a159bf755bf75a502656c3ea.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_a159bf755bf75a502656c3ea))("FactoryTyped");
class NeoServiceNotFoundError_f2b0852b098cf0edd9ea359c extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_f2b0852b098cf0edd9ea359c {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_f2b0852b098cf0edd9ea359c.__neoNoOverrides;
    resolveListeners = NeoContainer_f2b0852b098cf0edd9ea359c.__neoNoListeners;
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
        const userFactory = (context) => new Pipeline(context.resolveAll("IMiddleware_585deb68"));
        const __neoLease = __neoSharedLease(NeoContainer_f2b0852b098cf0edd9ea359c.$O$g(), "Pipeline", this, NeoContainer_f2b0852b098cf0edd9ea359c.$O$r, this._neoSignal);
        const __neoContext = __neoLease.context;
        const __neoExpire = __neoLease.expire;
        try {
            this._resolveAllInternal("IMiddleware_585deb68");
            const __neoResult = userFactory(__neoContext);
            __neoExpire();
            if (__neoResult instanceof Promise) {
                const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Pipeline" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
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
        const __neoStored = NeoContainer_f2b0852b098cf0edd9ea359c.$O$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [["IMiddleware_585deb68", "all"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_f2b0852b098cf0edd9ea359c.$O$p = __neoPolicy;
        return __neoPolicy;
    }
    static $O$r(host, token, all) {
        if (all)
            return host._resolveAllInternal(token);
        return host._resolveInternal(token);
    }
    $P() {
        const userFactory = () => ({ name: 'auth' });
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IMiddleware" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    $Q() {
        const userFactory = () => ({ name: 'log' });
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IMiddleware" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has(Pipeline))
            __neoValue = this.instances.get(Pipeline);
        else {
            __neoValue = this.$O();
            this.instances.set(Pipeline, __neoValue);
        }
        this.notifyResolve(Pipeline, __neoValue);
        return __neoValue;
    }
    $u() {
        const k = "sources/new-api-factories/factories.ts:5475#0";
        if (this.instances.has(k))
            return this.instances.get(k);
        const inst = this.$P();
        this.instances.set(k, inst);
        return inst;
    }
    $v() {
        const k = "sources/new-api-factories/factories.ts:5604#1";
        if (this.instances.has(k))
            return this.instances.get(k);
        const inst = this.$Q();
        this.instances.set(k, inst);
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
        return NeoContainer_f2b0852b098cf0edd9ea359c.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
    }
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_f2b0852b098cf0edd9ea359c.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["Pipeline_78b4d5a7", Pipeline];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_f2b0852b098cf0edd9ea359c.__neoKeys = __neoKeys;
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
        return new NeoContainer_f2b0852b098cf0edd9ea359c(this.name);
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
        if (this.resolveListeners === NeoContainer_f2b0852b098cf0edd9ea359c.__neoNoListeners)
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
        if (token === "IMiddleware_585deb68") {
            const __neoMulti = new Error('NEO_MULTI_REQUIRES_RESOLVE_ALL: [' + this.name + '] use resolveAll');
            __neoMulti.code = 'NEO_MULTI_REQUIRES_RESOLVE_ALL';
            throw __neoMulti;
        }
        if (token === Pipeline)
            return this.$a();
        const __neoPrimary = NeoContainer_f2b0852b098cf0edd9ea359c.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_f2b0852b098cf0edd9ea359c(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
        {
            let __neoLate;
            try {
                const __neoG = this._neoTake(__neoK = Pipeline, __neoSeen);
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
                const __neoG = this._neoTake(__neoK = "sources/new-api-factories/factories.ts:5475#0", __neoSeen);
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
                const __neoG = this._neoTake(__neoK = "sources/new-api-factories/factories.ts:5604#1", __neoSeen);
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
    _neoLateEnd(__neoResult, __neoErrors, __neoLost, __neoKey) {
        if (!(__neoResult && typeof __neoResult.then === 'function'))
            return undefined;
        return Promise.resolve(__neoResult).then(undefined, (__neoDisposeError) => { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); });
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
        if (token === "IMiddleware_585deb68") {
            const __neoAll = [this.$u(), this.$v()];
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
export const allDependency = /* @__PURE__ */ new (NeoContainer_f2b0852b098cf0edd9ea359c.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_f2b0852b098cf0edd9ea359c))("FactoryAll");
// #endregion all-dependency
// #region combined
class ApiClientService {
    logger;
    http;
    baseUrl;
    pause;
    constructor(logger, http, baseUrl, pause) {
        this.logger = logger;
        this.http = http;
        this.baseUrl = baseUrl;
        this.pause = pause;
    }
    describe() {
        return `${this.logger.kind} ${this.baseUrl} ${this.pause}`;
    }
}
const baseUrl = "PropertyToken:ApiClientService.baseUrl_d4c99443";
const pause = "PropertyToken:ApiClientService.pause_d61ea638";
class NeoServiceNotFoundError_2e75c69ff3637a623945b9de extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_2e75c69ff3637a623945b9de {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_2e75c69ff3637a623945b9de.__neoNoOverrides;
    resolveListeners = NeoContainer_2e75c69ff3637a623945b9de.__neoNoListeners;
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
        const userFactory = (context) => {
            const logger = context.resolve("ILogger_aa8ca248");
            return new HttpClient(logger, 'http://localhost');
        };
        const __neoLease = __neoSharedLease(NeoContainer_2e75c69ff3637a623945b9de.$O$g(), "IHttpClient", this, NeoContainer_2e75c69ff3637a623945b9de.$O$r, this._neoSignal);
        const __neoContext = __neoLease.context;
        const __neoExpire = __neoLease.expire;
        try {
            this.$a();
            const __neoResult = userFactory(__neoContext);
            __neoExpire();
            if (__neoResult instanceof Promise) {
                const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "IHttpClient" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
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
        const __neoStored = NeoContainer_2e75c69ff3637a623945b9de.$O$p;
        if (__neoStored !== undefined)
            return __neoStored;
        const __neoRows = [["ILogger_aa8ca248", "simple"]];
        const __neoPolicy = __neoSharedPolicyOf(__neoRows);
        if (__neoRows.every((__neoRow) => __neoRow[0] !== undefined))
            NeoContainer_2e75c69ff3637a623945b9de.$O$p = __neoPolicy;
        return __neoPolicy;
    }
    static $O$r(host, token, all) {
        if (all)
            return [];
        return host.$a();
    }
    $P() {
        const userFactory = () => 'http://localhost';
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiClientService.baseUrl" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    $Q() {
        const userFactory = () => 5000;
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "PropertyToken:ApiClientService.pause" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    // -- Accessors --
    $a() {
        let __neoValue = this.instances.get("ILogger_aa8ca248");
        if (__neoValue === undefined) {
            __neoValue = new ConsoleLogger();
            this.instances.set("ILogger_aa8ca248", __neoValue);
        }
        this.notifyResolve("ILogger_aa8ca248", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue;
        if (this.instances.has("IHttpClient_966e9872"))
            __neoValue = this.instances.get("IHttpClient_966e9872");
        else {
            __neoValue = this.$O();
            this.instances.set("IHttpClient_966e9872", __neoValue);
        }
        this.notifyResolve("IHttpClient_966e9872", __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue;
        if (this.instances.has("PropertyToken:ApiClientService.baseUrl_d4c99443"))
            __neoValue = this.instances.get("PropertyToken:ApiClientService.baseUrl_d4c99443");
        else {
            __neoValue = this.$P();
            this.instances.set("PropertyToken:ApiClientService.baseUrl_d4c99443", __neoValue);
        }
        this.notifyResolve("PropertyToken:ApiClientService.baseUrl_d4c99443", __neoValue);
        return __neoValue;
    }
    $d() {
        let __neoValue;
        if (this.instances.has("PropertyToken:ApiClientService.pause_d61ea638"))
            __neoValue = this.instances.get("PropertyToken:ApiClientService.pause_d61ea638");
        else {
            __neoValue = this.$Q();
            this.instances.set("PropertyToken:ApiClientService.pause_d61ea638", __neoValue);
        }
        this.notifyResolve("PropertyToken:ApiClientService.pause_d61ea638", __neoValue);
        return __neoValue;
    }
    $e() {
        let __neoValue = this.instances.get(ApiClientService);
        if (__neoValue === undefined) {
            __neoValue = new ApiClientService(this.$a(), this.$b(), this.$c(), this.$d());
            this.instances.set(ApiClientService, __neoValue);
        }
        this.notifyResolve(ApiClientService, __neoValue);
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
        return NeoContainer_2e75c69ff3637a623945b9de.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
    }
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_2e75c69ff3637a623945b9de.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["ApiClientService_de7fe1ea", ApiClientService];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_2e75c69ff3637a623945b9de.__neoKeys = __neoKeys;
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
        return new NeoContainer_2e75c69ff3637a623945b9de(this.name);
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
        if (this.resolveListeners === NeoContainer_2e75c69ff3637a623945b9de.__neoNoListeners)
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
        if (token === "ILogger_aa8ca248")
            return this.$a();
        if (token === "IHttpClient_966e9872")
            return this.$b();
        if (token === "PropertyToken:ApiClientService.baseUrl_d4c99443")
            return this.$c();
        if (token === "PropertyToken:ApiClientService.pause_d61ea638")
            return this.$d();
        if (token === ApiClientService)
            return this.$e();
        const __neoPrimary = NeoContainer_2e75c69ff3637a623945b9de.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_2e75c69ff3637a623945b9de(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "PropertyToken:ApiClientService.pause_d61ea638", __neoSeen);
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
        try {
            const __neoG = this._neoTake(__neoK = "PropertyToken:ApiClientService.baseUrl_d4c99443", __neoSeen);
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
        try {
            const __neoG = this._neoTake(__neoK = "IHttpClient_966e9872", __neoSeen);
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
export const combined = /* @__PURE__ */ new (NeoContainer_2e75c69ff3637a623945b9de.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_2e75c69ff3637a623945b9de))("AppContainer");
// #endregion combined
export async function run() {
    const first = transient.resolve("IRequest_ecb172c8").id;
    const second = transient.resolve("IRequest_ecb172c8").id;
    const typed = typedFactory.resolve("ILoggedConfig_86c11ace");
    const result = {
        arrow: arrow.resolve("IConfig_819caac2").apiUrl,
        withDependencies: withDependencies.resolve("IHttpClient_966e9872").describe(),
        namedFunction: namedFunction.resolve("IDatabase_68edc6bd").status(),
        existingInstance: existingInstance.resolve(SomeConcreteClass).label,
        properties: properties.resolve(ApiService).describe(),
        transient: [first, second],
        typedFactory: `${typed.apiUrl} logs through ${typed.logger.kind}`,
        allDependency: allDependency.resolve(Pipeline).names(),
        combined: combined.resolve(ApiClientService).describe(),
    };
    for (const container of [arrow, withDependencies, namedFunction, existingInstance, properties, transient, typedFactory, allDependency, combined]) {
        await container.destroy();
    }
    return result;
}
