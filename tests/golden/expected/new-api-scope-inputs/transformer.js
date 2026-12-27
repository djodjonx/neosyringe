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
class Handler {
    request;
    constructor(request) {
        this.request = request;
    }
    describe() {
        return `${this.request.tenant}/${this.request.id}`;
    }
}
const request = "Request_4d796954";
class NeoServiceNotFoundError_4fd5cf75c69d7b9df3eabc1c extends Error {
    constructor(msg) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}
// -- Container --
class NeoContainer_4fd5cf75c69d7b9df3eabc1c {
    name;
    _inputs;
    static __neoInstalled;
    instances = new Map();
    static __neoNoListeners = new Set();
    static __neoNoOverrides = new Map();
    overrides = NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoNoOverrides;
    resolveListeners = NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoNoListeners;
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
        return this._readInput(0);
    }
    // -- Accessors --
    $a() {
        let __neoValue;
        if (this.instances.has("Request_4d796954"))
            __neoValue = this.instances.get("Request_4d796954");
        else {
            __neoValue = this.$O();
            this.instances.set("Request_4d796954", __neoValue);
            this._neoBorrow(__neoValue);
        }
        this.notifyResolve("Request_4d796954", __neoValue);
        return __neoValue;
    }
    $b() {
        let __neoValue = this.instances.get(Handler);
        if (__neoValue === undefined) {
            __neoValue = new Handler(this.$a());
            this.instances.set(Handler, __neoValue);
        }
        this.notifyResolve(Handler, __neoValue);
        return __neoValue;
    }
    constructor(name = 'NeoContainer', _inputs) {
        this.name = name;
        this._inputs = _inputs;
        this._scope = _inputs !== undefined;
    }
    _scope;
    static _inputPlan = NeoContainer_4fd5cf75c69d7b9df3eabc1c._createInputPlan([{ token: "Request_4d796954", slot: 0 }]);
    static _createInputPlan(schema) {
        const slots = new Map(schema.map((rule) => [rule.token, rule.slot]));
        return {
            names: schema.map((rule) => __neoSharedFormatToken(rule.token)).join(', '),
            bind(options, fail) {
                let list = [];
                if (options !== undefined) {
                    if (typeof options !== 'object' || options === null)
                        throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
                    list = Reflect.get(options, 'values') ?? [];
                }
                if (!Array.isArray(list))
                    throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
                const entries = [];
                for (const entry of [...list]) {
                    if (typeof entry !== 'object' || entry === null)
                        throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
                    entries.push([Reflect.get(entry, 'token'), Reflect.get(entry, 'useValue')]);
                }
                const values = new Map();
                for (const [token, value] of entries) {
                    const slot = typeof token === 'string' ? slots.get(token) : undefined;
                    if (slot === undefined)
                        throw fail('NEO_SCOPE_INPUT_UNKNOWN', "scope input '" + __neoSharedFormatToken(token) + "' is not declared");
                    if (values.has(slot))
                        throw fail('NEO_SCOPE_INPUT_DUPLICATE', "scope input '" + __neoSharedFormatToken(token) + "' is given twice");
                    values.set(slot, value);
                }
                const missing = schema.filter((rule) => !values.has(rule.slot)).map((rule) => __neoSharedFormatToken(rule.token));
                if (missing.length > 0)
                    throw fail('NEO_SCOPE_INPUT_MISSING', 'scope inputs missing: ' + missing.join(', '));
                return values;
            },
        };
    }
    _unbound(operation) {
        return this._neoFail('NEO_SCOPE_INPUTS_UNBOUND', operation + ' needs scope inputs: ' + NeoContainer_4fd5cf75c69d7b9df3eabc1c._inputPlan.names + '; call createScope({ values })');
    }
    _assertBound(operation) {
        if (!this._scope)
            throw this._unbound(operation);
    }
    _readInput(slot) {
        return this._inputs?.get(slot);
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
        let __neoKeys = NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoKeys;
        if (__neoKeys === undefined) {
            const __neoList = ["Handler_8e1f7502", Handler];
            __neoKeys = new Map();
            for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2)
                __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
            if (!__neoList.includes(undefined))
                NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoKeys = __neoKeys;
        }
        return __neoKeys.get(token);
    }
    initialize(options) {
        if (!this._scope)
            return Promise.reject(this._unbound('initialize()'));
        if (this._touchClosed(false))
            return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
        if (this._failure !== undefined)
            return Promise.reject(this._failure);
        if (options?.signal?.aborted)
            return Promise.reject(options.signal.reason);
        return Promise.resolve();
    }
    createScope(options) {
        if (this._failure !== undefined) {
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        }
        if (this._touchClosed(false)) {
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        }
        const __neoValues = NeoContainer_4fd5cf75c69d7b9df3eabc1c._inputPlan.bind(options, (code, detail) => this._neoFail(code, detail));
        return new NeoContainer_4fd5cf75c69d7b9df3eabc1c(this.name, __neoValues);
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
        if (this.resolveListeners === NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoNoListeners)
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
        this._assertBound('resolve()');
        return this._resolveInternal(token);
    }
    _resolveInternal(token) {
        if (this._failure !== undefined)
            throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
        if (this._touchClosed(false))
            throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
        if (token === "Request_4d796954")
            return this.$a();
        if (token === Handler)
            return this.$b();
        const __neoPrimary = NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoKey(token);
        if (__neoPrimary !== undefined)
            return this._resolveInternal(__neoPrimary);
        throw new NeoServiceNotFoundError_4fd5cf75c69d7b9df3eabc1c(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
    }
    destroy() {
        const __neoWork = this._destroyScope();
        const __neoRelease = () => {
            if (!this._touchClosed(false))
                return;
            for (const __neoValue of this._inputs?.values() ?? [])
                this._borrowed?.delete(__neoValue);
            this._inputs = undefined;
        };
        void __neoWork.then(__neoRelease, __neoRelease);
        return __neoWork;
    }
    _destroyScope() {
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
        this._assertBound('resolveAll()');
        return this._resolveAllInternal(token);
    }
    resolveMany(tokens) {
        this._assertBound('resolveMany()');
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
export const requests = /* @__PURE__ */ new (NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_4fd5cf75c69d7b9df3eabc1c))("ScopeInputsApp");
// #endregion container
export async function run() {
    // #region scopes
    // Each scope is given its value, checked against the token it names. No cast.
    const first = requests.createScope({ values: [{ token: request, useValue: { id: 'r1', tenant: 'acme' } }] });
    const second = requests.createScope({ values: [{ token: request, useValue: { id: 'r2', tenant: 'globex' } }] });
    const a = first.resolve(Handler);
    const b = second.resolve(Handler);
    // #endregion scopes
    const stable = first.resolve(Handler) === a;
    const read = first.resolve(request);
    await first.destroy();
    await second.destroy();
    await requests.destroy();
    return { first: a.describe(), second: b.describe(), isolated: a !== b, stable, tenant: read.tenant };
}
