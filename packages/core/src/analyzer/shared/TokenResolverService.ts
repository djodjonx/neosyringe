import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import { NeoTokenError } from '../errors/NeoTokenError';
import type { TokenId } from '../types';
import { HashUtils } from './HashUtils';
import { type ILogger, consoleLogger } from './Logger';
import { resolveNeoMarker } from './markerProvenance';
import { TOKEN_DESCRIPTOR_SCHEMA, canonicalDescriptor, canonicalParts } from './tokenDescriptor';
import { boundaryUnsupported, publishedValueToken } from './tokensManifest';
import type { ManifestCache, PackageCopies, PublishedTokenRef } from './tokensManifest';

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
 * const service = new TokenResolverService(checker);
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

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly logger: ILogger = consoleLogger,
    options?: { hash?: (value: string) => string },
  ) {
    this.hashFn = options?.hash;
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

  /** Canonical descriptor. Same text as `canonicalDescriptor`, and nothing is claimed. */
  describeType(type: ts.Type): string {
    return canonicalDescriptor(this.checker, type);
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
    let expr = node;

    // Unwrap type assertions, parentheses, and satisfies expressions
    while (
      TSContext.ts.isParenthesizedExpression(expr) ||
      TSContext.ts.isAsExpression(expr) ||
      TSContext.ts.isTypeAssertionExpression(expr) ||
      (TSContext.ts.isSatisfiesExpression && TSContext.ts.isSatisfiesExpression(expr))
    ) {
      expr = expr.expression;
    }

    // If already a call expression, return it
    if (TSContext.ts.isCallExpression(expr)) {
      return expr;
    }

    // Resolve simple identifiers
    if (TSContext.ts.isIdentifier(expr)) {
      return this.resolveIdentifierToInitializer(expr);
    }

    // Resolve property access (e.g., TOKENS.ILogger)
    if (TSContext.ts.isPropertyAccessExpression(expr)) {
      return this.resolvePropertyAccessToInitializer(expr);
    }

    return undefined;
  }

  /**
   * Returns the initializer of a VariableDeclaration, or undefined if the
   * declaration is not a variable or has no initializer.
   */
  private getVariableInitializer(decl: ts.Declaration): ts.Expression | undefined {
    if (TSContext.ts.isVariableDeclaration(decl) && decl.initializer) {
      return decl.initializer;
    }
    return undefined;
  }

  /**
   * Resolves an identifier to its variable initializer.
   *
   * Follows the symbol to its declaration and returns the initializer expression.
   * Handles both local variables and imported symbols.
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
    const symbol = this.checker.getSymbolAtLocation(identifier);
    if (!symbol) return undefined;

    const declarations = symbol.getDeclarations();
    if (!declarations || declarations.length === 0) return undefined;

    const decl = declarations[0];

    // Variable declaration: const x = ...
    const directInit = this.getVariableInitializer(decl);
    if (directInit) return directInit;

    // Import specifier: import { x } from '...'
    if (TSContext.ts.isImportSpecifier(decl)) {
      const importSymbol = this.checker.getSymbolAtLocation(decl.name);
      if (importSymbol) {
        const aliasedSymbol = this.checker.getAliasedSymbol(importSymbol);
        const aliasedDeclarations = aliasedSymbol.getDeclarations();
        if (aliasedDeclarations && aliasedDeclarations.length > 0) {
          return this.getVariableInitializer(aliasedDeclarations[0]);
        }
      }
    }

    return undefined;
  }

  /**
   * Resolves a property access expression to its initializer.
   *
   * Handles cases like `TOKENS.ILogger` where TOKENS is an object literal
   * containing token definitions.
   *
   * @param propertyAccess - Property access expression to resolve
   * @returns Initializer expression or undefined
   *
   * @example
   * ```typescript
   * const TOKENS = {
   *   Logger: useInterface<ILogger>(),
   *   Database: useInterface<IDatabase>()
   * };
   *
   * token: TOKENS.Logger
   * // Resolves to: useInterface<ILogger>()
   * ```
   */
  private resolvePropertyAccessToInitializer(
    propertyAccess: ts.PropertyAccessExpression
  ): ts.Expression | undefined {
    const objectSymbol = this.checker.getSymbolAtLocation(propertyAccess.expression);
    if (!objectSymbol) return undefined;

    // Follow aliases (imports)
    const resolvedSymbol = objectSymbol.flags & TSContext.ts.SymbolFlags.Alias
      ? this.checker.getAliasedSymbol(objectSymbol)
      : objectSymbol;

    const declarations = resolvedSymbol.getDeclarations();
    if (!declarations || declarations.length === 0) return undefined;

    const init = this.getVariableInitializer(declarations[0]);
    if (!init || !TSContext.ts.isObjectLiteralExpression(init)) return undefined;

    // Find the property in the object literal
    const propName = propertyAccess.name.text;
    for (const prop of init.properties) {
      if (
        TSContext.ts.isPropertyAssignment(prop) &&
        TSContext.ts.isIdentifier(prop.name) &&
        prop.name.text === propName
      ) {
        return prop.initializer;
      }
    }

    return undefined;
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
    if (!node || !TSContext.ts.isCallExpression(node)) return false;
    return resolveNeoMarker(this.checker, node) === 'useInterface';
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
    if (!node || !TSContext.ts.isCallExpression(node)) return false;
    return resolveNeoMarker(this.checker, node) === 'useProperty';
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
    if (!node.typeArguments || node.typeArguments.length === 0) {
      const sf = node.getSourceFile();
      const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart());
      throw new Error(
        `useInterface() must have a type argument — e.g. useInterface<IMyService>(). ` +
        `Found at ${sf.fileName}:${line + 1}:${character + 1}`
      );
    }

    const typeNode = node.typeArguments[0];
    const type = this.checker.getTypeFromTypeNode(typeNode);
    return this.getTypeId(type);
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
    if (node.arguments.length < 2) {
      throw new Error('useProperty requires two arguments: (Class, paramName)');
    }

    const classArg = node.arguments[0];
    const nameArg = node.arguments[1];

    if (!TSContext.ts.isIdentifier(classArg)) {
      throw new Error('useProperty first argument must be a class identifier.');
    }

    if (!TSContext.ts.isStringLiteral(nameArg)) {
      throw new Error('useProperty second argument must be a string literal.');
    }

    const paramName = nameArg.text;
    const classType = this.checker.getTypeAtLocation(classArg);
    return this.getPropertyTokenId(classType, paramName);
  }

  /**
   * Property token id: class declaration identity plus the parameter name.
   * Format: `PropertyToken:${className}.${param}_${hash}`.
   */
  getPropertyTokenId(classType: ts.Type, paramName: string): TokenId {
    const classParts = canonicalParts(this.checker, classType, { valueClass: true });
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
  getTypeId(type: ts.Type): TokenId {
    const parts = canonicalParts(this.checker, type, { manifestCache: this.manifestCache, packageCopies: this.packageCopies });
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
   * const type = checker.getTypeAtLocation(tokenNode);
   * const tokenId = service.getTypeIdFromConstructor(type);
   * // Returns: "MyClass_a1b2c3d4"
   * ```
   */
  getTypeIdFromConstructor(type: ts.Type): TokenId {
    const parts = canonicalParts(this.checker, type, { valueClass: true, manifestCache: this.manifestCache, packageCopies: this.packageCopies });
    return this.emit(parts.name, parts.descriptor, parts.published);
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

    const published = publishedValueToken(this.checker, tokenNode, this.manifestCache);
    if (published) return this.emit(published.name, published.descriptor, published.published);

    // Case: Class (direct reference)
    const type = this.checker.getTypeAtLocation(tokenNode);
    return this.getTypeIdFromConstructor(type);
  }

  /**
   * Produces a hash-based token ID from a ts.Type, matching the format used
   * when registering tokens in defineBuilderConfig (e.g. "IFoo_a1b2c3d4").
   * Used by DependencyAnalyzer to match constructor parameter types against
   * registered token IDs.
   *
   * Delegates to `getTypeId` to ensure type aliases are handled consistently.
   * The old inline implementation only checked `type.getSymbol()`, missing
   * `type.aliasSymbol`, which caused validators to produce false-positive
   * "missing dependency" errors for type aliases.
   */
  getHashedTokenIdFromType(type: ts.Type): string {
    return this.getTypeId(type);
  }

  /**
   * Resolves a symbol, following import aliases until the original declaration.
   * Centralises the alias-unwrapping logic used across Analyzer and resolvers.
   *
   * Implemented as an iterative loop to prevent stack overflow on deeply nested
   * re-exports (guarded at 20 hops to handle pathological cases).
   */
  resolveSymbol(symbol: ts.Symbol): ts.Symbol {
    let current = symbol;
    let depth = 0;
    while (current.flags & TSContext.ts.SymbolFlags.Alias) {
      if (depth++ > TokenResolverService.MAX_ALIAS_CHAIN_DEPTH) {
        this.logger.warn(
          `[NeoSyringe] resolveSymbol: alias chain exceeded ${TokenResolverService.MAX_ALIAS_CHAIN_DEPTH} hops for symbol '${symbol.getName()}'. ` +
          `Resolution truncated — check for circular re-exports.`
        );
        break;
      }
      current = this.checker.getAliasedSymbol(current);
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
