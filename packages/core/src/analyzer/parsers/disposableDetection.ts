import type { ts } from '../shared/plainFacts';
import { declarationNodes } from '../shared/plainFacts';
import type { Syntax, Semantics, SymbolRef, TypeRef } from '../../compiler';
import { isKind } from '../shared/nodeKinds';
import { expressionOf } from './syntaxReaders';

export type ParsedRegistrationType = 'explicit' | 'autowire' | 'factory' | 'value' | 'alias';

/**
 * How a type releases itself. `symbolDisposer`: the disposer is the method keyed by `Symbol.asyncDispose` (async) or
 * `Symbol.dispose` (sync) and not a method named `dispose`, so the generated code must look it up at run time.
 */
export interface DisposableFlags {
  isDisposable: boolean;
  isAsyncDisposable: boolean;
  symbolDisposer?: boolean;
}

const NOT_DISPOSABLE: DisposableFlags = { isDisposable: false, isAsyncDisposable: false };

/** The key types of the protocols, as the program's own lib declares them. A lib without them has none. */
interface DisposalKeys {
  sync?: TypeRef;
  async?: TypeRef;
}

/** The global interfaces types inherit members from. A type answers such a member by name, and does not list it among its properties. */
const INHERITED_FROM: ReadonlySet<string> = new Set(['Object', 'Function', 'CallableFunction', 'NewableFunction']);

/** What the globals of a program say about disposal. */
interface DisposalGlobals {
  /** `null` without the disposable lib. */
  keys: DisposalKeys | null;
  /** True when one of `INHERITED_FROM` declares `dispose`. */
  inheritedDispose: boolean;
}

const DISPOSAL_GLOBALS = new WeakMap<Semantics, DisposalGlobals>();

/** How what a registration builds releases itself. */
export class DisposableDetector {
  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
  ) {}

  /**
   * Class symbols use the declared type. A transient factory uses the call return
   * type, then the token type. A singleton factory is left unset.
   */
  disposableFlagsFor(
    registrationType: ParsedRegistrationType,
    lifecycle: 'singleton' | 'transient',
    implementationSymbol: SymbolRef | undefined,
    providerNode: ts.Expression | undefined,
    tokenNode: ts.Expression,
  ): DisposableFlags {
    if (registrationType === 'factory') {
      if (lifecycle !== 'transient') return NOT_DISPOSABLE;
      return this.detectTransientFactoryDisposable(providerNode, tokenNode);
    }
    if (!implementationSymbol) return NOT_DISPOSABLE;
    return this.detectDisposable(implementationSymbol, tokenNode);
  }

  /** `dispose` on the factory's return type, otherwise on the token's service type. */
  private detectTransientFactoryDisposable(
    providerNode: ts.Expression | undefined,
    tokenNode: ts.Expression,
  ): DisposableFlags {
    if (providerNode) {
      const providerType = this.semantics.typeAt(providerNode);
      const signature = this.semantics.signaturesOf(providerType, 'call')[0];
      if (signature) {
        const flags = this.disposableFlags(this.semantics.returnTypeOf(signature), tokenNode);
        if (flags.isDisposable || flags.isAsyncDisposable) return flags;
      }
    }
    return this.disposableFlags(this.tokenServiceType(tokenNode), tokenNode);
  }

  /**
   * Class tokens use the instance type. Interface and property tokens use T
   * from `InterfaceToken<T>` / `PropertyToken<T>`.
   */
  private tokenServiceType(tokenNode: ts.Expression): TypeRef {
    const type = this.semantics.typeAt(tokenNode);
    const branded = this.brandedArgument(type);
    if (branded) return branded;
    const classSymbol = this.classSymbolOf(tokenNode);
    if (classSymbol) return this.declaredInstance(classSymbol);
    return type;
  }

  private declaredInstance(classSymbol: SymbolRef): TypeRef {
    return this.semantics.declaredTypeOf(classSymbol);
  }

  private brandedArgument(type: TypeRef): TypeRef | undefined {
    if (this.semantics.typeIs(type, 'any') || this.semantics.typeIs(type, 'unknown')) return undefined;
    const brand = this.semantics.propertyOf(type, '__brand');
    const argument = this.semantics.propertyOf(type, '__type');
    if (!brand || !argument) return undefined;
    const brandType = this.semantics.typeOfSymbol(brand);
    if (!this.semantics.typeIs(brandType, 'stringLiteral')) return undefined;
    const brandValue = this.semantics.literalValueOf(brandType);
    if (brandValue !== 'InterfaceToken' && brandValue !== 'PropertyToken') return undefined;
    return this.semantics.typeOfSymbol(argument);
  }

  private classSymbolOf(tokenNode: ts.Expression): SymbolRef | undefined {
    const atNode = this.semantics.symbolAt(tokenNode);
    const symbol = atNode && (this.semantics.symbolIs(atNode, 'alias'))
      ? this.semantics.aliasedSymbol(atNode)
      : atNode;
    if (symbol && (this.semantics.symbolIs(symbol, 'class'))) return symbol;
    return undefined;
  }

  /** Detects how a class symbol releases itself: `dispose()`, `[Symbol.asyncDispose]()` or `[Symbol.dispose]()`. */
  private detectDisposable(symbol: SymbolRef, location: ts.Node): DisposableFlags {
    if (this.semantics.symbolIs(symbol, 'alias')) {
      symbol = this.semantics.aliasedSymbol(symbol);
    }
    return this.disposableFlags(this.semantics.declaredTypeOf(symbol), location);
  }

  /**
   * One protocol per type, in the order the generated code tries them at run time: a callable `dispose` first, then
   * `[Symbol.asyncDispose]`, then `[Symbol.dispose]`. A `dispose` that is not callable gives way to the symbols.
   * `location` is any node of the program: it is where the lib's symbols are looked up.
   */
  private disposableFlags(type: TypeRef, location: ts.Node): DisposableFlags {
    if (this.semantics.typeIs(type, 'any') || this.semantics.typeIs(type, 'unknown')) return NOT_DISPOSABLE;
    // One read of the members for the two protocols.
    const properties = this.semantics.propertiesOf(type);
    return this.legacyDisposeFlags(type, properties, location) ?? this.symbolDisposeFlags(properties, location) ?? NOT_DISPOSABLE;
  }

  /** `dispose(): void` or `dispose(): Promise<...>`, or `undefined` when the type has no callable `dispose`. */
  private legacyDisposeFlags(type: TypeRef, properties: readonly SymbolRef[], location: ts.Node): DisposableFlags | undefined {
    const disposeMember = properties.find((property) => this.semantics.nameOf(property) === 'dispose')
      ?? (this.disposalGlobals(location).inheritedDispose ? this.semantics.propertyOf(type, 'dispose') : undefined);
    if (!disposeMember) return undefined;
    const signature = this.semantics.signaturesOf(this.semantics.typeOfSymbol(disposeMember), 'call')[0];
    if (!signature) return undefined;
    const returnType = this.semantics.returnTypeOf(signature);
    const isAsync = this.semantics.typeText(returnType).startsWith('Promise');
    return { isDisposable: !isAsync, isAsyncDisposable: isAsync };
  }

  /**
   * A member whose key is the very symbol `Symbol.asyncDispose` or `Symbol.dispose` of the lib. The key is compared as a
   * type, by identity: the text of a name, a string `'Symbol.dispose'` or another unique symbol never matches. Without
   * the disposable lib the symbols do not exist for the semantics and nothing is found.
   */
  private symbolDisposeFlags(properties: readonly SymbolRef[], location: ts.Node): DisposableFlags | undefined {
    const { keys } = this.disposalGlobals(location);
    if (!keys) return undefined;
    const callable = new Map<TypeRef, boolean>();
    for (const property of properties) {
      const key = this.symbolKeyOf(property);
      if (!key || (key !== keys.async && key !== keys.sync)) continue;
      const member = this.semantics.nonNullable(this.semantics.typeOfSymbol(property));
      if (this.semantics.signaturesOf(member, 'call').length > 0) callable.set(key, true);
    }
    if (keys.async && callable.get(keys.async)) return { isDisposable: false, isAsyncDisposable: true, symbolDisposer: true };
    if (keys.sync && callable.get(keys.sync)) return { isDisposable: true, isAsyncDisposable: false, symbolDisposer: true };
    return undefined;
  }

  /** The type of the computed key of a member (`[Symbol.dispose]`), `undefined` for a member with a plain name. */
  private symbolKeyOf(property: SymbolRef): TypeRef | undefined {
    for (const declaration of declarationNodes(this.semantics, property)) {
      const name = this.syntax.nameOfDeclaration(declaration);
      if (isKind(this.syntax, name, 'ComputedPropertyName')) return this.semantics.typeAt(expressionOf(this.syntax, name));
    }
    return undefined;
  }

  /** The disposal facts of the program's globals, read once per semantics. */
  private disposalGlobals(location: ts.Node): DisposalGlobals {
    let globals = DISPOSAL_GLOBALS.get(this.semantics);
    if (globals === undefined) {
      const symbols = this.semantics.scopeSymbols(location);
      globals = { keys: this.readDisposalKeys(symbols, location), inheritedDispose: this.readInheritedDispose(symbols) };
      DISPOSAL_GLOBALS.set(this.semantics, globals);
    }
    return globals;
  }

  private readInheritedDispose(symbols: readonly SymbolRef[]): boolean {
    return symbols
      .filter((symbol) => INHERITED_FROM.has(this.semantics.nameOf(symbol)))
      .some((symbol) =>
        this.semantics.propertiesOf(this.semantics.declaredTypeOf(symbol)).some((member) => this.semantics.nameOf(member) === 'dispose'));
  }

  /** The unique-symbol types of `Symbol.dispose` and `Symbol.asyncDispose` the program's lib declares. */
  private readDisposalKeys(symbols: readonly SymbolRef[], location: ts.Node): DisposalKeys | null {
    const constructor = symbols
      .find((candidate) => this.semantics.symbolIs(candidate, 'value') && this.semantics.nameOf(candidate) === 'Symbol' && this.semantics.isDefaultLibSymbol(candidate));
    if (!constructor) return null;
    const type = this.semantics.typeOfSymbol(constructor, location);
    const read = (name: string): TypeRef | undefined => {
      const member = this.semantics.propertyOf(type, name);
      return member ? this.semantics.typeOfSymbol(member) : undefined;
    };
    const keys: DisposalKeys = { sync: read('dispose'), async: read('asyncDispose') };
    return keys.sync || keys.async ? keys : null;
  }
}
