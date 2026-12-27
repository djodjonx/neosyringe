import { ConsoleLogger, InMemoryEventBus } from '../infrastructure/services';
import { RequestContext, OperationTracker } from '../shared-kernel/services';
import { UserService } from '../domain/user/services';
import { InMemoryUserRepository } from '../infrastructure/repositories';
import { ProductService } from '../domain/product/services';
import { InMemoryProductRepository } from '../infrastructure/repositories';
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
export const TOKENS = {
    IRequestContext: "IRequestContext_db6325a4",
    IOperationTracker: "IOperationTracker_a427de83",
};
class NeoServiceNotFoundError_0787056126fe12d103db8114 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_0787056126fe12d103db8114 {
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_0787056126fe12d103db8114.__neoNoOverrides;
    resolveListeners = NeoContainer_0787056126fe12d103db8114.__neoNoListeners;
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
        let __neoValue = this.instances.get("ILogger_a9a566b9");
        if (__neoValue === undefined) {
            __neoValue = new ConsoleLogger();
            this.instances.set("ILogger_a9a566b9", __neoValue);
        }
        this.notifyResolve("ILogger_a9a566b9", __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue = this.instances.get("IEventBus_9a36c1c1");
        if (__neoValue === undefined) {
            __neoValue = new InMemoryEventBus(this.$a());
            this.instances.set("IEventBus_9a36c1c1", __neoValue);
        }
        this.notifyResolve("IEventBus_9a36c1c1", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue = this.instances.get("IUserRepository_d853f2dc");
        if (__neoValue === undefined) {
            __neoValue = new InMemoryUserRepository();
            this.instances.set("IUserRepository_d853f2dc", __neoValue);
        }
        this.notifyResolve("IUserRepository_d853f2dc", __neoValue);
        return __neoValue;
    }
    $e() {
        let __neoValue = this.instances.get(UserService);
        if (__neoValue === undefined) {
            __neoValue = new UserService(this.$b(), this.$a(), this.$c());
            this.instances.set(UserService, __neoValue);
        }
        this.notifyResolve(UserService, __neoValue);
        return __neoValue;
    }
    $d() {
        let __neoValue = this.instances.get("IProductRepository_ea157f44");
        if (__neoValue === undefined) {
            __neoValue = new InMemoryProductRepository();
            this.instances.set("IProductRepository_ea157f44", __neoValue);
        }
        this.notifyResolve("IProductRepository_ea157f44", __neoValue);
        return __neoValue;
    }
    $f() {
        let __neoValue = this.instances.get(ProductService);
        if (__neoValue === undefined) {
            __neoValue = new ProductService(this.$d(), this.$a());
            this.instances.set(ProductService, __neoValue);
        }
        this.notifyResolve(ProductService, __neoValue);
        return __neoValue;
    }
    $g() {
        const __neoValue = new RequestContext();
        this.notifyResolve("IRequestContext_db6325a4", __neoValue);
        return __neoValue;
    }
    $h() {
        const __neoValue = new OperationTracker(this.$a());
        this.notifyResolve("IOperationTracker_a427de83", __neoValue);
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
        let __neoKeys = NeoContainer_0787056126fe12d103db8114.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["UserService_93edaaa2", UserService, "ProductService_8a6f4717", ProductService];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_0787056126fe12d103db8114.__neoKeys = __neoKeys;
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
        return new NeoContainer_0787056126fe12d103db8114(this.name);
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
        if (this.resolveListeners === NeoContainer_0787056126fe12d103db8114.__neoNoListeners)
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
        if (token === "ILogger_a9a566b9")
            return this.$a();
        if (token === "IEventBus_9a36c1c1")
            return this.$c();
        if (token === "IUserRepository_d853f2dc")
            return this.$b();
        if (token === UserService)
            return this.$e();
        if (token === "IProductRepository_ea157f44")
            return this.$d();
        if (token === ProductService)
            return this.$f();
        if (token === "IRequestContext_db6325a4")
            return this.$g();
        if (token === "IOperationTracker_a427de83")
            return this.$h();
        const __neoPrimary = NeoContainer_0787056126fe12d103db8114.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_0787056126fe12d103db8114(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
export const appContainer = /* @__PURE__ */ new (NeoContainer_0787056126fe12d103db8114.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_0787056126fe12d103db8114))("AppContainer");
// #endregion container
