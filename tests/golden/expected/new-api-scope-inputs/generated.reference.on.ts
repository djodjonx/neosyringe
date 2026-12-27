
import * as Import_0 from '../../sources/new-api-scope-inputs/scope-inputs.ts';


type __NeoToken<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues<T extends readonly __NeoToken<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken<infer V> ? V : never;
};
type __NeoOverrideEntry = readonly [__NeoToken<unknown>, () => unknown];
type __NeoOverrideInvalid<E> = E extends __NeoOverrideEntry
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard<E extends readonly __NeoOverrideEntry[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

function NeoContainerInstallAsyncDispose<T extends new (...args: never[]) => { destroy: () => Promise<void> }>(ctor: T): T {
  const key = (Symbol as SymbolConstructor & { asyncDispose?: symbol }).asyncDispose;
  if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
    Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value(this: { destroy: () => Promise<void> }): Promise<void> { return this.destroy(); } });
  }
  return ctor;
}

// -- Container --
class NeoContainer {
  static __neoInstalled?: typeof NeoContainer;
  private instances = new Map<unknown, unknown>();
  private overrides = new Map<unknown, () => unknown>();
  private resolveListeners = new Set<(token: unknown, instance: unknown) => void>();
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
  
  private create_Request_4d796954(): unknown {
    return this._readInput(0);
  }
  
  private create_Handler_8e1f7502(): InstanceType<typeof Import_0.Handler> {
    return new Import_0.Handler(this.resolve("Request_4d796954") as ConstructorParameters<typeof Import_0.Handler>[0]);
  }

  constructor(
    private name: string = 'NeoContainer',
    private _inputs?: ReadonlyMap<number, unknown>
  ) {
    this._scope = _inputs !== undefined;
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
    let __neoKeys = NeoContainer.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Handler_8e1f7502", Import_0.Handler];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  private readonly _scope: boolean;

  private static readonly _inputPlan = NeoContainer._createInputPlan([{ token: "Request_4d796954", slot: 0 }]);

  private static _createInputPlan(schema: readonly { readonly token: string; readonly slot: number }[]) {
    const slots = new Map<string, number>(schema.map((rule) => [rule.token, rule.slot]));
    return {
      names: schema.map((rule) => NeoContainer.formatToken(rule.token)).join(', '),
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
          if (slot === undefined) throw fail('NEO_SCOPE_INPUT_UNKNOWN', "scope input '" + NeoContainer.formatToken(token) + "' is not declared");
          if (values.has(slot)) throw fail('NEO_SCOPE_INPUT_DUPLICATE', "scope input '" + NeoContainer.formatToken(token) + "' is given twice");
          values.set(slot, value);
        }
        const missing = schema.filter((rule) => !values.has(rule.slot)).map((rule) => NeoContainer.formatToken(rule.token));
        if (missing.length > 0) throw fail('NEO_SCOPE_INPUT_MISSING', 'scope inputs missing: ' + missing.join(', '));
        return values;
      },
    };
  }

  private _unbound(operation: string): Error {
    return this._neoFail('NEO_SCOPE_INPUTS_UNBOUND', operation + ' needs scope inputs: ' + NeoContainer._inputPlan.names + '; call createScope({ values })');
  }

  private _assertBound(operation: string): void {
    if (!this._scope) throw this._unbound(operation);
  }

  private _readInput(slot: number): unknown {
    return this._inputs?.get(slot);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (!this._scope) return Promise.reject(this._unbound('initialize()'));
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(options: { readonly values: readonly { readonly token: unknown; readonly useValue: unknown }[] }): NeoContainer {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    const __neoValues = NeoContainer._inputPlan.bind(options, (code, detail) => this._neoFail(code, detail));
    return new NeoContainer(this.name, __neoValues);
  }

  public override<T>(token: __NeoToken<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard<E>): Promise<void>;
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
   * caught and ignored — a bug in an observability hook must never break the
   * actual resolution it's observing.
   */
  public on<K>(event: 'resolve', listener: (token: K, instance: unknown) => void): () => void;
  public on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void {
    this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
    for (const listener of this.resolveListeners) {
      try {
        listener(token, instance);
      } catch {
        // A listener's own bug must never break the resolution it's observing.
      }
    }
  }

  public resolve<T>(token: __NeoToken<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    this._assertBound('resolve()');
    
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    // 0. An overridden token always wins, even over a cached real instance.
    if (this.overrides.has(token)) {
      if (!this.instances.has(token)) {
        const __neoMock = this.overrides.get(token)!();
        this.instances.set(token, __neoMock);
        this._neoBorrow(__neoMock);
      }
      const overridden = this.instances.get(token);
      this.notifyResolve(token, overridden);
      return overridden;
    }

    // 1. Try to resolve locally (or create if singleton)
    const result = this.resolveLocal(token);
    // A stored undefined is a value. A missing token still falls through.
    if (result !== undefined || this.instances.has(token)) {
      this.notifyResolve(token, result);
      return result;
    }
    const __neoPrimary = NeoContainer.__neoKey(token);
    if (__neoPrimary !== undefined) return this.resolve(__neoPrimary);

    throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);
  }

  /**
   * Formats a token for error messages: a class token becomes its declared
   * name (not its entire stringified source), and a string token has its
   * trailing content-hash suffix stripped (not the raw hashed id).
   */
  private static formatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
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

  public resolveAll<T>(token: __NeoToken<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    this._assertBound('resolveAll()');
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    return [];
  }

  public resolveMany<const T extends readonly __NeoToken<unknown>[]>(tokens: T): __NeoValues<T>;
  public resolveMany(tokens: readonly __NeoToken<unknown>[]): unknown[] {
    this._assertBound('resolveMany()');
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private resolveLocal(token: unknown): unknown {
    if (token === "Request_4d796954") { 
            if (!this.instances.has("Request_4d796954")) {
                const instance = this.create_Request_4d796954();
                this.instances.set("Request_4d796954", instance); this._neoBorrow(instance);
                return instance;
            }
            return this.instances.get("Request_4d796954");
           }
    if (token === Import_0.Handler) { 
            if (!this.instances.has(Import_0.Handler)) {
                const instance = this.create_Handler_8e1f7502();
                this.instances.set(Import_0.Handler, instance);
                return instance;
            }
            return this.instances.get(Import_0.Handler);
           }
    return undefined;
  }

  // For debugging/inspection — token IDs are stripped by DCE in production
  public get _graph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return ["Request_4d796954","Handler_8e1f7502"];
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return [{"token":"Request_4d796954","dependencies":[]},{"token":"Handler_8e1f7502","dependencies":["Request_4d796954"]}];
  }
}
type NeoContainerAsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer extends NeoContainerAsyncDisposal {}

// -- Container Instance --
export const requests = /* @__PURE__ */ new (NeoContainer.__neoInstalled ??= NeoContainerInstallAsyncDispose(NeoContainer))("ScopeInputsApp");
