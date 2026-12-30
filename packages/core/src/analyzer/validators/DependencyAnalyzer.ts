import type { Syntax, SymbolRef, TypeRef } from '../../compiler';
import type { ts } from '../shared/plainFacts';
import { child, children } from '../shared/syntaxReads';
import type {
  ConstructorDiagnostic,
  ConstructorSignature,
  DependencyEdge,
  TokenId,
  ServiceDefinition,
} from '../types';
import { getSimpleName } from '../utils/TokenUtils';
import { declaredNameOf, parameterKindOf, type ParameterKind } from '../shared/parameterKind';
import {
  declarationNameOf,
  declaredFactoryEdges,
  providerClassOf,
  readConstructorsAhead,
  readParameters,
  providerExpressionOf,
  resolveConstructorSignature,
  takenExpressionsOf,
  unreadableProviderDiagnostic,
} from '../shared/registrationGraph';
import { declarationNodes } from '../shared/plainFacts';
import { NeoTokenError } from '../errors/NeoTokenError';
import { TokenResolverService } from '../shared/TokenResolverService';
import type { CompilerTable } from '../compilerTable';
import type { Semantics } from '../../compiler';
import { isKind } from '../shared/nodeKinds';
import { typeLabelOf } from '../shared/tokenLabel';

/** What an error says of a parameter: read only once its dependency is missing. */
export interface ParameterFacts {
  /** The class a `useProperty` can name. */
  className?: string;
  kind?: ParameterKind;
  /** The declared name of the type, else what the parameter writes. */
  typeName?: string;
  /** `Repo<O>`, when the parameter writes type arguments of a type that is no class. */
  typeLabel?: string;
  /** The type, when it is a class. */
  classType?: ClassTypeFacts;
}

/** A dependency whose type is a class. */
export interface ClassTypeFacts {
  /** The type as the compiler prints it, with its type arguments. */
  text: string;
  /** The token of the class itself, with no type argument. */
  token: TokenId;
}

/**
 * Analyzes class constructors and factory functions to extract required dependencies.
 */
export class DependencyAnalyzer {
  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    private readonly tokenResolverService: TokenResolverService,
    /** The symbols and nodes of the definitions this analyzer is asked about. */
    private readonly table: CompilerTable,
  ) {}

  /**
   * Extracts all dependencies required by a service definition.
   * @param definition - Service definition to analyze
   * @param knownTokenIds - Optional set of registered token IDs. When provided,
   *   constructor params whose PropertyToken (PropertyToken:ClassName.paramName)
   *   is present in this set are resolved to that property token ID instead of
   *   the bare TypeScript type. This prevents false-positive "missing dependency"
   *   errors for primitive params covered by useProperty registrations.
   */
  getRequiredDependencies(
    definition: ServiceDefinition,
    knownTokenIds?: Set<TokenId>
  ): TokenId[] {
    if (definition.type === 'factory') {
      return declaredFactoryEdges(definition);
    }

    // An alias has one required dependency: its target. Missing providers, cycles, retention and ordering follow.
    if (definition.type === 'alias') return this.readSignature(definition, knownTokenIds).edges.map((edge) => edge.tokenId);

    // No implementation symbol means no dependencies to analyze
    if (!this.table.implementationSymbol(definition)) {
      return [];
    }

    return this.readSignature(definition, knownTokenIds).edges.map((edge) => edge.tokenId);
  }

  /**
   * The name of the class a collected definition provides, as its symbol spells it: the declared name for a default
   * export, `written` (the text of its registration) when that class has none.
   */
  implementationNameOf(definition: ServiceDefinition, written?: string): string | undefined {
    const symbol = this.table.implementationSymbol(definition);
    return symbol === undefined ? undefined : this.nameOfSymbol(symbol) ?? written;
  }

  /** The class a container asks its parent for: the token, else the provider. `undefined` for a token that is an id. */
  classTokenOf(definition: ServiceDefinition): SymbolRef | undefined {
    if (definition.isInterfaceToken || definition.isValueToken) return undefined;
    return this.table.tokenSymbol(definition) ?? this.table.implementationSymbol(definition);
  }

  /** The file of the declaration of a token the collection computed: see `TokenResolverService.declaredIn`. */
  declaredIn(tokenId: TokenId): string | undefined {
    return TokenResolverService.declaredIn(this.tokenResolverService, tokenId);
  }

  /** The name a message gives the token of a registration. Only a default export reads more than the token id. */
  tokenNameOf(definition: ServiceDefinition, written?: string): string {
    const name = getSimpleName(definition.tokenId);
    if (name !== 'default') return name;
    const symbol = this.table.tokenSymbol(definition)
      ?? (definition.isInterfaceToken ? undefined : this.table.implementationSymbol(definition));
    return (symbol && this.nameOfSymbol(symbol)) ?? written ?? name;
  }

  /**
   * The name of a default export a factory or an alias takes: it has no parameter to read, so the expression that names
   * it is read again. `registration` is the object literal. A class with no name is called by that expression.
   */
  takenNameOf(registration: ts.Node, definition: ServiceDefinition, tokenId: TokenId): string | undefined {
    for (const expression of takenExpressionsOf(this.syntax, registration)) {
      if (this.tokenResolverService.resolveTokenId(expression) !== tokenId) continue;
      const symbol = this.takenSymbolOf(expression);
      return (symbol && this.nameOfSymbol(symbol)) ?? this.syntax.textOf(expression);
    }
    // A list the registration does not write in place: what the analysis copied of it.
    return definition.factoryDependencies?.find((dependency) => dependency.tokenId === tokenId)?.source;
  }

  /** The class a factory or an alias takes under `tokenId`, read from the expression that names it. */
  takenClassOf(registration: ts.Node, tokenId: TokenId): ClassTypeFacts | undefined {
    const expression = takenExpressionsOf(this.syntax, registration)
      .find((candidate) => this.tokenResolverService.resolveTokenId(candidate) === tokenId);
    const type = expression && this.takenTypeOf(expression);
    return type && this.classTypeOf(type);
  }

  /** `Repo<O>` of a factory entry or of an alias target, as the collection read it. None for a default export. */
  takenLabelOf(definition: ServiceDefinition, tokenId: TokenId): string | undefined {
    if (getSimpleName(tokenId) === 'default') return undefined;
    if (definition.type === 'alias') return definition.aliasTarget?.typeLabel;
    return definition.factoryDependencies?.find((dependency) => dependency.tokenId === tokenId)?.typeLabel;
  }

  private takenSymbolOf(expression: ts.Expression): SymbolRef | undefined {
    const type = this.takenTypeOf(expression);
    return type && this.semantics.symbolOfType(type);
  }

  /** The type of the interface or of the class an expression that names a token stands for. */
  private takenTypeOf(expression: ts.Expression): TypeRef | undefined {
    const resolved = this.tokenResolverService.resolveToInitializer(expression);
    if (this.tokenResolverService.isUseInterfaceCall(resolved)) {
      const [typeNode] = children<ts.TypeNode>(this.syntax, resolved, 'typeArguments');
      return typeNode && this.semantics.typeFromTypeNode(typeNode);
    }
    const [construct] = this.semantics.signaturesOf(this.semantics.typeAt(expression), 'construct');
    return construct && this.semantics.returnTypeOf(construct);
  }

  private nameOfSymbol(symbol: SymbolRef): string | undefined {
    return declaredNameOf(this.syntax, this.semantics, this.tokenResolverService.resolveSymbol(symbol));
  }

  private classTypeOf(type: TypeRef): ClassTypeFacts | undefined {
    const symbol = this.semantics.symbolOfType(this.semantics.nonNullable(type));
    if (!symbol || !this.semantics.symbolIs(symbol, 'class')) return undefined;
    try {
      return {
        text: this.semantics.typeText(type),
        token: this.tokenResolverService.getTypeIdFromConstructor(this.semantics.typeOfSymbol(symbol)),
      };
    } catch (error) {
      // A package can publish `useInterface<Repo<User>>()`, never the class: it is no token here.
      if (error instanceof NeoTokenError) return undefined;
      throw error;
    }
  }

  /** Reads the constructor again for one parameter. */
  parameterFacts(definition: ServiceDefinition, paramName: string): ParameterFacts {
    const implementation = this.table.implementationSymbol(definition);
    if (!implementation) return {};
    const reading = providerClassOf(this.syntax, this.semantics, implementation);
    if (reading.kind !== 'class') return {};
    const facts: ParameterFacts = { className: declarationNameOf(this.syntax, reading.node) };
    readParameters(this.syntax, this.semantics, this.tokenResolverService, reading.node, (name, type, declaration) => {
      if (name !== paramName) return;
      facts.kind = parameterKindOf(this.semantics, type, false);
      facts.classType = this.classTypeOf(type);
      const symbol = this.semantics.symbolOfType(type);
      const annotation = declaration && child<ts.TypeNode>(this.syntax, declaration, 'type');
      facts.typeName = (symbol && this.nameOfSymbol(symbol)) ?? (annotation && this.syntax.textOf(annotation));
      // A class has its own message for its type arguments.
      if (facts.classType === undefined) facts.typeLabel = typeLabelOf(this.syntax, annotation);
    });
    return facts;
  }

  /**
   * Asks the checker once for what the edges of these definitions will read: the constructors of the classes they provide.
   * The edges asked after it find the answers on the view.
   */
  readAhead(definitions: readonly ServiceDefinition[]): void {
    const classes = definitions.flatMap((definition) => {
      if (definition.type === 'alias' || definition.type === 'factory' || definition.type === 'value') return [];
      const symbol = this.table.implementationSymbol(definition);
      const declaration = symbol && declarationNodes(this.semantics, symbol).find((candidate) => isKind(this.syntax, candidate, 'ClassDeclaration'));
      return declaration ? [declaration] : [];
    });
    readConstructorsAhead(this.syntax, this.semantics, classes);
  }

  /** Constructor edges, including inherited parameters and kept positions. */
  edgesFor(definition: ServiceDefinition, knownTokenIds?: Set<TokenId>): DependencyEdge[] {
    return this.readSignature(definition, knownTokenIds).edges;
  }

  /**
   * Returns the subset of a service's required dependencies that are optional —
   * the constructor parameter is marked `?`, typed `T | undefined`, or has an
   * initializer. These are exempt from "missing dependency" diagnostics.
   */
  getOptionalDependencyIds(definition: ServiceDefinition, knownTokenIds?: Set<TokenId>): Set<TokenId> {
    const optional = new Set<TokenId>();
    for (const edge of this.readSignature(definition, knownTokenIds).edges) {
      if (edge.optional) optional.add(edge.tokenId);
    }
    return optional;
  }

  /** Constructor shapes this registration cannot treat as zero dependencies. */
  constructorDiagnostics(definition: ServiceDefinition, knownTokenIds?: Set<TokenId>): ConstructorDiagnostic[] {
    return this.readSignature(definition, knownTokenIds).diagnostics;
  }

  private readSignature(
    definition: ServiceDefinition,
    knownTokenIds?: Set<TokenId>,
  ): ConstructorSignature {
    if (definition.type === 'alias') {
      const target = definition.aliasTarget;
      const edges: DependencyEdge[] = target === undefined
        ? []
        : [{ tokenId: target.tokenId, paramIndex: 0, optional: false, multi: false, origin: 'declared' }];
      return { edges, diagnostics: [] };
    }
    const implementation = this.table.implementationSymbol(definition);
    if (definition.type === 'factory' || definition.type === 'value' || !implementation) {
      return { edges: [], diagnostics: [] };
    }
    const reading = providerClassOf(this.syntax, this.semantics, implementation);
    if (reading.kind === 'unreadable') {
      const registration = this.table.registrationNode(definition);
      const provider = definition.type === 'explicit' && registration ? providerExpressionOf(this.syntax, registration) : undefined;
      return { edges: [], diagnostics: provider ? [unreadableProviderDiagnostic(this.syntax, provider)] : [] };
    }
    if (reading.kind === 'none') return { edges: [], diagnostics: [] };
    const classDecl = reading.node;
    return resolveConstructorSignature(this.syntax, this.semantics, this.tokenResolverService, classDecl, knownTokenIds);
  }
}
