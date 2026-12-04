import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import type { AnalysisError, ConfigGraph, InjectionInfo } from '../types';
import type { IValidator, ValidationContext } from './Validator';
import type { IErrorFormatter } from '../errors/ErrorFormatter';
import { findProperty, findTokenAssignment } from '../utils/PropertyFinder';
import { aliasTargetNode, aliasTypeMismatch } from '../shared/aliasLinks';
import type { TokenResolverService } from '../shared/TokenResolverService';

/**
 * Validates type compatibility between tokens and providers.
 * Ensures that the provider implements the interface/class expected by the token.
 */
export class TypeValidator implements IValidator {
  readonly name = 'TypeValidator';

  constructor(
    private checker: ts.TypeChecker,
    private errorFormatter: IErrorFormatter,
    private tokens?: TokenResolverService,
  ) {}

  validate(config: ConfigGraph, _context: ValidationContext): AnalysisError[] {
    const errors: AnalysisError[] = [];

    for (const [_tokenId, info] of config.localInjections) {
      const typeError = this.checkTypeCompatibility(info);
      if (typeError) errors.push(typeError);
    }

    if (config.multiInjections) {
      for (const [_tokenId, infos] of config.multiInjections) {
        for (const info of infos) {
          const typeError = this.checkTypeCompatibility(info);
          if (typeError) errors.push(typeError);
        }
      }
    }

    return errors;
  }

  private checkTypeCompatibility(info: InjectionInfo): AnalysisError | null {
    const { definition } = info;
    const abstractError = this.abstractClassError(info);
    if (abstractError) return abstractError;

    if (definition.type === 'factory') return this.checkFactoryReturn(info);
    if (definition.type === 'alias') return this.checkAlias(info);
    if (!definition.implementationSymbol) return null;
    if (!definition.isInterfaceToken) return null;
    if (definition.type === 'value') return null; // no class to type-check

    const tokenType = this.getTokenType(info);
    if (!tokenType) return null;

    const implType = this.getImplementationType(info);
    if (!implType) return null;

    if (!this.checker.isTypeAssignableTo(implType, tokenType)) {
      const expectedTypeName = this.checker.typeToString(tokenType);
      const actualTypeName = this.checker.typeToString(implType);
      return this.errorFormatter.formatTypeMismatchError(info, expectedTypeName, actualTypeName);
    }

    return null;
  }

  private abstractClassError(info: InjectionInfo): AnalysisError | null {
    const { definition } = info;
    if (definition.type !== 'explicit' && definition.type !== 'autowire') return null;
    const symbol = this.instantiatedSymbol(info);
    const declaration = symbol?.valueDeclaration;
    if (
      !symbol
      || !declaration
      || !TSContext.ts.isClassDeclaration(declaration)
      || (TSContext.ts.getCombinedModifierFlags(declaration) & TSContext.ts.ModifierFlags.Abstract) === 0
    ) {
      return null;
    }
    return this.errorFormatter.formatAbstractProviderError(
      info,
      declaration.name?.text ?? symbol.getName(),
    );
  }

  private instantiatedSymbol(info: InjectionInfo): ts.Symbol | undefined {
    return info.definition.implementationSymbol;
  }

  /**
   * Extracts the interface type T from the useInterface<T>() call in the injection object.
   * The injection object is { token: useInterface<T>(), provider: Impl }.
   */
  private getTokenType(info: InjectionInfo): ts.Type | null {
    const tokenProp = findTokenAssignment(info.node);
    if (!tokenProp) return null;

    const tokenExpr = tokenProp.initializer;
    if (!TSContext.ts.isCallExpression(tokenExpr)) return null;
    if (!tokenExpr.typeArguments || tokenExpr.typeArguments.length === 0) return null;

    try {
      return this.checker.getTypeFromTypeNode(tokenExpr.typeArguments[0]);
    } catch {
      return null;
    }
  }

  private getImplementationType(info: InjectionInfo): ts.Type | null {
    const { definition } = info;
    if (!definition.implementationSymbol) return null;

    // getDeclaredTypeOfSymbol returns the instance type (e.g., ConsoleLogger),
    // whereas getTypeOfSymbolAtLocation returns the constructor type (typeof ConsoleLogger)
    // which is not structurally assignable to an interface.
    return this.checker.getDeclaredTypeOfSymbol(definition.implementationSymbol);
  }

  /** The value of the target of an alias must be the value of its token: an instance of the class, the `T` of the interface. */
  private checkAlias(info: InjectionInfo): AnalysisError | null {
    if (!this.tokens || !TSContext.ts.isObjectLiteralExpression(info.node)) return null;
    const token = findTokenAssignment(info.node);
    const target = aliasTargetNode(info.node);
    if (!token || !target) return null;
    const mismatch = aliasTypeMismatch(this.checker, this.tokens, token.initializer, target);
    return mismatch ? this.errorFormatter.formatTypeMismatchError(info, mismatch.expected, mismatch.actual) : null;
  }

  private checkFactoryReturn(info: InjectionInfo): AnalysisError | null {
    const tokenType = this.getTokenType(info);
    if (!tokenType) return null;
    if (!TSContext.ts.isObjectLiteralExpression(info.node)) return null;
    const providerProp = findProperty(info.node, 'provider');
    if (!providerProp) return null;
    const signatures = this.checker.getTypeAtLocation(providerProp.initializer).getCallSignatures();
    if (signatures.length === 0) return null;
    const rawReturn = this.checker.getReturnTypeOfSignature(signatures[0]);
    if (this.factoryReturnAssignable(rawReturn, tokenType)) return null;
    const returnType = this.unwrapPromiseLike(rawReturn);
    return this.errorFormatter.formatTypeMismatchError(
      info,
      this.checker.typeToString(tokenType),
      this.checker.typeToString(returnType),
    );
  }

  private factoryReturnAssignable(type: ts.Type, tokenType: ts.Type): boolean {
    if (type.isUnion()) {
      const parts = type.types.map((part) => this.unwrapPromiseLike(part));
      return parts.every((part) => this.checker.isTypeAssignableTo(part, tokenType));
    }
    return this.checker.isTypeAssignableTo(this.unwrapPromiseLike(type), tokenType);
  }

  private unwrapPromiseLike(type: ts.Type): ts.Type {
    const symbol = type.aliasSymbol ?? type.getSymbol();
    const name = symbol?.getName();
    if (name !== 'Promise' && name !== 'PromiseLike') return type;
    const args = type.aliasTypeArguments ?? this.checker.getTypeArguments(type as ts.TypeReference);
    return args[0] ?? type;
  }
}
