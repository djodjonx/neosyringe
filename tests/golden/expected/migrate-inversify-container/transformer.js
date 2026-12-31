var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import 'reflect-metadata';
import { Container, injectable } from 'inversify';
import { declareContainerTokens } from '@djodjonx/neosyringe';
// #region legacy
// Your existing InversifyJS setup stays as it is.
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
let DatabaseConnection = class DatabaseConnection {
    query(sql) {
        return [`rows for ${sql}`];
    }
};
DatabaseConnection = __decorate([
    injectable()
], DatabaseConnection);
const inversifyContainer = new Container();
inversifyContainer.bind(DatabaseConnection).toSelf().inSingletonScope();
// #endregion legacy
// #region declare
// NeoSyringe calls resolve(token) and InversifyJS reads with get(token): wrap it once.
const legacy = declareContainerTokens({ resolve: (token) => inversifyContainer.get(token) });
class HealthService {
    connection;
    constructor(connection) {
        this.connection = connection;
    } // a declared class: the InversifyJS instance itself
}
class ReportService {
    db;
    constructor(db) {
        this.db = db;
    } // an interface: the factory below reads it from InversifyJS
    render(table) {
        return this.db.query(`select * from ${table}`).join(', ');
    }
}
class NeoServiceNotFoundError_ff7ea28a380c35735ed9def8 extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_ff7ea28a380c35735ed9def8 {
    legacy;
    name;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_ff7ea28a380c35735ed9def8.__neoNoOverrides;
    resolveListeners = NeoContainer_ff7ea28a380c35735ed9def8.__neoNoListeners;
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
        const userFactory = () => inversifyContainer.get(DatabaseConnection);
        const __neoResult = userFactory();
        if (__neoResult instanceof Promise) {
            const __neoRefused = new Error('NEO_FACTORY_RETURNED_PROMISE: factory ' + "Database" + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>');
            __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
            throw __neoRefused;
        }
        return __neoResult;
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has("Database_1e174632"))
            __neoValue = this.instances.get("Database_1e174632");
        else {
            __neoValue = this.$O();
            this.instances.set("Database_1e174632", __neoValue);
        }
        this.notifyResolve("Database_1e174632", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue = this.instances.get(ReportService);
        if (__neoValue === undefined) {
            __neoValue = new ReportService(this.$a());
            this.instances.set(ReportService, __neoValue);
        }
        this.notifyResolve(ReportService, __neoValue);
        return __neoValue;
    }
    $c() {
        let __neoValue = this.instances.get(HealthService);
        if (__neoValue === undefined) {
            __neoValue = (() => { const __neoArg0 = this._neoCtorArg(DatabaseConnection); const __neoBuilt = new HealthService(__neoArg0); if (__neoBuilt === __neoArg0)
                this._neoBorrow(__neoBuilt); return __neoBuilt; })();
            this.instances.set(HealthService, __neoValue);
        }
        this.notifyResolve(HealthService, __neoValue);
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
        return NeoContainer_ff7ea28a380c35735ed9def8.__neoIdleSignal ??= __neoNative !== undefined ? new __neoNative().signal : { aborted: false, addEventListener() { }, removeEventListener() { } };
    }
    static __neoKeys;
    static __neoKey(token) {
        let __neoKeys = NeoContainer_ff7ea28a380c35735ed9def8.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["ReportService_fc791a98", ReportService, "HealthService_c0a9da32", HealthService, "DatabaseConnection_8697d2ae", DatabaseConnection];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_ff7ea28a380c35735ed9def8.__neoKeys = __neoKeys;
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
        return new NeoContainer_ff7ea28a380c35735ed9def8(this.legacy, this.name);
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
        if (this.resolveListeners === NeoContainer_ff7ea28a380c35735ed9def8.__neoNoListeners)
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
        if (token === "Database_1e174632")
            return this.$a();
        if (token === ReportService)
            return this.$b();
        if (token === HealthService)
            return this.$c();
        const __neoPrimary = NeoContainer_ff7ea28a380c35735ed9def8.__neoKey(token);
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
        throw new NeoServiceNotFoundError_ff7ea28a380c35735ed9def8(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
            const __neoG = this._neoTake(__neoK = "Database_1e174632", __neoSeen);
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
        throw new NeoServiceNotFoundError_ff7ea28a380c35735ed9def8(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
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
        const __neoPrimary = NeoContainer_ff7ea28a380c35735ed9def8.__neoKey(token);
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
export const container = /* @__PURE__ */ new (NeoContainer_ff7ea28a380c35735ed9def8.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_ff7ea28a380c35735ed9def8))([legacy], "ReportingApp");
// #endregion bridge
// #region run
const connection = container.resolve(DatabaseConnection); // the InversifyJS instance
connection.query('orders'); // ['rows for orders']
container.resolve(ReportService).render('orders'); // 'rows for select * from orders'
// #endregion run
export function run() {
    return {
        sameInstance: container.resolve(DatabaseConnection) === inversifyContainer.get(DatabaseConnection),
        sameInService: container.resolve(HealthService).connection === inversifyContainer.get(DatabaseConnection),
        rows: container.resolve(DatabaseConnection).query('orders'),
        report: container.resolve(ReportService).render('orders'),
    };
}
