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
const closed = [];
class Connection {
    name = 'connection';
    dispose() {
        closed.push(this.name);
    }
}
class Repo {
    connection;
    name = 'repo';
    constructor(connection) {
        this.connection = connection;
    }
    async dispose() {
        closed.push(this.name);
    }
}
class NeoServiceNotFoundError_a62cf012b42c0eeb4214296a extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_a62cf012b42c0eeb4214296a {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_a62cf012b42c0eeb4214296a.__neoNoOverrides;
    resolveListeners = NeoContainer_a62cf012b42c0eeb4214296a.__neoNoListeners;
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
        let __neoValue = this.instances.get(Connection);
        if (__neoValue === undefined) {
            __neoValue = new Connection();
            this.instances.set(Connection, __neoValue);
        }
        this.notifyResolve(Connection, __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue = this.instances.get(Repo);
        if (__neoValue === undefined) {
            __neoValue = new Repo(this.$a());
            this.instances.set(Repo, __neoValue);
        }
        this.notifyResolve(Repo, __neoValue);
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
        let __neoKeys = NeoContainer_a62cf012b42c0eeb4214296a.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["Connection_abdfd893", Connection, "Repo_424e4058", Repo];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_a62cf012b42c0eeb4214296a.__neoKeys = __neoKeys;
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
        return new NeoContainer_a62cf012b42c0eeb4214296a(this.name);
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
        if (this.resolveListeners === NeoContainer_a62cf012b42c0eeb4214296a.__neoNoListeners)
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
        if (token === Connection)
            return this.$a();
        if (token === Repo)
            return this.$b();
        const __neoPrimary = NeoContainer_a62cf012b42c0eeb4214296a.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_a62cf012b42c0eeb4214296a(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
                const __neoG = this._neoTake(__neoK = Repo, __neoSeen);
                if (__neoG !== __neoSeen) {
                    const __neoInst = __neoG;
                    const __neoResult = __neoInst.dispose();
                    __neoLate = this._neoLateEnd(__neoResult, __neoErrors, __neoLost, __neoK);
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
                const __neoG = this._neoTake(__neoK = Connection, __neoSeen);
                if (__neoG !== __neoSeen) {
                    const __neoInst = __neoG;
                    const __neoResult = __neoInst.dispose();
                    __neoLate = this._neoLateEnd(__neoResult, __neoErrors, __neoLost, __neoK);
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
export const container = /* @__PURE__ */ new (NeoContainer_a62cf012b42c0eeb4214296a.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_a62cf012b42c0eeb4214296a))("DisposalApp");
// #endregion container
// #region using
async function handle() {
    await using scope = container.createScope();
    scope.resolve(Repo);
} // `scope.destroy()` ran here: the repo closed, then the connection
// #endregion using
export async function run() {
    await handle();
    const afterUsing = [...closed];
    closed.length = 0;
    // #region destroy
    const scope = container.createScope();
    scope.resolve(Repo);
    await scope.destroy();
    const afterFirstDestroy = [...closed];
    await scope.destroy();
    // #endregion destroy
    await container.destroy();
    return { afterUsing, afterFirstDestroy, afterSecondDestroy: [...closed] };
}
