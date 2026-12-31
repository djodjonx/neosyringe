var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import 'reflect-metadata';
import { container as legacyContainer, injectable } from 'tsyringe';
import { declareContainerTokens } from '@djodjonx/neosyringe';
// #region legacy
// Your existing tsyringe setup stays as it is.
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
let AuthService = class AuthService {
    validateToken(token) {
        return token === 'valid-token';
    }
};
AuthService = __decorate([
    injectable()
], AuthService);
let LegacyUserRepository = class LegacyUserRepository {
    findById(id) {
        return { id, name: 'John' };
    }
};
LegacyUserRepository = __decorate([
    injectable()
], LegacyUserRepository);
legacyContainer.registerSingleton(AuthService);
legacyContainer.registerSingleton(LegacyUserRepository);
// #endregion legacy
// #region declare
// Say which classes tsyringe provides. The build checks `resolve(AuthService)` against this list.
const legacy = declareContainerTokens(legacyContainer);
class ConsoleLogger {
    log(message) {
        return `console: ${message}`;
    }
}
class UserService {
    repo;
    logger;
    auth;
    constructor(repo, // an interface: the factory below reads it from tsyringe
    logger, auth) {
        this.repo = repo;
        this.logger = logger;
        this.auth = auth;
    }
    greet(id) {
        return this.logger.log(`hello ${this.repo.findById(id).name}`);
    }
}
class NeoServiceNotFoundError_db8e1b8f7f6987fcc3582ded extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_db8e1b8f7f6987fcc3582ded {
    legacy;
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoNoOverrides;
    resolveListeners = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoNoListeners;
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
        const userFactory = () => legacyContainer.resolve(LegacyUserRepository);
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "UserRepository" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has("UserRepository_d5e87a45"))
            __neoValue = this.instances.get("UserRepository_d5e87a45");
        else {
            __neoValue = this.$O();
            this.instances.set("UserRepository_d5e87a45", __neoValue);
        }
        this.notifyResolve("UserRepository_d5e87a45", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue = this.instances.get("Logger_f435351c");
        if (__neoValue === undefined) {
            __neoValue = new ConsoleLogger();
            this.instances.set("Logger_f435351c", __neoValue);
        }
        this.notifyResolve("Logger_f435351c", __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue = this.instances.get(UserService);
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg2 = this._neoCtorArg(AuthService); const __neoBuilt = new UserService(this.$a(), this.$b(), __neoArg2); if (__neoBuilt === __neoArg2)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set(UserService, __neoValue);
        }
        this.notifyResolve(UserService, __neoValue);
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
        return NeoContainer_db8e1b8f7f6987fcc3582ded.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
    }
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["UserService_d95d4d9c", UserService, "AuthService_3e42965d", AuthService, "LegacyUserRepository_af5d7189", LegacyUserRepository];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_db8e1b8f7f6987fcc3582ded.__neoKeys = __neoKeys;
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
        return new NeoContainer_db8e1b8f7f6987fcc3582ded(this.legacy, this.name);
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
        if (this.resolveListeners === NeoContainer_db8e1b8f7f6987fcc3582ded.__neoNoListeners)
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
        this._assertParents();
        if (token === "UserRepository_d5e87a45")
            return this.$a();
        if (token === "Logger_f435351c")
            return this.$b();
        if (token === UserService)
            return this.$c();
        const __neoPrimary = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoKey(token);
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
        throw new NeoServiceNotFoundError_db8e1b8f7f6987fcc3582ded(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "UserRepository_d5e87a45", __neoSeen);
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
    _neoCtorArg(token) {
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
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
        throw new NeoServiceNotFoundError_db8e1b8f7f6987fcc3582ded(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
    _resolveAllInternal(token) {
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        this._assertParents();
        const __neoPrimary = NeoContainer_db8e1b8f7f6987fcc3582ded.__neoKey(token);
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
export const appContainer = /* @__PURE__ */ new (NeoContainer_db8e1b8f7f6987fcc3582ded.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_db8e1b8f7f6987fcc3582ded))([legacy], "AppContainer");
// #endregion bridge
// #region run
const auth = appContainer.resolve(AuthService); // the tsyringe instance
auth.validateToken('valid-token'); // true
const userService = appContainer.resolve(UserService);
userService.greet('1'); // 'console: hello John'
// #endregion run
export function run() {
    return {
        validToken: appContainer.resolve(AuthService).validateToken('valid-token'),
        wrongToken: appContainer.resolve(AuthService).validateToken('wrong-token'),
        sameInstance: appContainer.resolve(AuthService) === legacyContainer.resolve(AuthService),
        sameInService: appContainer.resolve(UserService).auth === legacyContainer.resolve(AuthService),
        greeting: appContainer.resolve(UserService).greet('1'),
    };
}
