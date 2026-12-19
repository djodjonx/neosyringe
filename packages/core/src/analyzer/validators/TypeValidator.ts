import type * as ts from 'typescript';
import type { Syntax } from '../../compiler';
import type { AnalysisError, ConfigGraph, InjectionInfo } from '../types';
import type { IValidator, ValidationContext } from './Validator';
import type { IErrorFormatter } from '../errors/ErrorFormatter';
import { findProperty, findTokenAssignment } from '../utils/PropertyFinder';
import { aliasTargetNode, aliasTypeMismatch } from '../shared/aliasLinks';
import type { TokenResolverService } from '../shared/TokenResolverService';
import { child, children, isKind } from '../shared/syntaxReads';
import type { CompilerTable } from '../compilerTable';

/**
 * Validates type compatibility between tokens and providers.
 * Ensures that the provider implements the interface/class expected by the token.
 */
export class TypeValidator implements IValidator {
  readonly name = 'TypeValidator';

  constructor(
    private readonly syntax: Syntax,
    private checker: ts.TypeChecker,
    private errorFormatter: IErrorFormatter,
    private tokens: TokenResolverService | undefined,
    private readonly table: CompilerTable,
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
    if (!this.table.implementationSymbol(definition)) return null;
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
      || !this.syntax.is(declaration, 'ClassDeclaration')
      || !this.syntax.hasModifier(declaration, 'abstract')
    ) {
      return null;
    }
    const className = child(this.syntax, declaration, 'name');
    return this.errorFormatter.formatAbstractProviderError(
      info,
      (className === undefined ? undefined : this.syntax.literalTextOf(className)) ?? symbol.getName(),
    );
  }

  private instantiatedSymbol(info: InjectionInfo): ts.Symbol | undefined {
    return this.table.implementationSymbol(info.definition);
  }

  /**
   * Extracts the interface type T from the useInterface<T>() call in the injection object.
   * The injection object is { token: useInterface<T>(), provider: Impl }.
   */
  private getTokenType(info: InjectionInfo): ts.Type | null {
    const tokenProp = findTokenAssignment(this.syntax, info.node);
    if (!tokenProp) return null;

    const tokenExpr = child<ts.Expression>(this.syntax, tokenProp, 'initializer');
    if (tokenExpr === undefined || !this.syntax.is(tokenExpr, 'CallExpression')) return null;
    const typeArguments = children<ts.TypeNode>(this.syntax, tokenExpr, 'typeArguments');
    if (typeArguments.length === 0) return null;

    try {
      return this.checker.getTypeFromTypeNode(typeArguments[0]);
    } catch {
      return null;
    }
  }

  private getImplementationType(info: InjectionInfo): ts.Type | null {
    const { definition } = info;
    const implementation = this.table.implementationSymbol(definition);
    if (!implementation) return null;

    // getDeclaredTypeOfSymbol returns the instance type (e.g., ConsoleLogger),
    // whereas getTypeOfSymbolAtLocation returns the constructor type (typeof ConsoleLogger)
    // which is not structurally assignable to an interface.
    return this.checker.getDeclaredTypeOfSymbol(implementation);
  }

  /** The value of the target of an alias must be the value of its token: an instance of the class, the `T` of the interface. */
  private checkAlias(info: InjectionInfo): AnalysisError | null {
    if (!this.tokens || !isKind<ts.ObjectLiteralExpression>(this.syntax, info.node, 'ObjectLiteralExpression')) return null;
    const token = findTokenAssignment(this.syntax, info.node);
    const target = aliasTargetNode(this.syntax, info.node);
    const tokenValue = token && child<ts.Expression>(this.syntax, token, 'initializer');
    if (!tokenValue || !target) return null;
    const mismatch = aliasTypeMismatch(this.syntax, this.checker, this.tokens, tokenValue, target);
    return mismatch ? this.errorFormatter.formatTypeMismatchError(info, mismatch.expected, mismatch.actual) : null;
  }

  private checkFactoryReturn(info: InjectionInfo): AnalysisError | null {
    const tokenType = this.getTokenType(info);
    if (!tokenType) return null;
    if (!isKind<ts.ObjectLiteralExpression>(this.syntax, info.node, 'ObjectLiteralExpression')) return null;
    const providerProp = findProperty(this.syntax, info.node, 'provider');
    const provider = providerProp && child<ts.Expression>(this.syntax, providerProp, 'initializer');
    if (!provider) return null;
    const signatures = this.checker.getTypeAtLocation(provider).getCallSignatures();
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
