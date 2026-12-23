import type { ts } from '../shared/plainFacts';
import { declarationNodes } from '../shared/plainFacts';
import type { Syntax } from '../../compiler';
import type { AliasTarget, AnalysisContext, TokenId, LocatedError, CopiedBinding, FactoryDependency, SourceOrigin, TypeReference } from '../types';
import { NeoTokenError } from '../errors/NeoTokenError';
import { TokenResolverService } from '../shared/TokenResolverService';
import { containerKeyFor } from '../shared/registrationGraph';
import { resolveNeoMarkerOf } from '../shared/markerProvenance';
import { ALIAS_FORBIDDEN } from '../shared/registrationKeys';
import { child, children, isKind, parent as optionalParent } from '../shared/syntaxReads';
import type { ProgramView, Semantics, SymbolRef, TypeRef } from '../../compiler';

export type ParsedRegistrationType = 'explicit' | 'autowire' | 'factory' | 'value' | 'alias';

/** File, start and length of the exact text `node.getText(sourceFile)` returns. */
function originOf(syntax: Syntax, node: ts.Node, sourceFile: ts.SourceFile): SourceOrigin {
  const { start, end } = syntax.spanOf(node);
  return { file: syntax.fileNameOf(sourceFile), start, length: end - start };
}

/** The text of a plain identifier expression: the name the file binds. Anything else has no single binding. */
function identifierText(syntax: Syntax, node: ts.Expression | undefined): string | undefined {
  return node !== undefined && syntax.is(node, 'Identifier') ? syntax.literalTextOf(node) : undefined;
}

/** A class token written as a name (`Db`) or as a member of a namespace import (`t.Db`). */
function isNamedToken(syntax: Syntax, node: ts.Expression): node is ts.Identifier | ts.PropertyAccessExpression {
  return syntax.is(node, 'Identifier') || syntax.is(node, 'PropertyAccessExpression');
}

/** The parent of a node that is not a source file: it always has one. */
function parentOf(syntax: Syntax, node: ts.Node): ts.Node {
  return optionalParent<ts.Node>(syntax, node) as ts.Node;
}

/** The `expression` of a node that always has one (a call, a parenthesised or cast expression, a computed name). */
function expressionOf(syntax: Syntax, node: ts.Node): ts.Expression {
  return child<ts.Expression>(syntax, node, 'expression') as ts.Expression;
}

/** The source file a node sits in. */
function sourceFileOf(syntax: Syntax, node: ts.Node): ts.SourceFile {
  return syntax.sourceFileOf(node) as ts.SourceFile;
}

type ConfigMarker = 'defineBuilderConfig' | 'definePartialConfig';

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

export interface ParsedInjection {
  readonly __kind: 'parsed';
  tokenNode: ts.Expression;
  resolvedTokenNode: ts.Expression;
  providerNode?: ts.Expression;
  tokenId: TokenId;
  tokenText: string;
  tokenSymbol?: SymbolRef;
  isInterfaceToken: boolean;
  isValueToken: boolean;
  isMulti: boolean;
  isScoped: boolean;
  lifecycle: 'singleton' | 'transient';
  valueSource?: string;
  valueOrigin?: SourceOrigin;
  useFactory: boolean;
  factorySource?: string;
  factoryOrigin?: SourceOrigin;
  factoryBindings?: readonly CopiedBinding[];
  isAsync: boolean;
  implementationSymbol?: SymbolRef;
  registrationType: ParsedRegistrationType;
  isDisposable: boolean;
  isAsyncDisposable: boolean;
  /** The disposer is a method keyed by `Symbol.dispose` or `Symbol.asyncDispose` (see {@link DisposableFlags}). */
  symbolDisposer?: boolean;
  implementationLocalName?: string;
  tokenLocalName?: string;
  implementationBinding?: string;
  tokenBinding?: string;
  tokenType?: TypeReference;
  factoryDependencies?: FactoryDependency[];
  opaque?: boolean;
  /** Arrow or function expression, zero parameters, and the body does not mention `arguments`. */
  factoryParameterless?: true;
  dependenciesWarning?: LocatedError;
  /** What a strict build found wrong in the calls the factory makes on its context. The registration is kept. */
  contextErrors?: LocatedError[];
  ownership?: 'owned' | 'borrowed';
  /** Only an alias has one: the token it stands for. */
  aliasTarget?: AliasTarget;
}

interface FactoryContract {
  readonly __factory: true;
  factoryDependencies: FactoryDependency[];
  opaque?: boolean;
  dependenciesWarning?: LocatedError;
  contextErrors?: LocatedError[];
}

/** What the properties of one registration say, before any of them is judged. */
interface RegistrationProps {
  readonly __props: true;
  tokenNode?: ts.Expression;
  providerNode?: ts.Expression;
  valueNode?: ts.Expression;
  aliasNode?: ts.Expression;
  lifecycle: 'singleton' | 'transient';
  useFactory: boolean;
  isScoped: boolean;
  isMulti: boolean;
  ownershipSeen: boolean;
  ownershipText?: string;
  declared: Set<string>;
}

/** The properties that are a static true or false, and the field of the registration each one sets. */
const FLAG_FIELDS = { useFactory: 'useFactory', scoped: 'isScoped', multi: 'isMulti' } as const;

/** The token of a registration: its id, how it is written, and which kind it is. */
interface TokenRead {
  tokenNode: ts.Expression;
  resolvedTokenNode: ts.Expression;
  tokenId: TokenId;
  tokenText: string;
  tokenSymbol: SymbolRef | undefined;
  isInterfaceToken: boolean;
  isValueToken: boolean;
}

/** A registration that builds something: its token, and whether a factory builds it. */
interface ProvidedShape {
  read: TokenRead;
  useFactory: boolean;
}

/**
 * The id of a token expression, or `null` when it names none (a literal, an object: `NEO_TOKEN_UNSUPPORTED`). An alias
 * reports that at its registration; a boundary error is not an alias matter and goes on.
 */
function namedToken(resolve: () => TokenId | null): TokenId | null {
  try {
    return resolve();
  } catch (error) {
    // An interface token the build cannot follow is refused where it is read, not folded into this alias message.
    if (error instanceof NeoTokenError && error.code === 'NEO_TOKEN_UNSUPPORTED' && error.reason === undefined) return null;
    throw error;
  }
}

/**
 * Shared injection parser for both ConfigParser (code generation path) and
 * ConfigCollector (LSP modular path). Extracts and validates a single injection
 * object literal, returning a ParsedInjection or an LocatedError if invalid.
 */
export class InjectionParser {
  private readonly syntax: Syntax;
  private readonly semantics: Semantics;

  constructor(
    view: ProgramView,
    private readonly tokenResolverService: TokenResolverService,
    private readonly context: AnalysisContext,
  ) {
    this.syntax = view.syntax;
    this.semantics = view.semantics;
  }

  parse(
    obj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    marker: ConfigMarker,
  ): ParsedInjection | LocatedError | null {
    // 1. Extract properties
    const props = this.readProperties(obj, sourceFile, marker);
    if (!('__props' in props)) return props;
    const { tokenNode, providerNode, aliasNode } = props;

    if (!tokenNode) return null;

    // An alias is read before anything else: a property token or `ownership` would otherwise be judged as a registration.
    if (aliasNode) return this.parseAlias(obj, sourceFile, tokenNode, aliasNode, props);

    if (props.ownershipSeen && props.ownershipText !== 'owned' && props.ownershipText !== 'borrowed') {
      return {
        type: 'unsupported',
        code: 'NEO_CONFIG_UNSUPPORTED',
        message: `NEO_CONFIG_UNSUPPORTED: ownership must be a static 'owned' or 'borrowed' literal.`,
        node: obj,
        sourceFile,
      };
    }

    // 2. Resolve token ID and determine token type
    const read = this.readToken(obj, sourceFile, props, tokenNode);
    if (read === null || !('tokenId' in read)) return read;

    // 3. useValue path
    if (props.valueNode) return this.parseValue(obj, sourceFile, props, read);

    // 4. A provider that is a function literal, and a property token, are factories
    const useFactory = props.useFactory || read.isValueToken || (providerNode !== undefined && this.isFunctionLiteral(providerNode));
    return this.parseProvided(obj, sourceFile, props, { read, useFactory });
  }

  /**
   * Asks the checker once for what the registrations will read: the symbol and the type of each named `token`, the symbol of each
   * named `provider`. The reads that follow find the answers on the view, so a list of registrations costs a request, not one per entry.
   */
  readAhead(registrations: readonly ts.ObjectLiteralExpression[]): void {
    const named = (node: ts.Expression): boolean => this.syntax.is(node, 'Identifier') || this.syntax.is(node, 'PropertyAccessExpression');
    const tokens: ts.Expression[] = [];
    const providers: ts.Expression[] = [];
    for (const registration of registrations) {
      for (const property of children<ts.ObjectLiteralElementLike>(this.syntax, registration, 'properties')) {
        const entry = this.plainAssignment(property);
        if (entry === undefined || !named(entry.initializer)) continue;
        if (entry.name === 'token') tokens.push(entry.initializer);
        else if (entry.name === 'provider') providers.push(entry.initializer);
      }
    }
    if (tokens.length + providers.length > 0) this.semantics.symbolsAt([...tokens, ...providers]);
    if (tokens.length > 0) this.semantics.typesAt(tokens);
  }

  /** The properties of a registration, in the order they are written. The first one that is not read is the error. */
  private readProperties(obj: ts.ObjectLiteralExpression, sourceFile: ts.SourceFile, marker: ConfigMarker): RegistrationProps | LocatedError {
    const props: RegistrationProps = {
      __props: true,
      lifecycle: 'singleton',
      useFactory: false,
      isScoped: false,
      isMulti: false,
      ownershipSeen: false,
      declared: new Set(),
    };
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, obj, 'properties')) {
      const entry = this.plainAssignment(prop);
      if (entry === undefined) return this.propertyShapeError(prop, sourceFile, marker);
      props.declared.add(entry.name);
      const refused = this.readProperty(props, entry, sourceFile);
      if (refused) return refused;
    }
    return props;
  }

  private readProperty(
    props: RegistrationProps,
    entry: { name: string; initializer: ts.Expression },
    sourceFile: ts.SourceFile,
  ): LocatedError | undefined {
    const { name, initializer } = entry;
    switch (name) {
      case 'useExisting': props.aliasNode = initializer; return undefined;
      case 'token': props.tokenNode = initializer; return undefined;
      case 'provider': props.providerNode = initializer; return undefined;
      case 'useValue': props.valueNode = initializer; return undefined;
      case 'lifecycle': {
        const value = this.staticLiteral(initializer);
        if (value !== 'singleton' && value !== 'transient') {
          return this.scalarError(initializer, sourceFile, "lifecycle must be a static 'singleton' or 'transient' literal.");
        }
        props.lifecycle = value;
        return undefined;
      }
      case 'useFactory':
      case 'scoped':
      case 'multi': {
        const value = this.staticLiteral(initializer);
        if (value !== true && value !== false) {
          return this.scalarError(initializer, sourceFile, `${name} must be a static true or false literal.`);
        }
        props[FLAG_FIELDS[name]] = value;
        return undefined;
      }
      case 'ownership': {
        props.ownershipSeen = true;
        const value = this.staticLiteral(initializer);
        props.ownershipText = value === 'owned' || value === 'borrowed' ? value : undefined;
        return undefined;
      }
      default: return undefined;
    }
  }

  /** The id of the token of a registration, how it is written, and the errors of a property token. `null` when it names none. */
  private readToken(
    obj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    props: RegistrationProps,
    tokenNode: ts.Expression,
  ): TokenRead | LocatedError | null {
    const { providerNode } = props;
    const resolvedTokenNode = this.tokenResolverService.resolveToInitializer(tokenNode) ?? tokenNode;
    let tokenId: TokenId | null = null;
    let tokenSymbol: SymbolRef | undefined;
    let isInterfaceToken = false;
    let isValueToken = false;

    if (this.tokenResolverService.isUseInterfaceCall(resolvedTokenNode)) {
      tokenId = this.tokenResolverService.extractInterfaceTokenId(resolvedTokenNode);
      isInterfaceToken = true;
    } else if (this.tokenResolverService.isUsePropertyCall(resolvedTokenNode)) {
      tokenId = this.tokenResolverService.extractPropertyTokenId(resolvedTokenNode);
      isValueToken = true;
      if (!providerNode) {
        return {
          type: 'type-mismatch',
          message: `useProperty() requires a provider (factory). Add 'provider: () => ...' to the registration.`,
          node: obj,
          sourceFile,
        };
      }
      const propertyTypeError = this.checkPropertyProviderType(
        resolvedTokenNode as ts.CallExpression,
        providerNode,
        obj,
        sourceFile
      );
      if (propertyTypeError) return propertyTypeError;
    } else {
      const tokenType = this.semantics.typeAt(tokenNode);
      tokenId = this.tokenResolverService.getTypeIdFromConstructor(tokenType, tokenNode);
      if (isNamedToken(this.syntax, tokenNode)) {
        tokenSymbol = this.semantics.symbolAt(tokenNode) ?? undefined;
      }
    }

    if (!tokenId) return null;
    return { tokenNode, resolvedTokenNode, tokenId, tokenSymbol, isInterfaceToken, isValueToken, tokenText: this.syntax.textOf(tokenNode) };
  }

  /** `useValue`: an interface token and a value, never owned. A class token has no value to register. */
  private parseValue(
    obj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    props: RegistrationProps,
    read: TokenRead,
  ): ParsedInjection | LocatedError {
    const { tokenNode, resolvedTokenNode, tokenId, tokenText, tokenSymbol, isInterfaceToken } = read;
    const valueNode = props.valueNode as ts.Expression;
    if (isInterfaceToken) {
      const primitiveError = this.checkPrimitiveTokenForValue(resolvedTokenNode, obj, sourceFile);
      if (primitiveError) return primitiveError;
    } else {
      // useValue with class token is not supported (bug fix: was missing in ConfigCollector)
      return {
        type: 'type-mismatch',
        message: `useValue cannot be used with a class token. Use provider: ${tokenText} to register a class, or useInterface<T>() with useValue for an interface token.`,
        node: obj,
        sourceFile,
      };
    }

    // useValue is never owned: the caller keeps the object and destroys it.
    if (props.ownershipSeen && props.ownershipText !== 'borrowed') {
      return {
        type: 'unsupported',
        code: 'NEO_CONFIG_UNSUPPORTED',
        message: `NEO_CONFIG_UNSUPPORTED: useValue cannot be declared owned. Register a factory with ownership: 'owned', or omit ownership.`,
        node: obj,
        sourceFile,
        context: { reason: 'value-owned' },
      };
    }

    return {
      __kind: 'parsed',
      tokenNode,
      resolvedTokenNode,
      tokenId,
      tokenText,
      tokenSymbol,
      isInterfaceToken,
      isValueToken: false,
      isMulti: props.isMulti,
      isScoped: props.isScoped,
      lifecycle: 'singleton',
      valueSource: this.syntax.textOf(valueNode),
      valueOrigin: originOf(this.syntax, valueNode, sourceFile),
      tokenType: this.interfaceTokenType(resolvedTokenNode),
      useFactory: false,
      isAsync: false,
      registrationType: 'value',
      isDisposable: false,
      isAsyncDisposable: false,
      ownership: props.ownershipText === 'borrowed' ? 'borrowed' : undefined,
    };
  }

  /** A factory, an explicit provider or an autowired class. */
  private parseProvided(
    obj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    props: RegistrationProps,
    shape: ProvidedShape,
  ): ParsedInjection | LocatedError {
    const { read, useFactory } = shape;
    const { tokenNode, resolvedTokenNode, tokenId, tokenText, tokenSymbol, isInterfaceToken, isValueToken } = read;
    const { providerNode, lifecycle } = props;

    // 5. Async factory detection and transient validation
    const isAsync = useFactory && providerNode ? this.isAsyncFunction(providerNode) : false;
    if (isAsync && lifecycle === 'transient') {
      return {
        type: 'type-mismatch',
        code: 'NEO_ASYNC_TRANSIENT',
        message: `Async factory for '${tokenText}' cannot use lifecycle: 'transient'. Async factories are pre-initialized once in initialize() and must be singletons. Remove lifecycle: 'transient' or make the factory synchronous.`,
        node: obj,
        sourceFile,
      };
    }

    let contract: FactoryContract | undefined;
    if (useFactory) {
      const read = this.readFactoryContract(obj, providerNode, tokenText, sourceFile);
      if (!('__factory' in read)) return read;
      contract = read;
    }

    // 6. Determine registration type
    const registrationType: ParsedRegistrationType = useFactory ? 'factory' : providerNode ? 'explicit' : 'autowire';

    // 7. Resolve implementation symbol
    const implementation = this.implementationOf(registrationType, props, tokenNode, sourceFile);
    if ('type' in implementation) return implementation;
    const implementationSymbol = implementation.symbol;

    // 8. Detect disposable interface. Singleton factories stay unset.
    const { isDisposable, isAsyncDisposable, symbolDisposer } = this.disposableFlagsFor(
      registrationType,
      lifecycle,
      implementationSymbol,
      providerNode,
      tokenNode,
    );

    const isFactory = registrationType === 'factory' && providerNode !== undefined;

    // 9. Capture local identifier names for default exports.
    // When `import Auth from './AuthService'` is used, getSymbolAtLocation returns an alias
    // whose getName() is "Auth". ConfigParser/ConfigCollector then call resolveSymbol() which
    // follows the alias chain to the 'default' export symbol (getName() === "default"), losing
    // the local binding name. We capture it here while we still have the original AST nodes.
    const implementationLocalName = this.resolveDefaultLocalName(
      implementationSymbol,
      providerNode ?? (isNamedToken(this.syntax, tokenNode) ? tokenNode : undefined)
    );
    const tokenLocalName = this.resolveDefaultLocalName(
      tokenSymbol,
      isNamedToken(this.syntax, tokenNode) ? tokenNode : undefined
    );

    return {
      __kind: 'parsed',
      tokenNode,
      resolvedTokenNode,
      providerNode,
      tokenId,
      tokenText,
      tokenSymbol,
      isInterfaceToken,
      isValueToken,
      isMulti: props.isMulti,
      isScoped: props.isScoped,
      lifecycle,
      valueSource: undefined,
      useFactory,
      factorySource: isFactory ? this.syntax.textOf(providerNode) : undefined,
      factoryOrigin: isFactory ? originOf(this.syntax, providerNode, sourceFile) : undefined,
      factoryBindings: isFactory ? this.copiedBindings(providerNode) : undefined,
      isAsync,
      implementationSymbol,
      registrationType,
      isDisposable,
      isAsyncDisposable,
      symbolDisposer,
      implementationLocalName,
      tokenLocalName,
      implementationBinding: identifierText(this.syntax, providerNode ?? tokenNode),
      tokenBinding: tokenSymbol ? identifierText(this.syntax, tokenNode) : undefined,
      tokenType: isInterfaceToken ? this.interfaceTokenType(resolvedTokenNode) : undefined,
      factoryDependencies: contract?.factoryDependencies,
      opaque: contract?.opaque,
      factoryParameterless: registrationType === 'factory' ? this.factoryParameterless(providerNode) : undefined,
      dependenciesWarning: contract?.dependenciesWarning,
      contextErrors: contract?.contextErrors,
      ownership: props.ownershipText === 'owned' || props.ownershipText === 'borrowed' ? props.ownershipText : undefined,
    };
  }

  /** The class a registration builds: the provider, or the token itself when there is none. A factory builds none. */
  private implementationOf(
    registrationType: ParsedRegistrationType,
    props: RegistrationProps,
    tokenNode: ts.Expression,
    sourceFile: ts.SourceFile,
  ): { symbol: SymbolRef | undefined } | LocatedError {
    const { providerNode } = props;
    if (registrationType === 'factory') return { symbol: undefined };
    if (providerNode) {
      const symbol = this.semantics.symbolAt(providerNode) ?? undefined;
      // A provider that names no symbol is not read: dropping it would leave the token unregistered.
      if (!symbol) {
        return this.scalarError(
          providerNode,
          sourceFile,
          `provider must be a class name or a namespace member; ${this.unreadableProviderShape(providerNode)} is not read.`,
        );
      }
      return { symbol };
    }
    return { symbol: isNamedToken(this.syntax, tokenNode) ? this.semantics.symbolAt(tokenNode) ?? undefined : undefined };
  }

  /**
   * `{ token, useExisting }`: the token answers what the target answers. The registration carries none of the options of
   * the other shapes (`ALIAS_FORBIDDEN`), and its token is a class or an interface token: a property token is read
   * from a factory, which an alias is not. The target is any token: the checks that it is provided, that it is not
   * multi and that its value fits are the validators', so the same registration is judged the same way everywhere.
   */
  private parseAlias(
    obj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
    tokenNode: ts.Expression,
    aliasNode: ts.Expression,
    props: RegistrationProps,
  ): ParsedInjection | LocatedError {
    const { isScoped, declared } = props;
    const unsupported = (message: string): LocatedError => ({
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `NEO_CONFIG_UNSUPPORTED: ${message}`,
      node: obj,
      sourceFile,
    });
    const forbidden = ALIAS_FORBIDDEN.find((name) => declared.has(name));
    if (forbidden === 'multi') {
      return unsupported("an alias cannot be multi: a multi token is read with resolveAll, and an alias answers one object. Remove 'multi'.");
    }
    if (forbidden !== undefined) {
      return unsupported(`an alias (useExisting) cannot declare '${forbidden}': it owns nothing, and its target keeps the provider, the lifecycle and the owner. Remove '${forbidden}'.`);
    }
    const resolvedTokenNode = this.tokenResolverService.resolveToInitializer(tokenNode) ?? tokenNode;
    if (this.tokenResolverService.isUsePropertyCall(resolvedTokenNode)) {
      return unsupported('an alias cannot be a property token (useProperty): a property token is provided by a factory. Register a factory for it, or alias a class or interface token.');
    }
    let tokenId: TokenId | null;
    let tokenSymbol: SymbolRef | undefined;
    let isInterfaceToken = false;
    if (this.tokenResolverService.isUseInterfaceCall(resolvedTokenNode)) {
      tokenId = this.tokenResolverService.extractInterfaceTokenId(resolvedTokenNode);
      isInterfaceToken = true;
    } else {
      tokenId = namedToken(() => this.tokenResolverService.getTypeIdFromConstructor(this.semantics.typeAt(tokenNode), tokenNode));
      if (isNamedToken(this.syntax, tokenNode)) tokenSymbol = this.semantics.symbolAt(tokenNode) ?? undefined;
    }
    const targetId = namedToken(() => this.tokenResolverService.resolveTokenId(aliasNode));
    if (!tokenId || !targetId) {
      return unsupported('useExisting must name a token: a class, useInterface<T>() or a variable that holds one.');
    }
    const resolvedTarget = this.tokenResolverService.resolveToInitializer(aliasNode) ?? aliasNode;
    const tokenText = this.syntax.textOf(tokenNode);
    return {
      __kind: 'parsed',
      tokenNode,
      resolvedTokenNode,
      tokenId,
      tokenText,
      tokenSymbol,
      isInterfaceToken,
      isValueToken: false,
      isMulti: false,
      isScoped,
      // A filler nobody reads: the lifecycle and the owner of an alias are its target's.
      lifecycle: 'singleton',
      useFactory: false,
      isAsync: false,
      registrationType: 'alias',
      isDisposable: false,
      isAsyncDisposable: false,
      tokenLocalName: this.resolveDefaultLocalName(tokenSymbol, isNamedToken(this.syntax, tokenNode) ? tokenNode : undefined),
      tokenBinding: tokenSymbol ? identifierText(this.syntax, tokenNode) : undefined,
      tokenType: isInterfaceToken ? this.interfaceTokenType(resolvedTokenNode) : undefined,
      aliasTarget: {
        tokenId: targetId,
        ...(this.tokenResolverService.isUseInterfaceCall(resolvedTarget) ? { isInterfaceToken: true } : {}),
      },
    };
  }

  /** A string or boolean the semantics can know without running the file: a literal, `as const`, or a const binding. */
  private staticLiteral(expr: ts.Expression): string | boolean | undefined {
    let current = expr;
    while (
      this.syntax.is(current, 'ParenthesizedExpression')
      || this.syntax.is(current, 'AsExpression')
      || this.syntax.is(current, 'SatisfiesExpression')
    ) {
      current = expressionOf(this.syntax, current);
    }
    if (this.syntax.isIn(current, 'StringLiteralLike')) return this.syntax.literalTextOf(current);
    if (this.syntax.is(current, 'TrueKeyword')) return true;
    if (this.syntax.is(current, 'FalseKeyword')) return false;
    // Flow type at the use. `const L: Lifecycle = 'transient'` and
    // `const O: 'owned' | 'borrowed' = 'borrowed'` are that literal here.
    // `declare const flag: boolean` and `declare const life: string` are not.
    const type = this.semantics.typeAt(current);
    if (this.semantics.typeIs(type, 'stringLiteral')) return this.semantics.literalValueOf(type) as string;
    if (this.semantics.typeIs(type, 'booleanLiteral') && !this.semantics.typeIs(type, 'union')) {
      const text = this.semantics.typeText(type);
      if (text === 'true') return true;
      if (text === 'false') return false;
    }
    return undefined;
  }

  private propertyShapeError(node: ts.Node, sourceFile: ts.SourceFile, marker: ConfigMarker): LocatedError {
    return {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `NEO_CONFIG_UNSUPPORTED: a registration property must be written inline in ${marker}. Write it as \`key: value\` with an identifier key.`,
      node,
      sourceFile,
      context: { reason: 'inline-shape' },
    };
  }

  /** What the provider is, for the sentence of the error: the shapes people write, else `this expression`. */
  private unreadableProviderShape(node: ts.Expression): string {
    if (this.syntax.is(node, 'ConditionalExpression')) return 'a conditional expression';
    if (this.syntax.is(node, 'ParenthesizedExpression')) return 'a parenthesised expression';
    if (this.syntax.is(node, 'AsExpression')) return 'an as cast';
    if (this.syntax.is(node, 'NonNullExpression')) return 'a non-null assertion';
    return 'this expression';
  }

  private scalarError(node: ts.Node, sourceFile: ts.SourceFile, sentence: string): LocatedError {
    return {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `NEO_CONFIG_UNSUPPORTED: ${sentence}`,
      node,
      sourceFile,
      context: { reason: 'static-option' },
    };
  }

  private checkPrimitiveTokenForValue(
    tokenNode: ts.Expression,
    registrationNode: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile
  ): LocatedError | null {
    if (!this.syntax.is(tokenNode, 'CallExpression')) return null;
    const typeArguments = children<ts.TypeNode>(this.syntax, tokenNode, 'typeArguments');
    if (typeArguments.length === 0) return null;

    const typeArg = typeArguments[0];
    const type = this.semantics.typeFromTypeNode(typeArg);
    const typeName = this.semantics.typeText(type);

    const primitives = ['string', 'number', 'boolean', 'symbol', 'bigint'];
    if (!primitives.includes(typeName)) return null;

    return {
      type: 'type-mismatch',
      message:
        `useValue cannot be used with primitive type '${typeName}'. ` +
        `Use useProperty<${typeName}>(TargetClass, 'paramName') instead — ` +
        `it creates a unique token bound to a specific constructor parameter.`,
      node: registrationNode,
      sourceFile,
    };
  }

  /**
   * Class symbols use the declared type. A transient factory uses the call return
   * type, then the token type. A singleton factory is left unset.
   */
  private disposableFlagsFor(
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
      if (name && this.syntax.is(name, 'ComputedPropertyName')) return this.semantics.typeAt(expressionOf(this.syntax, name as ts.Node));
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

  /**
   * Validates that the factory provider's return type is assignable to the T in useProperty<T>.
   * Example: useProperty<number>(...) with provider: () => 'a string' → type-mismatch error.
   */
  private checkPropertyProviderType(
    tokenCall: ts.CallExpression,
    providerNode: ts.Expression,
    registrationNode: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile
  ): LocatedError | null {
    const typeArguments = children<ts.TypeNode>(this.syntax, tokenCall, 'typeArguments');
    if (typeArguments.length === 0) return null;

    let expectedType: TypeRef;
    try {
      expectedType = this.semantics.typeFromTypeNode(typeArguments[0]);
    } catch {
      return null;
    }

    const providerType = this.semantics.typeAt(providerNode);
    const signatures = this.semantics.signaturesOf(providerType, 'call');

    if (signatures.length === 0) {
      // Distinguish between a class constructor (has construct signatures — clearly wrong for
      // useProperty) and other non-callables like object literals (handled elsewhere or
      // intentionally unvalidated here). Only emit an error for class constructors.
      const constructSignatures = this.semantics.signaturesOf(providerType, 'construct');
      if (constructSignatures.length > 0) {
        const expectedName = this.semantics.typeText(expectedType);
        return {
          type: 'type-mismatch',
          message: `Type mismatch: provider for useProperty<${expectedName}> must be a factory function () => ${expectedName}, not a class constructor.`,
          node: registrationNode,
          sourceFile,
        };
      }
      return null;
    }

    // For async factories, the signature return type is Promise<T>. Since async useProperty
    // providers are resolved via initialize() at runtime, we skip static type validation
    // for them to avoid false-positive type-mismatch errors.
    if (this.isAsyncFunction(providerNode)) return null;

    // Note: for overloaded providers only signatures[0] is checked (simplification).
    const returnType = this.semantics.returnTypeOf(signatures[0]);

    if (!this.semantics.isAssignable(returnType, expectedType)) {
      const expectedName = this.semantics.typeText(expectedType);
      const returnName = this.semantics.typeText(returnType);
      return {
        type: 'type-mismatch',
        message: `Type mismatch: provider for useProperty<${expectedName}> returns '${returnName}', but '${expectedName}' is expected.`,
        node: registrationNode,
        sourceFile,
      };
    }

    return null;
  }

  private isAsyncFunction(node: ts.Expression): boolean {
    const fn = node;
    if (
      this.isFunctionLiteral(fn) &&
      this.syntax.hasModifier(fn, 'async')
    ) return true;
    return this.returnsPromiseLike(fn);
  }

  private returnsPromiseLike(fn: ts.Expression): boolean {
    const signatures = this.semantics.signaturesOf(this.semantics.typeAt(fn), 'call');
    if (signatures.length === 0) return false;
    return this.isPromiseLikeType(this.semantics.returnTypeOf(signatures[0]));
  }

  private nameOfSymbol(symbol: SymbolRef | undefined): string | undefined {
    return symbol ? this.semantics.nameOf(symbol) : undefined;
  }

  private isPromiseLikeType(type: TypeRef): boolean {
    const names = [this.nameOfSymbol(this.semantics.symbolOfType(type)), this.nameOfSymbol(this.semantics.aliasOf(type)?.symbol)];
    return names.includes('Promise') || names.includes('PromiseLike');
  }

  private readFactoryContract(
    obj: ts.ObjectLiteralExpression,
    providerNode: ts.Expression | undefined,
    tokenText: string,
    sourceFile: ts.SourceFile,
  ): LocatedError | FactoryContract {
    let dependenciesNode: ts.Expression | undefined;
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, obj, 'properties')) {
      const entry = this.plainAssignment(prop);
      if (entry?.name === 'dependencies') dependenciesNode = entry.initializer;
    }

    const dependenciesMissing = !dependenciesNode;
    if (this.context.validation === 'strict' && !dependenciesNode) {
      return {
        type: 'unsupported',
        code: 'NEO_FACTORY_DEPENDENCIES_REQUIRED',
        message: `NEO_FACTORY_DEPENDENCIES_REQUIRED: factory '${tokenText}' requires a dependencies list.`,
        node: obj,
        sourceFile,
      };
    }
    if (dependenciesMissing) {
      return {
        __factory: true,
        factoryDependencies: [],
        opaque: true,
        dependenciesWarning: {
          type: 'unsupported',
          code: 'NEO_FACTORY_DEPENDENCIES_REQUIRED',
          severity: 'warning',
          message: `NEO_FACTORY_DEPENDENCIES_REQUIRED: factory '${tokenText}' has no dependencies list and is opaque.`,
          node: obj,
          sourceFile,
        },
      };
    }
    if (!dependenciesNode || !isKind<ts.ArrayLiteralExpression>(this.syntax, dependenciesNode, 'ArrayLiteralExpression')) {
      return {
        type: 'unsupported',
        code: 'NEO_CONFIG_UNSUPPORTED',
        message: `NEO_CONFIG_UNSUPPORTED: factory '${tokenText}' dependencies must be an array.`,
        node: obj,
        sourceFile,
      };
    }

    const parsed = this.parseFactoryDependencies(dependenciesNode, obj, tokenText, sourceFile);
    if (!('__deps' in parsed)) return parsed;
    if (this.context.validation === 'strict' && providerNode) {
      const escape = this.findCapturedContainerResolve(providerNode, tokenText, obj, sourceFile);
      if (escape) return escape;
      const contextErrors = this.findUndeclaredContextCalls(providerNode, parsed.deps, tokenText, sourceFile);
      if (contextErrors.length > 0) return { __factory: true, factoryDependencies: parsed.deps, contextErrors };
    }
    return { __factory: true, factoryDependencies: parsed.deps };
  }

  private parseFactoryDependencies(
    array: ts.ArrayLiteralExpression,
    obj: ts.ObjectLiteralExpression,
    tokenText: string,
    sourceFile: ts.SourceFile,
  ): LocatedError | { __deps: true; deps: FactoryDependency[] } {
    const containerId = this.enclosingContainerId(obj);
    const deps: FactoryDependency[] = [];
    for (const element of children<ts.Expression>(this.syntax, array, 'elements')) {
      if (this.syntax.is(element, 'SpreadElement')) {
        return this.unsupportedDependencies(tokenText, obj, sourceFile);
      }
      if (isKind<ts.ObjectLiteralExpression>(this.syntax, element, 'ObjectLiteralExpression')) {
        const tokenExpr = this.allTokenExpression(element);
        if (!tokenExpr) return this.unsupportedDependencies(tokenText, obj, sourceFile);
        const tokenId = this.tokenResolverService.resolveTokenId(tokenExpr);
        if (!tokenId) return this.unsupportedDependencies(tokenText, obj, sourceFile);
        deps.push({ tokenId, all: true, source: this.syntax.textOf(tokenExpr), containerId });
        continue;
      }
      const tokenId = this.tokenResolverService.resolveTokenId(element);
      if (!tokenId) return this.unsupportedDependencies(tokenText, obj, sourceFile);
      deps.push({ tokenId, all: false, source: this.syntax.textOf(element), containerId });
    }
    return { __deps: true, deps };
  }

  private allTokenExpression(element: ts.ObjectLiteralExpression): ts.Expression | undefined {
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, element, 'properties')) {
      const entry = this.plainAssignment(prop);
      if (entry?.name === 'all') return entry.initializer;
    }
    return undefined;
  }

  private unsupportedDependencies(
    tokenText: string,
    obj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
  ): LocatedError {
    return {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `NEO_CONFIG_UNSUPPORTED: factory '${tokenText}' has a dependencies entry that is not a token or { all: token }.`,
      node: obj,
      sourceFile,
    };
  }

  private enclosingContainerId(node: ts.Node): string {
    let current: ts.Node | undefined = node;
    while (current) {
      if (isKind<ts.CallExpression>(this.syntax, current, 'CallExpression') && this.isConfigCallee(current)) {
        return containerKeyFor(this.syntax, current, this.context.root);
      }
      current = optionalParent<ts.Node>(this.syntax, current);
    }
    return containerKeyFor(this.syntax, node, this.context.root);
  }

  private isConfigCallee(call: ts.CallExpression): boolean {
    const marker = resolveNeoMarkerOf(this.syntax, this.semantics, call);
    if (marker === 'defineBuilderConfig' || marker === 'definePartialConfig') return true;
    const expr = expressionOf(this.syntax, call);
    if (this.syntax.is(expr, 'Identifier')) {
      const text = this.syntax.literalTextOf(expr);
      if (text === 'defineBuilderConfig' || text === 'definePartialConfig') return true;
      const symbolOfExpr = this.semantics.symbolAt(expr);
      const name = symbolOfExpr ? this.semantics.nameOf(symbolOfExpr) : undefined;
      return name === 'defineBuilderConfig' || name === 'definePartialConfig';
    }
    if (this.syntax.is(expr, 'PropertyAccessExpression')) {
      const member = this.memberName(expr);
      return member === 'defineBuilderConfig' || member === 'definePartialConfig';
    }
    return false;
  }

  private findCapturedContainerResolve(
    providerNode: ts.Expression,
    tokenText: string,
    obj: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile,
  ): LocatedError | undefined {
    if (!this.isFunctionLiteral(providerNode)) {
      return undefined;
    }
    const paramSymbol = this.factoryParameterSymbol(providerNode);
    let found = false;
    const visit = (node: ts.Node): void => {
      if (found) return;
      const call = this.memberCall(node);
      if (call !== undefined) {
        const name = call.method;
        if ((name === 'resolve' || name === 'resolveAll' || name === 'resolveMany') && this.isOtherContainerReceiver(call.receiver, paramSymbol)) {
          found = true;
          return;
        }
      }
      this.eachChild(node, visit);
    };
    visit(this.bodyOf(providerNode));
    if (!found) return undefined;
    return {
      type: 'unsupported',
      code: 'NEO_UNDECLARED_FACTORY_DEP',
      message: `NEO_UNDECLARED_FACTORY_DEP: factory '${tokenText}' resolves a captured container instead of its context.`,
      node: obj,
      sourceFile,
      context: { reason: 'captured-container' },
    };
  }

  /**
   * Every literal `resolve(T)`, `resolveAll(T)` and element of a literal `resolveMany([...])` made on the factory
   * parameter (a nested function included, a shadowing parameter not) whose token the factory does not declare. A token
   * the build cannot read, a list that is not a literal, a helper, a destructured parameter and an alias of the context
   * stay with the run time guard.
   */
  private findUndeclaredContextCalls(
    providerNode: ts.Expression,
    deps: readonly FactoryDependency[],
    tokenText: string,
    sourceFile: ts.SourceFile,
  ): LocatedError[] {
    if (!this.isFunctionLiteral(providerNode)) return [];
    const paramSymbol = this.factoryParameterSymbol(providerNode);
    if (!paramSymbol) return [];
    const errors: LocatedError[] = [];
    const check = (token: ts.Expression, node: ts.Node, method: 'resolve' | 'resolveAll'): void => {
      // A token the build cannot read (a string, an object, a collision) is the run time guard's: no diagnostic here.
      let tokenId: TokenId | null;
      try {
        tokenId = this.tokenResolverService.resolveTokenId(token);
      } catch (error) {
        if (error instanceof NeoTokenError) return;
        throw error;
      }
      if (!tokenId) return;
      const entries = deps.filter((dep) => dep.tokenId === tokenId);
      const declaredAll = entries.some((entry) => entry.all);
      if (method === 'resolve' ? entries.length > 0 : declaredAll) return;
      const tokenSource = this.syntax.textOf(token);
      const message = entries.length === 0
        ? `NEO_UNDECLARED_FACTORY_DEP: factory '${tokenText}' resolves '${tokenSource}', which is not in its dependencies.`
        : `NEO_UNDECLARED_FACTORY_DEP: factory '${tokenText}' calls resolveAll on '${tokenSource}', which dependencies lists without { all }.`;
      errors.push({
        type: 'unsupported',
        code: 'NEO_UNDECLARED_FACTORY_DEP',
        message,
        node,
        sourceFile,
        context: { reason: 'undeclared-token', tokenText: tokenSource },
      });
    };
    const visit = (node: ts.Node): void => {
      const call = this.memberCall(node);
      if (
        call !== undefined
        && this.syntax.is(call.receiver, 'Identifier')
        && this.semantics.symbolAt(call.receiver) === paramSymbol
      ) {
        const method = call.method;
        const first = children<ts.Expression>(this.syntax, node, 'arguments')[0];
        if ((method === 'resolve' || method === 'resolveAll') && first) {
          check(first, node, method);
        } else if (method === 'resolveMany' && first && this.syntax.is(first, 'ArrayLiteralExpression')) {
          for (const element of children<ts.Expression>(this.syntax, first, 'elements')) {
            if (!this.syntax.is(element, 'SpreadElement') && !this.syntax.is(element, 'OmittedExpression')) check(element, element, 'resolve');
          }
        }
      }
      this.eachChild(node, visit);
    };
    visit(this.bodyOf(providerNode));
    return errors;
  }

  /**
   * True only for an arrow or a function expression that takes nothing and never reads `arguments`.
   * An identifier provider and a hand-built graph leave the flag unset, so they keep the lease.
   */
  private factoryParameterless(provider: ts.Expression | undefined): true | undefined {
    if (!provider) return undefined;
    if (!this.isFunctionLiteral(provider)) return undefined;
    if (children(this.syntax, provider, 'parameters').length !== 0) return undefined;
    return this.mentionsArguments(this.bodyOf(provider)) ? undefined : true;
  }

  /** `arguments` anywhere in the body, including a nested function, keeps the lease. */
  private mentionsArguments(body: ts.Node): boolean {
    let found = false;
    const visit = (node: ts.Node): void => {
      if (found) return;
      if (this.syntax.is(node, 'Identifier') && this.syntax.literalTextOf(node) === 'arguments') {
        found = true;
        return;
      }
      this.eachChild(node, visit);
    };
    visit(body);
    return found;
  }

  private factoryParameterSymbol(provider: ts.ArrowFunction | ts.FunctionExpression): SymbolRef | undefined {
    const param = children<ts.ParameterDeclaration>(this.syntax, provider, 'parameters')[0];
    const name = param && child<ts.BindingName>(this.syntax, param, 'name');
    if (!isKind<ts.Identifier>(this.syntax, name, 'Identifier')) return undefined;
    return this.semantics.symbolAt(name);
  }

  private isOtherContainerReceiver(receiver: ts.Expression, paramSymbol: SymbolRef | undefined): boolean {
    if (!this.syntax.is(receiver, 'Identifier')) return false;
    const symbol = this.semantics.symbolAt(receiver);
    if (paramSymbol && symbol === paramSymbol) return false;
    return this.initializerIsConfigCall(receiver, 0);
  }

  private initializerIsConfigCall(expr: ts.Expression, depth: number): boolean {
    if (depth > 20) return false;
    let current = expr;
    while (
      this.syntax.is(current, 'ParenthesizedExpression') ||
      this.syntax.is(current, 'AsExpression') ||
      this.syntax.is(current, 'TypeAssertionExpression') ||
      this.syntax.is(current, 'SatisfiesExpression')
    ) {
      current = expressionOf(this.syntax, current);
    }
    if (isKind<ts.CallExpression>(this.syntax, current, 'CallExpression')) return this.isConfigCallee(current);
    if (!this.syntax.is(current, 'Identifier')) return false;
    const symbol = this.semantics.symbolAt(current);
    const decl = symbol ? declarationNodes(this.semantics, symbol)[0] : undefined;
    const initializer = decl && this.syntax.is(decl, 'VariableDeclaration') ? child<ts.Expression>(this.syntax, decl, 'initializer') : undefined;
    if (!initializer) return false;
    return this.initializerIsConfigCall(initializer, depth + 1);
  }

  /**
   * Returns the local identifier name for a symbol if it is an alias for a 'default' export.
   * After ConfigParser/ConfigCollector call resolveSymbol(), the alias chain is followed and the
   * local binding name (e.g. "Auth" from `import Auth from './Foo'`) is replaced by "default".
   * This method captures the local name while the original AST node is still available.
   */
  /**
   * The names `expression` reads that its own file binds and that it does not declare itself, with the module
   * that exports each one. A module-less name (a global, a lib type), a package or declaration file (no
   * specifier can be written from here), and a top-level declaration the file keeps to itself are left out:
   * nothing in another file could import them.
   */
  private copiedBindings(expression: ts.Expression): CopiedBinding[] | undefined {
    const syntax = this.syntax;
    const sourceFile = sourceFileOf(syntax, expression);
    const { start, end } = syntax.spanOf(expression);
    const found = new Map<string, {
      file: string;
      exportName?: string;
      localName?: string;
      ranges: Array<{ start: number; end: number; shorthand?: string; type?: true }>;
    }>();
    /** A read in a position TypeScript erases: a type reference, a `typeof` query, an `implements` or interface `extends` clause. */
    const inTypePosition = (node: ts.Identifier): boolean => {
      let current: ts.Node = node;
      while (syntax.is(parentOf(syntax, current), 'QualifiedName') && child(syntax, parentOf(syntax, current), 'left') === current) current = parentOf(syntax, current);
      const parent = parentOf(syntax, current);
      if (syntax.is(parent, 'TypeReference')) return child(syntax, parent, 'typeName') === current;
      if (syntax.is(parent, 'TypeQuery')) return child(syntax, parent, 'exprName') === current;
      if (syntax.is(parent, 'ExpressionWithTypeArguments')) {
        const clause = parentOf(syntax, parent);
        return syntax.is(clause, 'HeritageClause')
          && (syntax.tokenOf(clause) === 'ImplementsKeyword' || syntax.is(parentOf(syntax, clause), 'InterfaceDeclaration'));
      }
      return false;
    };
    const isNameOnly = (node: ts.Identifier): boolean => {
      const parent = parentOf(syntax, node);
      if (syntax.is(parent, 'PropertyAccessExpression')) return child(syntax, parent, 'name') === node;
      if (syntax.is(parent, 'QualifiedName')) return child(syntax, parent, 'right') === node;
      if (syntax.is(parent, 'BindingElement')) return child(syntax, parent, 'propertyName') === node;
      if (syntax.is(parent, 'PropertyAssignment') || syntax.is(parent, 'MethodDeclaration') || syntax.is(parent, 'PropertyDeclaration')
        || syntax.is(parent, 'PropertySignature') || syntax.is(parent, 'MethodSignature') || syntax.is(parent, 'GetAccessor')
        || syntax.is(parent, 'SetAccessor') || syntax.is(parent, 'EnumMember') || syntax.is(parent, 'NamedTupleMember')) {
        return child(syntax, parent, 'name') === node;
      }
      return syntax.is(parent, 'LabeledStatement') || syntax.isIn(parent, 'BreakOrContinueStatement') || syntax.is(parent, 'JsxAttribute');
    };
    const topLevel = (declaration: ts.Declaration): boolean => {
      const parent = parentOf(syntax, declaration);
      if (parent === sourceFileOf(syntax, declaration)) return true;
      return syntax.is(declaration, 'VariableDeclaration')
        && syntax.is(parent, 'VariableDeclarationList')
        && parentOf(syntax, parentOf(syntax, parent)) === sourceFileOf(syntax, declaration);
    };
    const exportNameOf = (file: ts.SourceFile, target: SymbolRef): string | undefined => {
      const moduleSymbol = this.semantics.symbolAt(file);
      if (!moduleSymbol) return undefined;
      for (const exported of this.semantics.exportsOf(moduleSymbol)) {
        const resolved = this.semantics.symbolIs(exported, 'alias') ? this.semantics.aliasedSymbol(exported) : exported;
        if (resolved === target) return this.semantics.nameOf(exported);
      }
      return undefined;
    };
    const visit = (node: ts.Node): void => {
      if (isKind<ts.Identifier>(syntax, node, 'Identifier') && !isNameOnly(node)) {
        const shorthand = syntax.is(parentOf(syntax, node), 'ShorthandPropertyAssignment') && child(syntax, parentOf(syntax, node), 'name') === node;
        const symbol = shorthand
          ? this.semantics.shorthandValueSymbol(parentOf(syntax, node))
          : this.semantics.symbolAt(node);
        const declaredInside = symbol && declarationNodes(this.semantics, symbol).some((declaration) =>
          sourceFileOf(syntax, declaration) === sourceFile && syntax.spanOf(declaration).start >= start && syntax.spanOf(declaration).end <= end);
        if (symbol && !declaredInside) {
          const alias = this.semantics.symbolIs(symbol, 'alias');
          const target = alias ? this.semantics.aliasedSymbol(symbol) : symbol;
          const declaration = declarationNodes(this.semantics, target)[0];
          const declaringFile = declaration && isKind<ts.SourceFile>(syntax, declaration, 'SourceFile') ? declaration : declaration && sourceFileOf(syntax, declaration);
          const usable = declaration !== undefined && declaringFile !== undefined
            && !syntax.hasFact(declaringFile, 'isDeclarationFile')
            && !syntax.fileNameOf(declaringFile).includes('/node_modules/')
            && syntax.hasFact(declaringFile, 'isExternalModule');
          if (usable && declaration && declaringFile) {
            const wholeModule = syntax.is(declaration, 'SourceFile');
            const exportName = wholeModule ? undefined : (topLevel(declaration) ? exportNameOf(declaringFile, target) : undefined);
            if (wholeModule || exportName !== undefined) {
              const key = `${syntax.fileNameOf(declaringFile)}\0${exportName ?? ''}`;
              const declared = wholeModule ? undefined : syntax.nameOfDeclaration(declaration);
              const localName = declared !== undefined && syntax.is(declared, 'Identifier') ? syntax.literalTextOf(declared) : undefined;
              const entry = found.get(key) ?? { file: syntax.fileNameOf(declaringFile), exportName, ...(localName === undefined ? {} : { localName }), ranges: [] };
              const range: { start: number; end: number; shorthand?: string; type?: true } = {
                start: syntax.spanOf(node).start,
                end: syntax.spanOf(node).end,
              };
              if (shorthand) range.shorthand = syntax.literalTextOf(node);
              if (inTypePosition(node)) range.type = true;
              entry.ranges.push(range);
              found.set(key, entry);
            }
          }
        }
      }
      this.eachChild(node, visit);
    };
    visit(expression);
    return found.size === 0 ? undefined : [...found.values()];
  }

  /**
   * The type behind `useInterface<T>()`, when a generated file can name it: a type argument that is a plain
   * reference to an interface, type alias, class or enum, with no type argument of its own, declared at the
   * top level of a file. A file-less, generic, anonymous or nested type has no reference: the generator then
   * keeps `unknown` for that provider and narrows where the value is read.
   */
  private interfaceTokenType(tokenNode: ts.Expression): TypeReference | undefined {
    const syntax = this.syntax;
    if (!syntax.is(tokenNode, 'CallExpression')) return undefined;
    const typeNode = children<ts.TypeNode>(syntax, tokenNode, 'typeArguments')[0];
    if (!typeNode || !syntax.is(typeNode, 'TypeReference')) return undefined;
    const typeName = child<ts.EntityName>(syntax, typeNode, 'typeName');
    if (children(syntax, typeNode, 'typeArguments').length > 0 || !isKind<ts.Identifier>(syntax, typeName, 'Identifier')) return undefined;
    let symbol = this.semantics.symbolAt(typeName);
    if (symbol && this.semantics.symbolIs(symbol, 'alias')) symbol = this.semantics.aliasedSymbol(symbol);
    const declaration = symbol ? declarationNodes(this.semantics, symbol)[0] : undefined;
    if (!symbol || !declaration) return undefined;
    const named = syntax.is(declaration, 'InterfaceDeclaration')
      || syntax.is(declaration, 'TypeAliasDeclaration')
      || syntax.is(declaration, 'ClassDeclaration')
      || syntax.is(declaration, 'EnumDeclaration');
    if (!named || parentOf(syntax, declaration) !== sourceFileOf(syntax, declaration)) return undefined;
    if (!syntax.is(declaration, 'EnumDeclaration') && children(syntax, declaration, 'typeParameters').length > 0) return undefined;
    const file = sourceFileOf(syntax, declaration);
    const fileName = syntax.fileNameOf(file);
    const name = this.semantics.nameOf(symbol);
    if (!syntax.hasFact(file, 'isExternalModule')) return { name, file: fileName, global: true };
    const moduleSymbol = this.semantics.symbolAt(file);
    if (!moduleSymbol) return { name, file: fileName };
    for (const exported of this.semantics.exportsOf(moduleSymbol)) {
      const target = this.semantics.symbolIs(exported, 'alias') ? this.semantics.aliasedSymbol(exported) : exported;
      if (target === symbol) return { name, file: fileName, exportName: this.semantics.nameOf(exported) };
    }
    return { name, file: fileName };
  }

  /** `key: value` with an identifier key: its name and its initializer. `undefined` for any other property shape. */
  private plainAssignment(prop: ts.ObjectLiteralElementLike): { name: string; initializer: ts.Expression } | undefined {
    if (!this.syntax.is(prop, 'PropertyAssignment')) return undefined;
    const key = child(this.syntax, prop, 'name');
    const initializer = child<ts.Expression>(this.syntax, prop, 'initializer');
    if (key === undefined || !this.syntax.is(key, 'Identifier') || initializer === undefined) return undefined;
    return { name: this.syntax.literalTextOf(key) ?? '', initializer };
  }

  private isFunctionLiteral(node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression {
    return this.syntax.is(node, 'ArrowFunction') || this.syntax.is(node, 'FunctionExpression');
  }

  private bodyOf(fn: ts.ArrowFunction | ts.FunctionExpression): ts.Node {
    return child<ts.Node>(this.syntax, fn, 'body') as ts.Node;
  }

  /** The name a property access reads (`a.name`). */
  private memberName(access: ts.Node): string | undefined {
    const name = child(this.syntax, access, 'name');
    return name === undefined ? undefined : this.syntax.literalTextOf(name);
  }

  /** `receiver.method(...)`: the receiver, the method name and the call, or `undefined` for any other node. */
  private memberCall(node: ts.Node): { receiver: ts.Expression; method: string } | undefined {
    if (!this.syntax.is(node, 'CallExpression')) return undefined;
    const callee = expressionOf(this.syntax, node);
    if (!this.syntax.is(callee, 'PropertyAccessExpression')) return undefined;
    return { receiver: expressionOf(this.syntax, callee), method: this.memberName(callee) ?? '' };
  }

  /** `ts.forEachChild` through the port; the visit result is ignored by both. */
  private eachChild(node: ts.Node, visit: (node: ts.Node) => void): void {
    this.syntax.forEachChild(node, (next) => visit(next as ts.Node));
  }

  private resolveDefaultLocalName(
    symbol: SymbolRef | undefined,
    identifierNode: ts.Expression | undefined
  ): string | undefined {
    if (!symbol || !identifierNode || !this.syntax.is(identifierNode, 'Identifier')) return undefined;
    if (!(this.semantics.symbolIs(symbol, 'alias'))) return undefined;

    const aliased = this.semantics.aliasedSymbol(symbol);
    if (this.semantics.nameOf(aliased) !== 'default') return undefined;

    return this.syntax.literalTextOf(identifierNode);
  }
}
