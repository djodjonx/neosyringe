import type { ts } from '../shared/plainFacts';
import { readingLabelOfToken } from '../shared/tokenLabel';
import { declarationNodes } from '../shared/plainFacts';
import type { Syntax, SourceFileRef } from '../../compiler';
import type { AliasTarget, AnalysisContext, TokenId, LocatedError, CopiedBinding, FactoryDependency, SourceOrigin, TypeReference, UnboundReads } from '../types';
import { NeoTokenError, readingAt } from '../errors/NeoTokenError';
import { TokenResolverService } from '../shared/TokenResolverService';
import { ALIAS_FORBIDDEN } from '../shared/registrationKeys';
import { child, children } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';
import type { ProgramView, Semantics, SymbolRef, TypeRef } from '../../compiler';
import { copiedReads } from './copiedBindings';
import { ModuleExports } from '../shared/moduleExports';
import { DisposableDetector, type DisposableFlags, type ParsedRegistrationType } from './disposableDetection';
import { FactoryContractReader, type FactoryContract } from './factoryContract';
import { TypeOnlyClasses } from './typeOnlyClass';
import { nameRefusals, type NameRefusals } from '../shared/unresolvedImports';
import { propertyTokenMisfit, writtenType } from './propertyTokenFit';
import { expressionOf, isFunctionLiteral, plainAssignment, sourceFileOf } from './syntaxReaders';

export type { DisposableFlags, ParsedRegistrationType };

/** File, start and length of the exact text `node.getText(sourceFile)` returns. */
function originOf(syntax: Syntax, node: ts.Node, sourceFile: SourceFileRef): SourceOrigin {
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

type ConfigMarker = 'defineBuilderConfig' | 'definePartialConfig';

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
  factoryUnbound?: UnboundReads;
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
  private readonly disposal: DisposableDetector;
  private readonly factory: FactoryContractReader;
  private readonly exports: ModuleExports;
  private readonly typeOnly: TypeOnlyClasses<ts.Expression>;
  private readonly names: NameRefusals | undefined;

  constructor(
    view: ProgramView,
    private readonly tokenResolverService: TokenResolverService,
    private readonly context: AnalysisContext,
  ) {
    this.syntax = view.syntax;
    this.semantics = view.semantics;
    this.disposal = new DisposableDetector(this.syntax, this.semantics);
    this.exports = new ModuleExports(this.syntax, this.semantics, (symbol) => tokenResolverService.resolveSymbol(symbol));
    this.typeOnly = new TypeOnlyClasses(this.syntax, this.semantics, TokenResolverService.nameReads(tokenResolverService), this.exports);
    this.names = nameRefusals(view, tokenResolverService, context.root);
    this.factory = new FactoryContractReader(this.syntax, this.semantics, tokenResolverService, context, this.typeOnly);
  }

  parse(
    obj: ts.ObjectLiteralExpression,
    sourceFile: SourceFileRef,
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
    const useFactory = props.useFactory || read.isValueToken || (providerNode !== undefined && isFunctionLiteral(this.syntax, providerNode));
    const refused = useFactory || !providerNode
      ? undefined
      : this.absentProvider(providerNode, obj, sourceFile) ?? this.typeOnly.refusal(providerNode, obj, sourceFile);
    return refused ?? this.parseProvided(obj, sourceFile, props, { read, useFactory });
  }

  /**
   * #637: a provider imported under a name its module does not have, said on the registration with the words of a token call.
   * A name with no symbol and a member (`ns.X`) keep the refusal of their shape.
   */
  private absentProvider(provider: ts.Expression, obj: ts.ObjectLiteralExpression, sourceFile: SourceFileRef): LocatedError | undefined {
    if (!isKind(this.syntax, provider, 'Identifier') || !this.semantics.typeIs(this.semantics.typeAt(provider), 'any')) return undefined;
    if (this.semantics.symbolAt(provider) === undefined) return undefined;
    const found = this.names?.absent(provider);
    const code = 'NEO_CONFIG_UNSUPPORTED';
    return found && { ...found, code, message: found.message.replace('NEO_TOKEN_UNSUPPORTED', code), node: obj, sourceFile };
  }

  /**
   * Asks the checker once for what the registrations will read: the symbol and the type of each named `token` and `provider`. The reads that follow find the answers on the view, so a list of registrations costs a request, not one per entry.
   */
  readAhead(registrations: readonly ts.ObjectLiteralExpression[]): void {
    const named = (node: ts.Expression): boolean => this.syntax.is(node, 'Identifier') || this.syntax.is(node, 'PropertyAccessExpression');
    const tokens: ts.Expression[] = [];
    const providers: ts.Expression[] = [];
    for (const registration of registrations) {
      for (const property of children<ts.ObjectLiteralElementLike>(this.syntax, registration, 'properties')) {
        const entry = plainAssignment(this.syntax, property);
        if (entry === undefined || !named(entry.initializer)) continue;
        if (entry.name === 'token') tokens.push(entry.initializer);
        else if (entry.name === 'provider') providers.push(entry.initializer);
      }
    }
    if (tokens.length + providers.length === 0) return;
    this.semantics.symbolsAt([...tokens, ...providers]);
    this.semantics.typesAt([...tokens, ...providers]);
  }

  /** The properties of a registration, in the order they are written. The first one that is not read is the error. */
  private readProperties(obj: ts.ObjectLiteralExpression, sourceFile: SourceFileRef, marker: ConfigMarker): RegistrationProps | LocatedError {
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
      const entry = plainAssignment(this.syntax, prop);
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
    sourceFile: SourceFileRef,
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
    sourceFile: SourceFileRef,
    props: RegistrationProps,
    tokenNode: ts.Expression,
  ): TokenRead | LocatedError | null {
    const { providerNode, valueNode } = props;
    const resolvedTokenNode = this.tokenResolverService.resolveToInitializer(tokenNode) ?? tokenNode;
    let tokenId: TokenId | null = null;
    let tokenSymbol: SymbolRef | undefined;
    let isInterfaceToken = false;
    let isValueToken = false;

    if (this.tokenResolverService.isUseInterfaceCall(resolvedTokenNode)) {
      tokenId = readingAt(tokenNode, () => this.tokenResolverService.extractInterfaceTokenId(resolvedTokenNode));
      isInterfaceToken = true;
    } else if (this.tokenResolverService.isUsePropertyCall(resolvedTokenNode)) {
      tokenId = readingAt(tokenNode, () => this.tokenResolverService.extractPropertyTokenId(resolvedTokenNode));
      isValueToken = true;
      if (!valueNode && !providerNode) {
        return {
          type: 'type-mismatch',
          message: `useProperty() requires a provider (factory). Add 'provider: () => ...' to the registration.`,
          node: obj,
          sourceFile,
        };
      }
      const misfit = propertyTokenMisfit(this.syntax, this.semantics, resolvedTokenNode);
      if (misfit !== undefined) return { type: 'type-mismatch', message: misfit, node: obj, sourceFile };
      const propertyTypeError = valueNode
        ? this.checkPropertyValueType(resolvedTokenNode, valueNode, obj, sourceFile)
        : providerNode && this.checkPropertyProviderType(resolvedTokenNode, providerNode, obj, sourceFile);
      if (propertyTypeError) return propertyTypeError;
    } else {
      const refused = this.typeOnly.refusal(tokenNode, obj, sourceFile);
      if (refused) return refused;
      const published = readingAt(tokenNode, () => TokenResolverService.publishedInterfaceToken(this.tokenResolverService, tokenNode));
      if (published) {
        tokenId = published.tokenId;
        isInterfaceToken = true;
      } else {
        const tokenType = this.semantics.typeAt(tokenNode);
        tokenId = readingAt(tokenNode, () => this.tokenResolverService.getTypeIdFromConstructor(tokenType, tokenNode));
        if (isNamedToken(this.syntax, tokenNode)) {
          tokenSymbol = this.semantics.symbolAt(tokenNode) ?? undefined;
        }
      }
    }

    if (!tokenId) return null;
    return { tokenNode, resolvedTokenNode, tokenId, tokenSymbol, isInterfaceToken, isValueToken, tokenText: this.syntax.textOf(tokenNode) };
  }

  /** `useValue`: an interface or property token and a value, never owned. A class token has no value to register. */
  private parseValue(
    obj: ts.ObjectLiteralExpression,
    sourceFile: SourceFileRef,
    props: RegistrationProps,
    read: TokenRead,
  ): ParsedInjection | LocatedError {
    const { tokenNode, resolvedTokenNode, tokenId, tokenText, tokenSymbol, isInterfaceToken, isValueToken } = read;
    const valueNode = props.valueNode as ts.Expression;
    if (isInterfaceToken) {
      const primitiveError = this.checkPrimitiveTokenForValue(resolvedTokenNode, obj, sourceFile);
      if (primitiveError) return primitiveError;
    } else if (!isValueToken) {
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
      isValueToken,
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
    sourceFile: SourceFileRef,
    props: RegistrationProps,
    shape: ProvidedShape,
  ): ParsedInjection | LocatedError {
    const { read, useFactory } = shape;
    const { tokenNode, resolvedTokenNode, tokenId, tokenText, tokenSymbol, isInterfaceToken, isValueToken } = read;
    const { providerNode, lifecycle } = props;

    // 5. Async factory detection and transient validation
    const isAsync = useFactory && providerNode ? this.factory.isAsyncFunction(providerNode) : false;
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
      const read = this.factory.readFactoryContract(obj, providerNode, tokenText, sourceFile);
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
    const { isDisposable, isAsyncDisposable, symbolDisposer } = this.disposal.disposableFlagsFor(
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
      ...(isFactory ? copiedReads(this.syntax, this.semantics, this.exports, providerNode) : {}),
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
      factoryParameterless: registrationType === 'factory' ? this.factory.factoryParameterless(providerNode) : undefined,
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
    sourceFile: SourceFileRef,
  ): { symbol: SymbolRef | undefined } | LocatedError {
    const { providerNode } = props;
    if (registrationType === 'factory') return { symbol: undefined };
    if (providerNode) {
      const symbol = this.semantics.symbolAt(providerNode) ?? undefined;
      // A provider that names no symbol is not read: dropping it would leave the token unregistered.
      if (!symbol) {
        const unread = this.scalarError(
          providerNode,
          sourceFile,
          `provider must be a class name or a namespace member; ${this.unreadableProviderShape(providerNode)} is not read.`,
        );
        // A name that stands for nothing: the message that names it is written where the root of the project is known.
        // Kept at the provider: a name that nothing declares is said where the root of the project is known.
        return { ...unread, causedAt: providerNode };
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
    sourceFile: SourceFileRef,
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
      tokenId = readingAt(tokenNode, () => this.tokenResolverService.extractInterfaceTokenId(resolvedTokenNode));
      isInterfaceToken = true;
    } else {
      const refused = this.typeOnly.refusal(tokenNode, obj, sourceFile);
      if (refused) return refused;
      const published = TokenResolverService.publishedInterfaceToken(this.tokenResolverService, tokenNode);
      if (published) {
        tokenId = published.tokenId;
        isInterfaceToken = true;
      } else {
        tokenId = namedToken(() => this.tokenResolverService.getTypeIdFromConstructor(this.semantics.typeAt(tokenNode), tokenNode));
        if (isNamedToken(this.syntax, tokenNode)) tokenSymbol = this.semantics.symbolAt(tokenNode) ?? undefined;
      }
    }
    const targetId = namedToken(() => this.tokenResolverService.resolveTokenId(aliasNode));
    if (!tokenId || !targetId) {
      const refused = unsupported('useExisting must name a token: a class, useInterface<T>() or a variable that holds one.');
      return { ...refused, causedAt: targetId ? tokenNode : aliasNode };
    }
    const resolvedTarget = this.tokenResolverService.resolveToInitializer(aliasNode) ?? aliasNode;
    const tokenText = this.syntax.textOf(tokenNode);
    const targetLabel = readingLabelOfToken(this.syntax, this.semantics, this.tokenResolverService, aliasNode);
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
        ...(this.tokenResolverService.isUseInterfaceCall(resolvedTarget) || TokenResolverService.publishedInterfaceToken(this.tokenResolverService, aliasNode)
          ? { isInterfaceToken: true }
          : {}),
        ...(targetLabel === undefined ? {} : { typeLabel: targetLabel }),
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

  private propertyShapeError(node: ts.Node, sourceFile: SourceFileRef, marker: ConfigMarker): LocatedError {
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

  private scalarError(node: ts.Node, sourceFile: SourceFileRef, sentence: string): LocatedError {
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
    sourceFile: SourceFileRef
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

  /** The `T` of `useProperty<T>(...)`, or null when it is not written or cannot be read. */
  private propertyTokenType(tokenCall: ts.CallExpression): TypeRef | null {
    return writtenType(this.semantics, children<ts.TypeNode>(this.syntax, tokenCall, 'typeArguments')[0]);
  }

  /** Validates that a `useValue` is assignable to the T in useProperty<T>, as a factory result is. */
  private checkPropertyValueType(
    tokenCall: ts.CallExpression,
    valueNode: ts.Expression,
    registrationNode: ts.ObjectLiteralExpression,
    sourceFile: SourceFileRef
  ): LocatedError | null {
    const expectedType = this.propertyTokenType(tokenCall);
    if (!expectedType) return null;
    const valueType = this.semantics.typeAt(valueNode);
    if (this.semantics.isAssignable(valueType, expectedType)) return null;
    const expectedName = this.semantics.typeText(expectedType);
    return {
      type: 'type-mismatch',
      message: `Type mismatch: useValue for useProperty<${expectedName}> is '${this.semantics.typeText(valueType)}', but '${expectedName}' is expected.`,
      node: registrationNode,
      sourceFile,
    };
  }

  /**
   * Validates that the factory provider's return type is assignable to the T in useProperty<T>.
   * Example: useProperty<number>(...) with provider: () => 'a string' → type-mismatch error.
   */
  private checkPropertyProviderType(
    tokenCall: ts.CallExpression,
    providerNode: ts.Expression,
    registrationNode: ts.ObjectLiteralExpression,
    sourceFile: SourceFileRef
  ): LocatedError | null {
    const expectedType = this.propertyTokenType(tokenCall);
    if (!expectedType) return null;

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
    if (this.factory.isAsyncFunction(providerNode)) return null;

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
    if (children(syntax, typeNode, 'typeArguments').length > 0 || !isKind(syntax, typeName, 'Identifier')) return undefined;
    let symbol = this.semantics.symbolAt(typeName);
    if (symbol && this.semantics.symbolIs(symbol, 'alias')) symbol = this.semantics.aliasedSymbol(symbol);
    const declaration = symbol ? declarationNodes(this.semantics, symbol)[0] : undefined;
    if (!symbol || !declaration) return undefined;
    const named = syntax.is(declaration, 'InterfaceDeclaration')
      || syntax.is(declaration, 'TypeAliasDeclaration')
      || syntax.is(declaration, 'ClassDeclaration')
      || syntax.is(declaration, 'EnumDeclaration');
    if (!named || syntax.parentOf(declaration) !== sourceFileOf(syntax, declaration)) return undefined;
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

  /**
   * Returns the local identifier name for a symbol if it is an alias for a 'default' export.
   * After ConfigParser/ConfigCollector call resolveSymbol(), the alias chain is followed and the
   * local binding name (e.g. "Auth" from `import Auth from './Foo'`) is replaced by "default".
   * This method captures the local name while the original AST node is still available.
   */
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
