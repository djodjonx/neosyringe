import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region container
// -- Shared helpers --
function __neoSharedFormatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
  }
function __neoSharedInstallAsyncDispose<T extends new (...args: never[]) => { destroy: () => Promise<void> }>(ctor: T): T {
  const key = (Symbol as SymbolConstructor & { asyncDispose?: symbol }).asyncDispose;
  if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
    Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value(this: { destroy: () => Promise<void> }): Promise<void> { return this.destroy(); } });
  }
  return ctor;
}

interface Request {
  id: string;
  tenant: string;
}

class Handler {
  constructor(readonly request: Request) {}

  describe(): string {
    return `${this.request.tenant}/${this.request.id}`;
  }
}

const request = "Request_4d796954";

// `scopeInputs` declares what each scope receives. The builder is then a model: it makes scopes, it does not resolve.




type __NeoToken_4fd5cf75c69d7b9df3eabc1c<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_4fd5cf75c69d7b9df3eabc1c<T extends readonly __NeoToken_4fd5cf75c69d7b9df3eabc1c<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_4fd5cf75c69d7b9df3eabc1c<infer V> ? V : never;
};
type __NeoOverrideEntry_4fd5cf75c69d7b9df3eabc1c = readonly [__NeoToken_4fd5cf75c69d7b9df3eabc1c<unknown>, () => unknown];
type __NeoOverrideInvalid_4fd5cf75c69d7b9df3eabc1c<E> = E extends __NeoOverrideEntry_4fd5cf75c69d7b9df3eabc1c
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_4fd5cf75c69d7b9df3eabc1c<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_4fd5cf75c69d7b9df3eabc1c<E extends readonly __NeoOverrideEntry_4fd5cf75c69d7b9df3eabc1c[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_4fd5cf75c69d7b9df3eabc1c<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_4fd5cf75c69d7b9df3eabc1c extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_4fd5cf75c69d7b9df3eabc1c {
  static __neoInstalled?: typeof NeoContainer_4fd5cf75c69d7b9df3eabc1c;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = undefined;
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  
  private $O(): unknown {
    return this._readInput(0);
  }

  // -- Accessors --
  
  private $a(): unknown {
    let __neoValue: unknown;
    if (this.instances.has("Request_4d796954")) __neoValue = this.instances.get("Request_4d796954");
    else {
      __neoValue = this.$O();
      this.instances.set("Request_4d796954", __neoValue); this._neoBorrow(__neoValue);
    }
    this.notifyResolve("Request_4d796954", __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof Handler> {
    let __neoValue: InstanceType<typeof Handler> = this.instances.get(Handler) as InstanceType<typeof Handler>;
    if (__neoValue === undefined) {
      __neoValue = new Handler(this.$a() as ConstructorParameters<typeof Handler>[0]);
      this.instances.set(Handler, __neoValue);
    }
    this.notifyResolve(Handler, __neoValue);
    return __neoValue;
  }

  constructor(
    private name: string = 'NeoContainer',
    private _inputs?: ReadonlyMap<number, unknown>
  ) {
    this._scope = _inputs !== undefined;
  }

  private readonly _scope: boolean;

  private static readonly _inputPlan = NeoContainer_4fd5cf75c69d7b9df3eabc1c._createInputPlan([{ token: "Request_4d796954", slot: 0 }]);

  private static _createInputPlan(schema: readonly { readonly token: string; readonly slot: number }[]) {
    const slots = new Map<string, number>(schema.map((rule) => [rule.token, rule.slot]));
    return {
      names: schema.map((rule) => __neoSharedFormatToken(rule.token)).join(', '),
      bind(options: unknown, fail: (code: string, detail: string) => Error): ReadonlyMap<number, unknown> {
        let list: unknown = [];
        if (options !== undefined) {
          if (typeof options !== 'object' || options === null) throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
          list = Reflect.get(options, 'values') ?? [];
        }
        if (!Array.isArray(list)) throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
        const entries: (readonly [unknown, unknown])[] = [];
        for (const entry of [...list]) {
          if (typeof entry !== 'object' || entry === null) throw fail('NEO_SCOPE_INPUTS_INVALID', 'createScope() needs { values: [{ token, useValue }] }');
          entries.push([Reflect.get(entry, 'token'), Reflect.get(entry, 'useValue')]);
        }
        const values = new Map<number, unknown>();
        for (const [token, value] of entries) {
          const slot = typeof token === 'string' ? slots.get(token) : undefined;
          if (slot === undefined) throw fail('NEO_SCOPE_INPUT_UNKNOWN', "scope input '" + __neoSharedFormatToken(token) + "' is not declared");
          if (values.has(slot)) throw fail('NEO_SCOPE_INPUT_DUPLICATE', "scope input '" + __neoSharedFormatToken(token) + "' is given twice");
          values.set(slot, value);
        }
        const missing = schema.filter((rule) => !values.has(rule.slot)).map((rule) => __neoSharedFormatToken(rule.token));
        if (missing.length > 0) throw fail('NEO_SCOPE_INPUT_MISSING', 'scope inputs missing: ' + missing.join(', '));
        return values;
      },
    };
  }

  private _unbound(operation: string): Error {
    return this._neoFail('NEO_SCOPE_INPUTS_UNBOUND', operation + ' needs scope inputs: ' + NeoContainer_4fd5cf75c69d7b9df3eabc1c._inputPlan.names + '; call createScope({ values })');
  }

  private _assertBound(operation: string): void {
    if (!this._scope) throw this._unbound(operation);
  }

  private _readInput(slot: number): unknown {
    return this._inputs?.get(slot);
  }

  private _touchClosed(mark: boolean): boolean {
    if (mark) this._closed = true;
    return this._closed;
  }
  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Handler_8e1f7502", Handler];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (!this._scope) return Promise.reject(this._unbound('initialize()'));
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(options: { readonly values: readonly { readonly token: unknown; readonly useValue: unknown }[] }): NeoContainer_4fd5cf75c69d7b9df3eabc1c {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    const __neoValues = NeoContainer_4fd5cf75c69d7b9df3eabc1c._inputPlan.bind(options, (code, detail) => this._neoFail(code, detail));
    return new NeoContainer_4fd5cf75c69d7b9df3eabc1c(this.name, __neoValues);
  }

  public override<T>(token: __NeoToken_4fd5cf75c69d7b9df3eabc1c<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_4fd5cf75c69d7b9df3eabc1c<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_4fd5cf75c69d7b9df3eabc1c<E>): Promise<void>;
  public overrideMany(_entries: unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public clearOverrides(): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  /**
   * Subscribes to container events — currently only 'resolve', fired with the
   * token and the resolved instance every time resolve() succeeds (whether
   * served from cache, freshly created, an override, or a parent/legacy
   * container). Returns an unsubscribe function. A listener that throws is
   * caught and ignored.
   */
  public on<K>(event: 'resolve', listener: (token: K, instance: unknown) => void): () => void;
  public on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void {
    if (this.resolveListeners === NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoNoListeners) this.resolveListeners = new Set();
    this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
    if (this.resolveListeners.size === 0) return;
    for (const listener of this.resolveListeners) {
      try {
        listener(token, instance);
      } catch {
        // A listener's own bug must never break the resolution it's observing.
      }
    }
  }

  public resolve<T>(token: __NeoToken_4fd5cf75c69d7b9df3eabc1c<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._assertBound('resolve()');
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === "Request_4d796954") return this.$a();
    if (token === Handler) return this.$b();
    const __neoPrimary = NeoContainer_4fd5cf75c69d7b9df3eabc1c.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_4fd5cf75c69d7b9df3eabc1c(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public destroy(): Promise<void> {
    const __neoWork = this._destroyScope();
    const __neoRelease = (): void => {
      if (!this._touchClosed(false)) return;
      for (const __neoValue of this._inputs?.values() ?? []) this._borrowed?.delete(__neoValue);
      this._inputs = undefined;
    };
    void __neoWork.then(__neoRelease, __neoRelease);
    return __neoWork;
  }

  private _destroyScope(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    return Promise.resolve();
  }

  public resolveAll<T>(token: __NeoToken_4fd5cf75c69d7b9df3eabc1c<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._assertBound('resolveAll()');
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_4fd5cf75c69d7b9df3eabc1c<unknown>[]>(tokens: T): __NeoValues_4fd5cf75c69d7b9df3eabc1c<T>;
  public resolveMany(tokens: readonly __NeoToken_4fd5cf75c69d7b9df3eabc1c<unknown>[]): unknown[] {
    this._assertBound('resolveMany()');
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    return [];
  }

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_4fd5cf75c69d7b9df3eabc1cAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_4fd5cf75c69d7b9df3eabc1c extends NeoContainer_4fd5cf75c69d7b9df3eabc1cAsyncDisposal {}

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
  const read: Request = first.resolve(request);
  await first.destroy();
  await second.destroy();
  await requests.destroy();
  return { first: a.describe(), second: b.describe(), isolated: a !== b, stable, tenant: read.tenant };
}
