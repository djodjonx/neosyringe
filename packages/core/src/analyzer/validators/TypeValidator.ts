import type { ts } from '../shared/plainFacts';
import { valueDeclarationNode } from '../shared/plainFacts';
import type { Syntax } from '../../compiler';
import type { LocatedError, ConfigGraph, InjectionInfo } from '../types';
import type { IValidator, ValidationContext } from './Validator';
import type { IErrorFormatter } from '../errors/ErrorFormatter';
import { findProperty, findTokenAssignment } from '../utils/PropertyFinder';
import { abstractTokenMismatch, aliasTargetNode, aliasTypeMismatch } from '../shared/aliasLinks';
import { providerRefusal } from '../shared/genericProvider';
import { TokenResolverService } from '../shared/TokenResolverService';
import { child, children } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';
import type { CompilerTable } from '../compilerTable';
import type { Semantics, SymbolRef, TypeRef } from '../../compiler';

/**
 * Validates type compatibility between tokens and providers.
 * Ensures that the provider implements the interface/class expected by the token.
 */
export class TypeValidator implements IValidator {
  readonly name = 'TypeValidator';

  constructor(
    private readonly syntax: Syntax,
    private semantics: Semantics,
    private errorFormatter: IErrorFormatter,
    private tokens: TokenResolverService | undefined,
    private readonly table: CompilerTable,
  ) {}

  validate(config: ConfigGraph, _context: ValidationContext): LocatedError[] {
    const errors: LocatedError[] = [];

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

  private checkTypeCompatibility(info: InjectionInfo): LocatedError | null {
    const { definition } = info;
    const abstractError = this.abstractClassError(info);
    if (abstractError) return abstractError;

    if (definition.type === 'factory') return this.checkFactoryReturn(info);
    if (definition.type === 'alias') return this.checkAlias(info);
    if (!this.table.implementationSymbol(definition)) return null;
    if (definition.type === 'value') return null; // no class to type-check
    if (!definition.isInterfaceToken) return this.checkAbstractToken(info);

    const tokenType = this.getTokenType(info);
    if (!tokenType) return null;

    const implType = this.getImplementationType(info);
    if (!implType) return null;

    const refusal = providerRefusal(this.syntax, this.semantics, implType, tokenType);
    if (!refusal) return null;
    const expectedTypeName = this.semantics.typeText(tokenType);
    const actualTypeName = this.semantics.typeText(implType);
    return this.errorFormatter.formatTypeMismatchError(info, expectedTypeName, actualTypeName, refusal.member);
  }

  /** A class provider must have the shape of its abstract class token. */
  private checkAbstractToken(info: InjectionInfo): LocatedError | null {
    if (!isKind(this.syntax, info.node, 'ObjectLiteralExpression')) return null;
    const token = findTokenAssignment(this.syntax, info.node);
    const provider = findProperty(this.syntax, info.node, 'provider');
    const tokenValue = token && child<ts.Expression>(this.syntax, token, 'initializer');
    const providerValue = provider && child<ts.Expression>(this.syntax, provider, 'initializer');
    if (!tokenValue || !providerValue) return null;
    const mismatch = abstractTokenMismatch(this.syntax, this.semantics, tokenValue, providerValue);
    return mismatch ? this.errorFormatter.formatTypeMismatchError(info, mismatch.expected, mismatch.actual) : null;
  }

  private abstractClassError(info: InjectionInfo): LocatedError | null {
    const { definition } = info;
    if (definition.type !== 'explicit' && definition.type !== 'autowire') return null;
    const symbol = this.instantiatedSymbol(info);
    const declaration = symbol === undefined ? undefined : valueDeclarationNode(this.semantics, symbol);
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
      (className === undefined ? undefined : this.syntax.literalTextOf(className)) ?? this.semantics.nameOf(symbol),
    );
  }

  private instantiatedSymbol(info: InjectionInfo): SymbolRef | undefined {
    return this.table.implementationSymbol(info.definition);
  }

  /**
   * The `T` of the `useInterface<T>()` call the token of a registration comes from: written in place, held by a const of this
   * file or of another one, or by a member of an object of tokens.
   */
  private getTokenType(info: InjectionInfo): TypeRef | null {
    const tokenProp = findTokenAssignment(this.syntax, info.node);
    if (!tokenProp) return null;

    const written = child<ts.Expression>(this.syntax, tokenProp, 'initializer');
    if (written === undefined) return null;
    const followed = this.syntax.is(written, 'CallExpression') ? undefined : this.tokens?.resolveToInitializer(written);
    const isInterfaceCall = this.tokens?.isUseInterfaceCall(followed) ?? false;
    const published = isInterfaceCall || !this.tokens ? undefined : TokenResolverService.publishedInterfaceToken(this.tokens, written);
    if (published) return published.type ?? null;
    // The parser checks a followed `useProperty<T>()` itself.
    const call = isInterfaceCall ? followed! : written;
    if (!this.syntax.is(call, 'CallExpression')) return null;
    const typeArguments = children<ts.TypeNode>(this.syntax, call, 'typeArguments');
    if (typeArguments.length === 0) return null;

    try {
      return this.semantics.typeFromTypeNode(typeArguments[0]);
    } catch {
      return null;
    }
  }

  private getImplementationType(info: InjectionInfo): TypeRef | null {
    const { definition } = info;
    const implementation = this.table.implementationSymbol(definition);
    if (!implementation) return null;

    // getDeclaredTypeOfSymbol returns the instance type (e.g., ConsoleLogger),
    // whereas getTypeOfSymbolAtLocation returns the constructor type (typeof ConsoleLogger)
    // which is not structurally assignable to an interface.
    return this.semantics.declaredTypeOf(implementation);
  }

  /** The value of the target of an alias must be the value of its token: an instance of the class, the `T` of the interface. */
  private checkAlias(info: InjectionInfo): LocatedError | null {
    if (!this.tokens || !isKind(this.syntax, info.node, 'ObjectLiteralExpression')) return null;
    const token = findTokenAssignment(this.syntax, info.node);
    const target = aliasTargetNode(this.syntax, info.node);
    const tokenValue = token && child<ts.Expression>(this.syntax, token, 'initializer');
    if (!tokenValue || !target) return null;
    const mismatch = aliasTypeMismatch(this.syntax, this.semantics, this.tokens, tokenValue, target);
    return mismatch ? this.errorFormatter.formatTypeMismatchError(info, mismatch.expected, mismatch.actual) : null;
  }

  private checkFactoryReturn(info: InjectionInfo): LocatedError | null {
    const tokenType = this.getTokenType(info);
    if (!tokenType) return null;
    if (!isKind(this.syntax, info.node, 'ObjectLiteralExpression')) return null;
    const providerProp = findProperty(this.syntax, info.node, 'provider');
    const provider = providerProp && child<ts.Expression>(this.syntax, providerProp, 'initializer');
    if (!provider) return null;
    const signatures = this.semantics.signaturesOf(this.semantics.typeAt(provider), 'call');
    if (signatures.length === 0) return null;
    const rawReturn = this.semantics.returnTypeOf(signatures[0]);
    if (this.factoryReturnAssignable(rawReturn, tokenType)) return null;
    const returnType = this.unwrapPromiseLike(rawReturn);
    return this.errorFormatter.formatTypeMismatchError(
      info,
      this.semantics.typeText(tokenType),
      this.semantics.typeText(returnType),
    );
  }

  private factoryReturnAssignable(type: TypeRef, tokenType: TypeRef): boolean {
    if (this.semantics.typeIs(type, 'union')) {
      const parts = this.semantics.partsOf(type).map((part) => this.unwrapPromiseLike(part));
      return parts.every((part) => this.semantics.isAssignable(part, tokenType));
    }
    return this.semantics.isAssignable(this.unwrapPromiseLike(type), tokenType);
  }

  private unwrapPromiseLike(type: TypeRef): TypeRef {
    const symbol = this.semantics.aliasOf(type)?.symbol ?? this.semantics.symbolOfType(type);
    const name = symbol === undefined ? undefined : this.semantics.nameOf(symbol);
    if (name !== 'Promise' && name !== 'PromiseLike') return type;
    const args = this.semantics.aliasOf(type)?.typeArguments ?? this.semantics.typeArgumentsOf(type);
    return args[0] ?? type;
  }
}
