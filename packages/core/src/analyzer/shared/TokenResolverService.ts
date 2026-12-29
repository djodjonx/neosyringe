import type * as ts from 'typescript';
import type { Syntax } from '../../compiler';
import { INTERFACE_TOKEN_UNFOLLOWED, NeoTokenError, readingArgument } from '../errors/NeoTokenError';
import type { TokenId } from '../types';
import { HashUtils } from './HashUtils';
import { type ILogger, consoleLogger } from './Logger';
import { resolveNeoMarkerOf } from './markerProvenance';
import { mayDeclare, plainClassOf } from './plainClass';
import { child, children } from './syntaxReads';
import { isKind } from './nodeKinds';
import { TOKEN_DESCRIPTOR_SCHEMA, canonicalDescriptorWith, canonicalPartsWith } from './tokenDescriptor';
import { boundaryUnsupported, publishedValueToken } from './tokensManifest';
import type { ManifestCache, PackageCopies, PublishedTokenRef } from './tokensManifest';
import type { Semantics, SymbolRef, TypeRef } from '../../compiler';
import { declarationNodes, valueDeclarationNode } from './plainFacts';

export interface TokenResolverOptions {
  /** A test seam for the hash of a descriptor. */
  hash?: (value: string) => string;
  /** The reads on the tree the nodes come from. */
  syntax: Syntax;
}

/** The keys a `useInterface<C>()` gave a class, per service. Beside the class: the public one takes no member for them. */
const classKeys = new WeakMap<TokenResolverService, Set<TokenId>>();

/** Whether a `useInterface<C>()` that `service` read gave `tokenId` to a class. */
export function namesClass(service: TokenResolverService, tokenId: TokenId): boolean {
  return classKeys.get(service)?.has(tokenId) ?? false;
}

/** What the expressions of the compiler answer about the names a value is read by. */
export interface NameReads<N> {
  /** Every expression the value of `node` comes through, `node` first and each unwrapped: the way of `resolveToInitializer`. */
  links(node: N): N[];
  /** A `useInterface<T>()` or `useProperty<T>()` call: a token of no class. */
  namesNoClass(node: N): boolean;
  /**
   * The object a member read reads, the name, and the symbol it gives when the object writes it in shorthand
   * (`T.A` of `const T = { A }`): the way stops before it on a class, which has no initializer.
   */
  member(node: N): { object: N; name: string; shorthand: SymbolRef | undefined } | undefined;
}

/**
 * Service for resolving TypeScript nodes to token IDs.
 *
 * This service centralizes token resolution logic that was previously duplicated
 * between Analyzer and ConfigCollector. It handles:
 * - Resolving variable references to their initializers
 * - Extracting token IDs from useInterface<T>() and useProperty<T>() calls
 * - Generating unique type IDs for TypeScript types
 *
 * @example
 * ```typescript
 * // The public entry also takes a classic checker, and then needs no `syntax`.
 * const service = new TokenResolverService(semantics, root, undefined, { syntax });
 *
 * // Resolve a variable reference
 * const resolved = service.resolveToInitializer(tokenNode);
 *
 * // Extract interface token ID
 * if (service.isUseInterfaceCall(resolved)) {
 *   const tokenId = service.extractInterfaceTokenId(resolved);
 * }
 * ```
 */
export class TokenResolverService {
  private static readonly MAX_ALIAS_CHAIN_DEPTH = 20;
  private readonly syntax: Syntax;
  private readonly hashFn: ((value: string) => string) | undefined;
  private readonly descriptors = new Map<string, string>();
  /** packageName + descriptor → contractVersion. A second contract is refused. */
  private readonly contracts = new Map<string, string>();
  /** runtimeKey → package name, or `local` when this build computed the key. */
  private readonly keyOwners = new Map<string, string>();
  /** package.json path → manifest or the failure. This instance only. Stale until the next program. */
  private readonly manifestCache: ManifestCache = new Map();
  /** First installed copy of a package type, and one read per package.json. This instance only. */
  private readonly packageCopies: PackageCopies = { types: new Map(), versions: new Map() };

  /** The reads come from the caller: the public entry reads them from a classic checker (bindings). */
  constructor(
    private readonly semantics: Semantics,
    private readonly root: string,
    private readonly logger: ILogger = consoleLogger,
    options: TokenResolverOptions,
  ) {
    // The tree is read through the syntax of the view the nodes come from.
    this.syntax = options.syntax;
    this.hashFn = options.hash;
  }

  /** A service over reads the caller already holds. `this`: the public entry's class also completes the arguments here. */
  static of(semantics: Semantics, root: string, logger: ILogger | undefined, options: TokenResolverOptions): TokenResolverService {
    return new this(semantics, root, logger, options);
  }

  /**
   * Records `descriptor` as the owner of `id`.
   * The same text is a no-op. A different text throws before the map changes.
   */
  claim(id: string, descriptor: string): void {
    const next = descriptor;
    const previous = this.descriptors.get(id);
    if (previous === undefined) {
      this.descriptors.set(id, next);
      return;
    }
    if (previous === next) return;
    throw new NeoTokenError('NEO_TOKEN_COLLISION', `NEO_TOKEN_COLLISION: ${previous} <> ${next}`);
  }

  /**
   * The file of the declaration of a class or an interface token `service` computed, from the root of the project.
   * `undefined` for any other token. A static, so the public `ClassicTokenResolver` does not list it.
   */
  static declaredIn(service: TokenResolverService, id: string): string | undefined {
    const found = /^v1\|named\|((?:\\.|[^|\\])*)\|/.exec(service.descriptors.get(id) ?? '');
    return found?.[1]?.replace(/\\(.)/g, '$1');
  }

  /**
   * The same runtime key cannot belong to two packages, or to a package and a local declaration.
   * The same owner is a no-op. The producer's key text is unchanged.
   */
  private claimOwner(id: string, owner: string): void {
    const previous = this.keyOwners.get(id);
    if (previous === undefined) {
      this.keyOwners.set(id, owner);
      return;
    }
    if (previous === owner) return;
    throw new NeoTokenError('NEO_TOKEN_COLLISION', `NEO_TOKEN_COLLISION: ${previous} <> ${owner}`);
  }

  /** Canonical descriptor. Same text as `canonicalDescriptorWith`, and nothing is claimed. */
  describeType(type: TypeRef): string {
    return canonicalDescriptorWith(this.syntax, this.semantics, type, this.root);
  }

  /**
   * Resolves a node to its original initializer expression.
   *
   * This method follows a chain of transformations to unwrap:
   * 1. Type assertions: `expr as Type`
   * 2. Parentheses: `(expr)`
   * 3. Satisfies expressions: `expr satisfies Type` (TypeScript 4.9+)
   * 4. Variable references: `myToken` → `useInterface<T>()`
   * 5. Property access: `TOKENS.MyToken` → `useInterface<T>()`
   * 6. Import aliases (follows through import statements)
   *
   * @param node - The expression node to resolve
   * @returns The resolved initializer, or undefined if not resolvable
   *
   * @example
   * ```typescript
   * // Direct call
   * token: useInterface<ILogger>()
   * // Returns: useInterface<ILogger>() node
   *
   * // Variable reference
   * const LoggerToken = useInterface<ILogger>();
   * token: LoggerToken
   * // Returns: useInterface<ILogger>() node
   *
   * // Property access
   * const TOKENS = { Logger: useInterface<ILogger>() };
   * token: TOKENS.Logger
   * // Returns: useInterface<ILogger>() node
   *
   * // Type assertion
   * token: (useInterface<ILogger>() as any)
   * // Returns: useInterface<ILogger>() node
   * ```
   */
  resolveToInitializer(node: ts.Expression): ts.Expression | undefined {
    return this.follow(node, 0);
  }

  /** Parentheses, `as`, `<T>x`, `satisfies` and `x!` hold the same value as what they wrap. */
  private unwrap(node: ts.Expression): ts.Expression {
    let expr = node;
    while (
      this.syntax.is(expr, 'ParenthesizedExpression') ||
      this.syntax.is(expr, 'AsExpression') ||
      this.syntax.is(expr, 'TypeAssertionExpression') ||
      this.syntax.is(expr, 'NonNullExpression') ||
      this.syntax.is(expr, 'SatisfiesExpression')
    ) {
      expr = child<ts.Expression>(this.syntax, expr, 'expression') as ts.Expression;
    }
    return expr;
  }

  /** The reads of a name that the rule of type-only classes takes. A static, so the public `ClassicTokenResolver` does not list it. */
  static nameReads(service: TokenResolverService): NameReads<ts.Expression> {
    return {
      links: (node) => {
        const links = [service.unwrap(node)];
        // Bounded as the way itself is, so consts that copy each other end.
        // `follow` steps at every depth from 0 to the bound, so it reaches one link more than the bound, `node` aside.
        while (links.length <= TokenResolverService.MAX_ALIAS_CHAIN_DEPTH + 1) {
          const next = service.step(links[links.length - 1]!, 0);
          if (!next) break;
          links.push(service.unwrap(next));
        }
        return links;
      },
      namesNoClass: (node) => service.isUseInterfaceCall(node) || service.isUsePropertyCall(node),
      member: (node) => {
        const isAccess = isKind(service.syntax, node, 'PropertyAccessExpression') || isKind(service.syntax, node, 'ElementAccessExpression');
        const parts = isAccess ? service.memberParts(node) : undefined;
        if (parts === undefined) return undefined;
        const found = service.objectMember(parts.target, parts.name, 0);
        const shorthand = found && service.syntax.is(found, 'ShorthandPropertyAssignment') ? service.semantics.shorthandValueSymbol(found) : undefined;
        return { object: service.unwrap(parts.target), name: parts.name, shorthand };
      },
    };
  }

  /**
   * One step per link, to the call the value comes from: a const that copies another, a member of an object literal
   * (`TOKENS.Logger`, `TOKENS['Logger']`, `TOKENS.a.Logger`), a member of a module (`T.Logger`), an import, a default
   * import. A link the build cannot read ends the chain on the last expression it reached.
   */
  private follow(node: ts.Expression, depth: number): ts.Expression | undefined {
    if (depth > TokenResolverService.MAX_ALIAS_CHAIN_DEPTH) return undefined;
    const expr = this.unwrap(node);
    if (this.syntax.is(expr, 'CallExpression')) return expr;

    const next = this.step(expr, depth);
    if (!next) return undefined;
    return this.follow(next, depth + 1) ?? next;
  }

  /** One link of the way of {@link follow}: what the name or the member `expr` holds. */
  private step(expr: ts.Expression, depth: number): ts.Expression | undefined {
    if (isKind(this.syntax, expr, 'Identifier')) return this.resolveIdentifierToInitializer(expr);
    if (isKind(this.syntax, expr, 'PropertyAccessExpression') || isKind(this.syntax, expr, 'ElementAccessExpression')) {
      return this.resolveMemberToInitializer(expr, depth);
    }
    return undefined;
  }

  /** The expression a declaration holds: a variable initializer or the value of `export default`. */
  private getVariableInitializer(decl: ts.Declaration): ts.Expression | undefined {
    if (this.syntax.is(decl, 'VariableDeclaration')) {
      const initializer = child<ts.Expression>(this.syntax, decl, 'initializer');
      if (initializer) return initializer;
    }
    if (this.syntax.is(decl, 'ExportAssignment') && !this.syntax.hasFact(decl, 'isExportEquals')) {
      return child<ts.Expression>(this.syntax, decl, 'expression');
    }
    return undefined;
  }

  /** The symbol an alias (an import, a re-export) stands for. Any other symbol is returned as it is. */
  private unalias(symbol: SymbolRef): SymbolRef {
    return this.semantics.symbolIs(symbol, 'alias') ? this.semantics.aliasedSymbol(symbol) : symbol;
  }

  /**
   * Resolves an identifier to its variable initializer.
   *
   * Follows the symbol to its declaration and returns the initializer expression.
   * Handles local variables and every import form: named, default, re-exported.
   *
   * @param identifier - Identifier node to resolve
   * @returns Initializer expression or undefined
   *
   * @example
   * ```typescript
   * // Variable declaration
   * const myToken = useInterface<ILogger>();
   * // Resolves: myToken → useInterface<ILogger>()
   *
   * // Imported token
   * import { LOGGER_TOKEN } from './tokens';
   * // Follows import and resolves to original definition
   * ```
   */
  private resolveIdentifierToInitializer(identifier: ts.Identifier): ts.Expression | undefined {
    const symbol = this.semantics.symbolAt(identifier);
    if (!symbol) return undefined;
    return this.initializerOfSymbol(this.unalias(symbol));
  }

  private initializerOfSymbol(symbol: SymbolRef): ts.Expression | undefined {
    const declarations = declarationNodes(this.semantics, symbol);
    if (!declarations || declarations.length === 0) return undefined;
    return this.getVariableInitializer(declarations[0]);
  }

  /** The name a member read spells out: `.Logger`, `['Logger']`. A computed name is not one. */
  private memberName(access: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | undefined {
    if (this.syntax.is(access, 'PropertyAccessExpression')) {
      const name = child(this.syntax, access, 'name');
      return name === undefined ? undefined : this.syntax.literalTextOf(name);
    }
    const argumentExpression = child<ts.Expression>(this.syntax, access, 'argumentExpression') as ts.Expression;
    const argument = this.unwrap(argumentExpression);
    if (this.syntax.is(argument, 'StringLiteral') || this.syntax.is(argument, 'NoSubstitutionTemplateLiteral')) {
      return this.syntax.literalTextOf(argument);
    }
    return undefined;
  }

  /**
   * Resolves a member read to the initializer of that member.
   *
   * Handles `TOKENS.ILogger` where TOKENS is an object literal (also written `as const`, `satisfies`, nested, imported,
   * or copied by a const), and `T.ILogger` where T is a module namespace.
   *
   * @example
   * ```typescript
   * const TOKENS = {
   *   Logger: useInterface<ILogger>(),
   *   Database: useInterface<IDatabase>()
   * } as const;
   *
   * token: TOKENS.Logger
   * // Resolves to: useInterface<ILogger>()
   * ```
   */
  private resolveMemberToInitializer(
    access: ts.PropertyAccessExpression | ts.ElementAccessExpression,
    depth: number,
  ): ts.Expression | undefined {
    const parts = this.memberParts(access);
    if (parts === undefined) return undefined;

    const { target, name } = parts;
    const moduleMember = this.moduleMemberInitializer(target, name);
    if (moduleMember) return moduleMember;

    const found = this.objectMember(target, name, depth);
    if (!found) return undefined;
    if (this.syntax.is(found, 'PropertyAssignment')) return child<ts.Expression>(this.syntax, found, 'initializer');
    if (this.syntax.is(found, 'ShorthandPropertyAssignment')) {
      const symbol = this.semantics.shorthandValueSymbol(found);
      return symbol ? this.initializerOfSymbol(this.unalias(symbol)) : undefined;
    }
    return undefined;
  }

  /** The object a member read reads and the name it spells out, `undefined` for a computed name. */
  private memberParts(access: ts.PropertyAccessExpression | ts.ElementAccessExpression): { target: ts.Expression; name: string } | undefined {
    const name = this.memberName(access);
    if (name === undefined) return undefined;
    return { target: child<ts.Expression>(this.syntax, access, 'expression') as ts.Expression, name };
  }

  /** The property `name` of the object literal `target` holds. */
  private objectMember(target: ts.Expression, name: string, depth: number): ts.ObjectLiteralElementLike | undefined {
    const object = this.objectLiteralOf(target, depth);
    if (!object) return undefined;

    // The last write wins, like the object does. A spread after the member may overwrite it with a value this read
    // cannot see: no id is promised, and the read ends in the refusal of an unfollowed interface token.
    let found: ts.ObjectLiteralElementLike | undefined;
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, object, 'properties')) {
      if (this.syntax.is(prop, 'SpreadAssignment')) {
        found = undefined;
        continue;
      }
      const propName = child<ts.PropertyName>(this.syntax, prop, 'name');
      if (propName && this.propertyNameText(propName) === name) found = prop;
    }
    return found;
  }

  private propertyNameText(name: ts.PropertyName): string | undefined {
    if (
      this.syntax.is(name, 'Identifier') ||
      this.syntax.is(name, 'StringLiteral') ||
      this.syntax.is(name, 'NoSubstitutionTemplateLiteral') ||
      this.syntax.is(name, 'NumericLiteral')
    ) {
      return this.syntax.literalTextOf(name);
    }
    return undefined;
  }

  /** The initializer of `name` exported by the module `expression` names (`import * as T`), or `undefined`. */
  private moduleMemberInitializer(expression: ts.Expression, name: string): ts.Expression | undefined {
    const object = this.unwrap(expression);
    if (!this.syntax.is(object, 'Identifier')) return undefined;
    const symbol = this.semantics.symbolAt(object);
    if (!symbol) return undefined;
    const target = this.unalias(symbol);
    if (!this.semantics.symbolIs(target, 'valueModule') && !this.semantics.symbolIs(target, 'namespaceModule')) return undefined;
    const exported = this.semantics.exportsOf(target).find((member) => this.semantics.nameOf(member) === name);
    return exported ? this.initializerOfSymbol(this.unalias(exported)) : undefined;
  }

  /** The object literal an expression holds, through consts, imports, members and the wrappers around the literal. */
  private objectLiteralOf(expression: ts.Expression, depth: number): ts.ObjectLiteralExpression | undefined {
    const expr = this.unwrap(expression);
    if (isKind(this.syntax, expr, 'ObjectLiteralExpression')) return expr;
    const followed = this.follow(expr, depth + 1);
    if (!followed) return undefined;
    const held = this.unwrap(followed);
    return isKind(this.syntax, held, 'ObjectLiteralExpression') ? held : undefined;
  }

  /**
   * Checks if a node is a useInterface<T>() call expression.
   *
   * @param node - Node to check
   * @returns True if node is useInterface call
   *
   * @example
   * ```typescript
   * const node = ...; // useInterface<ILogger>()
   * if (service.isUseInterfaceCall(node)) {
   *   const tokenId = service.extractInterfaceTokenId(node);
   * }
   * ```
   */
  isUseInterfaceCall(node: ts.Expression | undefined): node is ts.CallExpression {
    if (!node || !this.syntax.is(node, 'CallExpression')) return false;
    return resolveNeoMarkerOf(this.syntax, this.semantics, node) === 'useInterface';
  }

  /**
   * Checks if a node is a useProperty<T>() call expression.
   *
   * @param node - Node to check
   * @returns True if node is useProperty call
   *
   * @example
   * ```typescript
   * const node = ...; // useProperty<string>(MyClass, 'configPath')
   * if (service.isUsePropertyCall(node)) {
   *   const tokenId = service.extractPropertyTokenId(node);
   * }
   * ```
   */
  isUsePropertyCall(node: ts.Expression | undefined): node is ts.CallExpression {
    if (!node || !this.syntax.is(node, 'CallExpression')) return false;
    return resolveNeoMarkerOf(this.syntax, this.semantics, node) === 'useProperty';
  }

  /**
   * Extracts token ID from a useInterface<T>() call.
   *
   * Generates a unique ID based on the interface name and file location
   * to avoid collisions when multiple files define interfaces with the same name.
   *
   * @param node - useInterface call expression
   * @returns Token ID in format "InterfaceName_hash"
   * @throws {Error} If type argument is missing
   *
   * @example
   * ```typescript
   * // File: src/interfaces/ILogger.ts
   * useInterface<ILogger>()
   * // Returns: "ILogger_a1b2c3d4"
   *
   * // File: src/shared/ILogger.ts
   * useInterface<ILogger>()
   * // Returns: "ILogger_x9y8z7w6" (different file = different hash)
   * ```
   */
  extractInterfaceTokenId(node: ts.CallExpression): TokenId {
    const typeArguments = children<ts.TypeNode>(this.syntax, node, 'typeArguments');
    if (typeArguments.length === 0) {
      const sf = this.syntax.sourceFileOf(node);
      const { line, character } = this.syntax.positionOf(sf, this.syntax.spanOf(node).start);
      throw new Error(
        `useInterface() must have a type argument — e.g. useInterface<IMyService>(). ` +
        `Found at ${this.syntax.fileNameOf(sf)}:${line + 1}:${character + 1}`
      );
    }

    const typeNode = typeArguments[0];
    return readingArgument(() => this.syntax.textOf(typeNode), () => {
      const type = this.semantics.typeFromTypeNode(typeNode);
      const id = this.getTypeId(type);
      const symbol = this.semantics.symbolOfType(type);
      if (symbol !== undefined && this.semantics.symbolIs(symbol, 'class')) classKeys.set(this, (classKeys.get(this) ?? new Set()).add(id));
      return id;
    });
  }

  /**
   * Extracts token ID from a useProperty<T>(Class, 'paramName') call.
   *
   * Property tokens are used to inject primitive values (strings, numbers, etc.)
   * into specific class constructor parameters.
   *
   * @param node - useProperty call expression
   * @returns Token ID in format "PropertyToken:ClassName.paramName"
   * @throws {Error} If arguments are invalid
   *
   * @example
   * ```typescript
   * useProperty<string>(DatabaseService, 'connectionString')
   * // Returns: "PropertyToken:DatabaseService.connectionString"
   *
   * useProperty<number>(CacheService, 'ttl')
   * // Returns: "PropertyToken:CacheService.ttl"
   * ```
   */
  extractPropertyTokenId(node: ts.CallExpression): TokenId {
    const args = children<ts.Expression>(this.syntax, node, 'arguments');
    if (args.length < 2) {
      throw new Error('useProperty requires two arguments: (Class, paramName)');
    }

    const classArg = args[0];
    const nameArg = args[1];

    if (!this.syntax.is(classArg, 'Identifier')) {
      throw new Error('useProperty first argument must be a class identifier.');
    }

    if (!this.syntax.is(nameArg, 'StringLiteral')) {
      throw new Error('useProperty second argument must be a string literal.');
    }

    const paramName = this.syntax.literalTextOf(nameArg) as string;
    const classType = this.semantics.typeAt(classArg);
    return this.getPropertyTokenId(classType, paramName);
  }

  /**
   * Property token id: class declaration identity plus the parameter name.
   * Format: `PropertyToken:${className}.${param}_${hash}`.
   */
  getPropertyTokenId(classType: TypeRef, paramName: string): TokenId {
    const classParts = canonicalPartsWith(this.syntax, this.semantics, classType, { root: this.root, valueClass: true });
    const propDescriptor = `${TOKEN_DESCRIPTOR_SCHEMA}|prop|${classParts.descriptor}|${escapeParam(paramName)}`;
    const propHash = HashUtils.hashDescriptor(propDescriptor, this.hashFn);
    const propId = `PropertyToken:${classParts.name}.${paramName}_${propHash}`;
    this.claim(propId, propDescriptor);
    return propId;
  }

  /**
   * Generates a unique type ID for a TypeScript type.
   *
   * The id is the declaration name plus a short hash of the canonical descriptor.
   * A form that cannot be canonised throws {@link NeoTokenError}.
   *
   * @param type - TypeScript type to generate ID for
   * @returns Unique type ID
   *
   * @example
   * ```typescript
   * // Interface in src/services/ILogger.ts
   * interface ILogger { }
   * const typeId = service.getTypeId(loggerType);
   * // Returns: "ILogger_a1b2c3d4"
   *
   * // Class in src/services/Logger.ts
   * class Logger { }
   * const typeId = service.getTypeId(loggerType);
   * // Returns: "Logger_x9y8z7w6"
   * ```
   */
  getTypeId(type: TypeRef): TokenId {
    const parts = canonicalPartsWith(this.syntax, this.semantics, type, { root: this.root, manifestCache: this.manifestCache, packageCopies: this.packageCopies });
    return this.emit(parts.name, parts.descriptor, parts.published);
  }

  /**
   * Generates a unique type ID from a constructor type.
   *
   * Extracts the instance type from a constructor signature and generates
   * a token ID for it.
   *
   * @param type - Constructor type (e.g., typeof MyClass)
   * @returns Token ID for the instance type
   *
   * @example
   * ```typescript
   * // For: const token = MyClass
   * const type = semantics.typeAt(tokenNode);
   * const tokenId = service.getTypeIdFromConstructor(type);
   * // Returns: "MyClass_a1b2c3d4"
   * ```
   */
  getTypeIdFromConstructor(type: TypeRef, at?: ts.Node): TokenId {
    this.refuseInterfaceToken(type, at);
    const parts = canonicalPartsWith(this.syntax, this.semantics, type, { root: this.root, valueClass: true, manifestCache: this.manifestCache, packageCopies: this.packageCopies });
    return this.emit(parts.name, parts.descriptor, parts.published);
  }

  /**
   * The class-value fallback reads a class. An interface token has no class: its type is the same for every interface,
   * so the fallback would give every one of them one id. A value of that type that no `useInterface<T>()` call was
   * followed from is refused, at the token expression `at`.
   */
  private refuseInterfaceToken(type: TypeRef, at?: ts.Node): void {
    if (!this.isInterfaceTokenType(type, at)) return;
    const text = at === undefined ? undefined : this.syntax.textOf(at);
    throw new NeoTokenError(
      'NEO_TOKEN_UNSUPPORTED',
      `NEO_TOKEN_UNSUPPORTED: ${INTERFACE_TOKEN_UNFOLLOWED}${text === undefined ? '' : ` '${text}'`}: the build cannot follow it to its useInterface<T>() call`,
      { reason: INTERFACE_TOKEN_UNFOLLOWED, node: at },
    );
  }

  /** True when `type` is an `InterfaceToken`: its `__brand` says so. */
  private isInterfaceTokenType(type: TypeRef, at?: ts.Node): boolean {
    // A plain class that writes no `__brand` has none: its type is not asked for it.
    const plain = plainClassOf(this.syntax, this.semantics, type);
    if (plain && !mayDeclare(this.syntax, plain.declaration, '__brand')) return false;
    const brand = this.semantics.propertyOf(type, '__brand');
    const site = (brand === undefined ? undefined : valueDeclarationNode(this.semantics, brand)) ?? at;
    if (!brand || !site) return false;
    const brandType = this.semantics.typeOfSymbol(brand, site);
    return this.semantics.typeIs(brandType, 'stringLiteral') && this.semantics.literalValueOf(brandType) === 'InterfaceToken';
  }

  /**
   * A token constant a package publishes in its tokens manifest: its key, read as `resolve()` reads it, and the `T` of its
   * `InterfaceToken<T>`. `undefined` for any other expression. A constant the manifest does not give is refused. A static,
   * so the public `ClassicTokenResolver` does not list it.
   */
  static publishedInterfaceToken(service: TokenResolverService, node: ts.Expression): { tokenId: TokenId; type: TypeRef | undefined } | undefined {
    if (!service.syntax.is(node, 'Identifier')) return undefined;
    const type = service.semantics.typeAt(node);
    if (!service.isInterfaceTokenType(type, node)) return undefined;
    const published = publishedValueToken(service.syntax, service.semantics, node, service.root, service.manifestCache);
    if (!published) return undefined;
    const carried = service.semantics.propertyOf(type, '__type');
    return {
      tokenId: service.emit(published.name, published.descriptor, published.published),
      type: carried === undefined ? undefined : service.semantics.typeOfSymbol(carried, node),
    };
  }

  private emit(name: string, descriptor: string, published?: PublishedTokenRef): TokenId {
    if (published) {
      const seenKey = `${published.packageName}\0${descriptor}`;
      const previous = this.contracts.get(seenKey);
      if (previous !== undefined && previous !== published.contractVersion) {
        boundaryUnsupported('contract-version', {
          packageName: published.packageName,
          subject: published.contractVersion,
        });
      }
      const expected = `${name}_${HashUtils.hashDescriptor(descriptor, this.hashFn)}`;
      if (published.runtimeKey !== expected) {
        boundaryUnsupported('runtime-key', {
          packageName: published.packageName,
          subject: published.runtimeKey,
        });
      }
      this.contracts.set(seenKey, published.contractVersion);
      this.claimOwner(published.runtimeKey, published.packageName);
      this.claim(published.runtimeKey, descriptor);
      return published.runtimeKey;
    }
    const id = `${name}_${HashUtils.hashDescriptor(descriptor, this.hashFn)}`;
    this.claimOwner(id, 'local');
    this.claim(id, descriptor);
    return id;
  }

  /**
   * Resolves a token ID from any expression node.
   *
   * This is a convenience method that combines multiple resolution strategies:
   * 1. Resolve variable references to initializers
   * 2. Extract token ID from useInterface/useProperty calls
   * 3. Fall back to direct type resolution
   *
   * @param node - Expression node to resolve
   * @returns Token ID or null if not resolvable
   *
   * @example
   * ```typescript
   * // Works with all token types:
   * token: useInterface<ILogger>()          // → "useInterface<ILogger_abc>()"
   * token: UserService                      // → "UserService_def"
   * token: myTokenVariable                  // → resolves to actual token
   * token: TOKENS.Logger                    // → resolves to actual token
   * ```
   */
  resolveTokenId(tokenNode: ts.Expression): TokenId | null {
    // Resolve variable references
    const resolved = this.resolveToInitializer(tokenNode);
    const node = resolved || tokenNode;

    // Case: useInterface<I>()
    if (this.isUseInterfaceCall(node)) {
      return this.extractInterfaceTokenId(node);
    }

    // Case: useProperty<T>(Class, 'prop')
    if (this.isUsePropertyCall(node)) {
      return this.extractPropertyTokenId(node);
    }

    const published = publishedValueToken(this.syntax, this.semantics, tokenNode, this.root, this.manifestCache);
    if (published) return this.emit(published.name, published.descriptor, published.published);

    // Case: Class (direct reference)
    const type = this.semantics.typeAt(tokenNode);
    return this.getTypeIdFromConstructor(type, tokenNode);
  }

  /**
   * Produces a hash-based token ID from a TypeRef, matching the format used
   * when registering tokens in defineBuilderConfig (e.g. "IFoo_a1b2c3d4").
   * Used by DependencyAnalyzer to match constructor parameter types against
   * registered token IDs.
   *
   * Delegates to `getTypeId` to ensure type aliases are handled consistently.
   * The old inline implementation only checked `semantics.symbolOfType(type)`, missing
   * `semantics.aliasOf(type)?.symbol`, which caused validators to produce false-positive
   * "missing dependency" errors for type aliases.
   */
  getHashedTokenIdFromType(type: TypeRef): string {
    return this.getTypeId(type);
  }

  /**
   * Resolves a symbol, following import aliases until the original declaration.
   * Centralises the alias-unwrapping logic used across Analyzer and resolvers.
   *
   * Implemented as an iterative loop to prevent stack overflow on deeply nested
   * re-exports (guarded at 20 hops to handle pathological cases).
   */
  resolveSymbol(symbol: SymbolRef): SymbolRef {
    let current = symbol;
    let depth = 0;
    while (this.semantics.symbolIs(current, 'alias')) {
      if (depth++ > TokenResolverService.MAX_ALIAS_CHAIN_DEPTH) {
        this.logger.warn(
          `[NeoSyringe] resolveSymbol: alias chain exceeded ${TokenResolverService.MAX_ALIAS_CHAIN_DEPTH} hops for symbol '${this.semantics.nameOf(symbol)}'. ` +
          `Resolution truncated — check for circular re-exports.`
        );
        break;
      }
      current = this.semantics.aliasedSymbol(current);
    }
    return current;
  }
}

function escapeParam(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/;/g, '\\;')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}
