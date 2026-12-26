import type { ts } from '../shared/plainFacts';
import { declarationNodes } from '../shared/plainFacts';
import type { Syntax, Semantics, SourceFileRef, SymbolRef, TypeRef } from '../../compiler';
import type { AnalysisContext, TokenId, LocatedError, FactoryDependency } from '../types';
import { NeoTokenError, readingAt } from '../errors/NeoTokenError';
import type { TokenResolverService } from '../shared/TokenResolverService';
import { containerKeyFor, takenExpressionsOf } from '../shared/registrationGraph';
import { genericSpellingOf, readToken } from '../collectors/resolutionUsages';
import { getSimpleName } from '../utils/TokenUtils';
import { resolveNeoMarkerOf } from '../shared/markerProvenance';
import { child, children, parent as optionalParent } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';
import { eachChild, expressionOf, isFunctionLiteral, plainAssignment } from './syntaxReaders';

export interface FactoryContract {
  readonly __factory: true;
  factoryDependencies: FactoryDependency[];
  opaque?: boolean;
  dependenciesWarning?: LocatedError;
  contextErrors?: LocatedError[];
}

/** What the provider of a registration says when it is a factory: async or not, its dependencies, what it takes without declaring it. */
export class FactoryContractReader {
  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    private readonly tokenResolverService: TokenResolverService,
    private readonly context: AnalysisContext,
  ) {}

  isAsyncFunction(node: ts.Expression): boolean {
    const fn = node;
    if (
      isFunctionLiteral(this.syntax, fn) &&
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

  readFactoryContract(
    obj: ts.ObjectLiteralExpression,
    providerNode: ts.Expression | undefined,
    tokenText: string,
    sourceFile: SourceFileRef,
  ): LocatedError | FactoryContract {
    let dependenciesNode: ts.Expression | undefined;
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, obj, 'properties')) {
      const entry = plainAssignment(this.syntax, prop);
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
    if (!dependenciesNode || !isKind(this.syntax, dependenciesNode, 'ArrayLiteralExpression')) {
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
      const declared = { deps: parsed.deps, written: takenExpressionsOf(this.syntax, obj) };
      const contextErrors = this.findUndeclaredContextCalls(providerNode, declared, tokenText, sourceFile);
      if (contextErrors.length > 0) return { __factory: true, factoryDependencies: parsed.deps, contextErrors };
    }
    return { __factory: true, factoryDependencies: parsed.deps };
  }

  private parseFactoryDependencies(
    array: ts.ArrayLiteralExpression,
    obj: ts.ObjectLiteralExpression,
    tokenText: string,
    sourceFile: SourceFileRef,
  ): LocatedError | { __deps: true; deps: FactoryDependency[] } {
    const containerId = this.enclosingContainerId(obj);
    const deps: FactoryDependency[] = [];
    for (const element of children<ts.Expression>(this.syntax, array, 'elements')) {
      if (this.syntax.is(element, 'SpreadElement')) {
        return this.unsupportedDependencies(tokenText, obj, sourceFile);
      }
      if (isKind(this.syntax, element, 'ObjectLiteralExpression')) {
        const tokenExpr = this.allTokenExpression(element);
        if (!tokenExpr) return this.unsupportedDependencies(tokenText, obj, sourceFile);
        const tokenId = readingAt(tokenExpr, () => this.tokenResolverService.resolveTokenId(tokenExpr));
        if (!tokenId) return this.unsupportedDependencies(tokenText, obj, sourceFile);
        deps.push({ tokenId, all: true, source: this.syntax.textOf(tokenExpr), containerId });
        continue;
      }
      const tokenId = readingAt(element, () => this.tokenResolverService.resolveTokenId(element));
      if (!tokenId) return this.unsupportedDependencies(tokenText, obj, sourceFile);
      deps.push({ tokenId, all: false, source: this.syntax.textOf(element), containerId });
    }
    return { __deps: true, deps };
  }

  private allTokenExpression(element: ts.ObjectLiteralExpression): ts.Expression | undefined {
    for (const prop of children<ts.ObjectLiteralElementLike>(this.syntax, element, 'properties')) {
      const entry = plainAssignment(this.syntax, prop);
      if (entry?.name === 'all') return entry.initializer;
    }
    return undefined;
  }

  private unsupportedDependencies(
    tokenText: string,
    obj: ts.ObjectLiteralExpression,
    sourceFile: SourceFileRef,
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
      if (isKind(this.syntax, current, 'CallExpression') && this.isConfigCallee(current)) {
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
    sourceFile: SourceFileRef,
  ): LocatedError | undefined {
    if (!isFunctionLiteral(this.syntax, providerNode)) {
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
      eachChild(this.syntax, node, visit);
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
   * parameter (a nested function included, a shadowing parameter not) whose token the factory does not declare, or declares
   * in the other spelling. A token
   * the build cannot read, a list that is not a literal, a helper, a destructured parameter and an alias of the context
   * stay with the run time guard.
   */
  private findUndeclaredContextCalls(
    providerNode: ts.Expression,
    { deps, written }: { deps: readonly FactoryDependency[]; written: readonly ts.Expression[] },
    tokenText: string,
    sourceFile: SourceFileRef,
  ): LocatedError[] {
    if (!isFunctionLiteral(this.syntax, providerNode)) return [];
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
      if (method === 'resolve' ? entries.length > 0 : declaredAll) {
        const listedAs = this.listedOtherwise(token, tokenId, written);
        if (listedAs === undefined) return;
        const message = `NEO_UNDECLARED_FACTORY_DEP: factory '${tokenText}' resolves '${this.syntax.textOf(token)}', which dependencies lists as ${listedAs}.`;
        errors.push(this.contextCallError(message, node, sourceFile, { reason: 'other-spelling', tokenText: tokenId }));
        return;
      }
      const tokenSource = this.syntax.textOf(token);
      const message = entries.length === 0
        ? `NEO_UNDECLARED_FACTORY_DEP: factory '${tokenText}' resolves '${tokenSource}', which is not in its dependencies.`
        : `NEO_UNDECLARED_FACTORY_DEP: factory '${tokenText}' calls resolveAll on '${tokenSource}', which dependencies lists without { all }.`;
      errors.push(this.contextCallError(message, node, sourceFile, { reason: 'undeclared-token', tokenText: tokenSource }));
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
      eachChild(this.syntax, node, visit);
    };
    visit(this.bodyOf(providerNode));
    return errors;
  }

  private contextCallError(
    message: string,
    node: ts.Node,
    sourceFile: SourceFileRef,
    context: NonNullable<LocatedError['context']>,
  ): LocatedError {
    return { type: 'unsupported', code: 'NEO_UNDECLARED_FACTORY_DEP', message, node, sourceFile, context };
  }

  /**
   * How `dependencies` writes a class with type parameters that a context call writes the other way: the context answers the
   * spelling it lists, and throws on the other. `undefined` when one entry writes it as the call does.
   */
  private listedOtherwise(token: ts.Expression, tokenId: TokenId, listed: readonly ts.Expression[]): string | undefined {
    const reads = { syntax: this.syntax, semantics: this.semantics, tokens: this.tokenResolverService };
    const spelling = genericSpellingOf(reads, token);
    if (spelling === undefined) return undefined;
    const matches = listed.some((entry) => readToken(entry, reads.tokens).tokenId === tokenId && genericSpellingOf(reads, entry) === spelling);
    if (matches) return undefined;
    const name = getSimpleName(tokenId);
    return spelling === 'interface' ? `the class ${name}` : `useInterface<${name}>()`;
  }

  /**
   * True only for an arrow or a function expression that takes nothing and never reads `arguments`.
   * An identifier provider and a hand-built graph leave the flag unset, so they keep the lease.
   */
  factoryParameterless(provider: ts.Expression | undefined): true | undefined {
    if (!provider) return undefined;
    if (!isFunctionLiteral(this.syntax, provider)) return undefined;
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
      eachChild(this.syntax, node, visit);
    };
    visit(body);
    return found;
  }

  private factoryParameterSymbol(provider: ts.ArrowFunction | ts.FunctionExpression): SymbolRef | undefined {
    const param = children<ts.ParameterDeclaration>(this.syntax, provider, 'parameters')[0];
    const name = param && child<ts.BindingName>(this.syntax, param, 'name');
    if (!isKind(this.syntax, name, 'Identifier')) return undefined;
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
    if (isKind(this.syntax, current, 'CallExpression')) return this.isConfigCallee(current);
    if (!this.syntax.is(current, 'Identifier')) return false;
    const symbol = this.semantics.symbolAt(current);
    const decl = symbol ? declarationNodes(this.semantics, symbol)[0] : undefined;
    const initializer = decl && this.syntax.is(decl, 'VariableDeclaration') ? child<ts.Expression>(this.syntax, decl, 'initializer') : undefined;
    if (!initializer) return false;
    return this.initializerIsConfigCall(initializer, depth + 1);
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
}
