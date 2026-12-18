import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import type {
  ConstructorDiagnostic,
  ConstructorSignature,
  DependencyEdge,
  ServiceDefinition,
  TokenId,
} from '../types';
import { NeoTokenError } from '../errors/NeoTokenError';
import { HashUtils } from './HashUtils';
import { declarationOrigin } from './tokenDescriptor';
import type { TokenResolverService } from './TokenResolverService';

interface ParameterSlot {
  name: string;
  declaration: ts.ParameterDeclaration | undefined;
  type: ts.Type | undefined;
  index: number;
}

/** `${project-relative POSIX path}:${node start}`. Stable across two runs of one program. */
export function registrationIdFor(file: ts.SourceFile, node: ts.Node, root: string): string {
  return `${declarationOrigin(file.fileName, root)}:${node.getStart()}`;
}

/**
 * Hash of the project-relative POSIX path, the call position and the config text.
 * The container name is not an input. The result is not an absolute path.
 */
export function containerKeyFor(node: ts.Node, root: string): string {
  const sourceFile = node.getSourceFile();
  return HashUtils.generateContainerId(
    declarationOrigin(sourceFile.fileName, root),
    node.getStart(),
    node.getText(),
  );
}

/**
 * Expression that reads a useValue once.
 * A direct value names a const. A partial reads the `extends` expression the consumer wrote.
 */
export function valueCaptureFor(
  containerKey: string | undefined,
  index: number,
  partialBinding?: string,
): string | undefined {
  if (partialBinding) return `${partialBinding}.injections[${index}].useValue`;
  const safe = (containerKey ?? 'value').replace(/[^A-Za-z0-9_]/g, '_');
  return `__neoCapture_${safe}_${index}`;
}

/** A spread shifts runtime indexes, so a partial useValue capture would read the wrong element. */
export function partialInjectionsSpreadError(
  elements: readonly ts.Expression[],
): { code: 'NEO_CONFIG_UNSUPPORTED'; message: string; node: ts.Node } | undefined {
  let spread: ts.Node | undefined;
  let useValue = false;
  for (const element of elements) {
    if (TSContext.ts.isSpreadElement(element)) spread = element;
    if (!TSContext.ts.isObjectLiteralExpression(element)) continue;
    for (const prop of element.properties) {
      if (!TSContext.ts.isPropertyAssignment(prop) || !TSContext.ts.isIdentifier(prop.name)) continue;
      if (prop.name.text === 'useValue') useValue = true;
    }
  }
  if (!spread || !useValue) return undefined;
  return {
    code: 'NEO_CONFIG_UNSUPPORTED',
    message: 'NEO_CONFIG_UNSUPPORTED: a partial injections array with useValue cannot contain a spread. The capture index would not match the array at runtime.',
    node: spread,
  };
}

/** Owns the registration in `containerKey`. A value records that key as its capture. */
export function stampRegistration(
  definition: ServiceDefinition,
  node: ts.Node,
  containerKey: string | undefined,
  root: string,
): void {
  definition.registrationId = registrationIdFor(node.getSourceFile(), node, root);
  if (definition.ownership !== 'borrowed') definition.ownership = 'owned';
  if (definition.type === 'value') {
    definition.capturedInContainerId = containerKey;
  }
}

/** Token ids a factory declared. Both the legacy resolver and the modular analyzer read this. */
export function declaredFactoryEdges(definition: ServiceDefinition): TokenId[] {
  if (definition.type !== 'factory') return [];
  const ids: TokenId[] = [];
  for (const dep of definition.factoryDependencies ?? []) {
    if (!ids.includes(dep.tokenId)) ids.push(dep.tokenId);
  }
  return ids;
}

/** A class the build can read: a declaration, or a class expression held by a const. */
export type ClassLike = ts.ClassDeclaration | ts.ClassExpression;

/** The const a class expression is the initializer of, or `undefined` for any other position. */
function holdingConst(expression: ts.ClassExpression): ts.VariableDeclaration | undefined {
  const holder = expression.parent;
  if (!TSContext.ts.isVariableDeclaration(holder) || holder.initializer !== expression) return undefined;
  if (!TSContext.ts.isIdentifier(holder.name)) return undefined;
  const list = holder.parent;
  if (!TSContext.ts.isVariableDeclarationList(list)) return undefined;
  return (list.flags & TSContext.ts.NodeFlags.Const) !== 0 ? holder : undefined;
}

/** The name the class answers to: a class expression answers to the const that holds it, a declaration to its own. */
export function classNameOf(classDecl: ClassLike): string {
  if (TSContext.ts.isClassExpression(classDecl)) {
    const holder = holdingConst(classDecl);
    if (holder && TSContext.ts.isIdentifier(holder.name)) return holder.name.text;
  }
  return classDecl.name?.text ?? 'Anonymous';
}

/** The name node whose symbol is the class value: the class name, or the name of the const that holds it. */
function classNameNode(classDecl: ClassLike): ts.Identifier | undefined {
  if (classDecl.name) return classDecl.name;
  if (!TSContext.ts.isClassExpression(classDecl)) return undefined;
  const holder = holdingConst(classDecl);
  return holder && TSContext.ts.isIdentifier(holder.name) ? holder.name : undefined;
}

/**
 * The instance type a property token is keyed on. A class expression has none: a property token names a class
 * declaration, so no `useProperty` reaches a parameter of a class expression.
 */
function instanceTypeOf(checker: ts.TypeChecker, classDecl: ClassLike): ts.Type | undefined {
  if (TSContext.ts.isClassExpression(classDecl)) return undefined;
  return classDecl.name ? checker.getTypeAtLocation(classDecl.name) : undefined;
}

/** What the build can read of a provider symbol: a class, nothing to read, or a value whose constructor it cannot read. */
export type ProviderClass =
  | { kind: 'class'; node: ClassLike }
  | { kind: 'unreadable' }
  | { kind: 'none' };

/**
 * A class declaration, or a class expression that is the initializer of a const, is read like a class.
 * Any other value (a mixin call, an alias of a class, a declared constructor type) is unreadable, unless its type
 * is a constructor with no parameter: nothing to inject, so nothing to read. A symbol with no value has no constructor.
 */
export function providerClassOf(checker: ts.TypeChecker, symbol: ts.Symbol): ProviderClass {
  const declarations = symbol.getDeclarations() ?? [];
  const declaration = declarations.find((candidate) => TSContext.ts.isClassDeclaration(candidate));
  if (declaration) return { kind: 'class', node: declaration as ts.ClassDeclaration };
  for (const candidate of declarations) {
    if (
      TSContext.ts.isVariableDeclaration(candidate)
      && candidate.initializer
      && TSContext.ts.isClassExpression(candidate.initializer)
      && holdingConst(candidate.initializer) === candidate
    ) {
      return { kind: 'class', node: candidate.initializer };
    }
  }
  if ((symbol.flags & TSContext.ts.SymbolFlags.Value) === 0 || declarations.length === 0) return { kind: 'none' };
  const at = symbol.valueDeclaration ?? declarations[0];
  if (!at) return { kind: 'none' };
  const signatures = checker.getTypeOfSymbolAtLocation(symbol, at).getConstructSignatures();
  const parameterless = signatures.length > 0 && signatures.every((signature) => signature.getParameters().length === 0);
  return parameterless ? { kind: 'none' } : { kind: 'unreadable' };
}

/** The `provider` expression of a registration object literal. */
export function providerExpressionOf(registration: ts.Node): ts.Expression | undefined {
  if (!TSContext.ts.isObjectLiteralExpression(registration)) return undefined;
  for (const property of registration.properties) {
    if (
      TSContext.ts.isPropertyAssignment(property)
      && TSContext.ts.isIdentifier(property.name)
      && property.name.text === 'provider'
    ) {
      return property.initializer;
    }
  }
  return undefined;
}

/** The refusal of a provider whose constructor the build cannot read. The node is the `provider` expression. */
export function unreadableProviderDiagnostic(provider: ts.Node): ConstructorDiagnostic {
  return {
    code: 'NEO_CONFIG_UNSUPPORTED',
    message: `NEO_CONFIG_UNSUPPORTED: provider '${provider.getText()}' is not a class declaration or a const class expression, so its constructor cannot be read. Use a class declaration, or register it with useFactory: true.`,
    node: provider,
  };
}

/**
 * Effective construct signature for `classDecl`.
 * A class with no constructor of its own inherits the base signature, with
 * generic arguments already substituted by the TypeChecker. An own constructor
 * contributes only its own parameters.
 */
export function resolveConstructorSignature(
  checker: ts.TypeChecker,
  tokens: TokenResolverService,
  classDecl: ClassLike,
  knownTokenIds?: Set<TokenId>,
): ConstructorSignature {
  const className = classNameOf(classDecl);
  const instanceType = instanceTypeOf(checker, classDecl);
  const ownCtor = implementationConstructor(classDecl);
  if (!ownCtor) {
    return inheritedConstructorSignature(checker, tokens, classDecl, knownTokenIds, className, instanceType);
  }
  return signatureFromSlots(
    checker,
    tokens,
    slotsFromConstructor(checker, ownCtor),
    'declared',
    className,
    instanceType,
    knownTokenIds,
  );
}

function implementationConstructor(classDecl: ClassLike): ts.ConstructorDeclaration | undefined {
  const constructors = classDecl.members.filter((member) =>
    TSContext.ts.isConstructorDeclaration(member),
  ) as ts.ConstructorDeclaration[];
  if (constructors.length === 0) return undefined;
  return constructors.find((constructor) => constructor.body !== undefined) ?? constructors[constructors.length - 1];
}

function inheritedConstructorSignature(
  checker: ts.TypeChecker,
  tokens: TokenResolverService,
  classDecl: ClassLike,
  knownTokenIds: Set<TokenId> | undefined,
  className: string,
  instanceType: ts.Type | undefined,
): ConstructorSignature {
  const nameNode = classNameNode(classDecl);
  const classSymbol = nameNode ? checker.getSymbolAtLocation(nameNode) : undefined;
  const staticType = classSymbol ? checker.getTypeOfSymbolAtLocation(classSymbol, classDecl) : undefined;
  const signature = widestSignature(staticType?.getConstructSignatures() ?? []);
  const declaration = signature?.getDeclaration();
  if (signature && declaration && TSContext.ts.isConstructorDeclaration(declaration)) {
    return signatureFromSlots(
      checker,
      tokens,
      slotsFromSignature(checker, signature),
      'inherited',
      className,
      instanceType,
      knownTokenIds,
    );
  }
  if (isUnresolvedMixin(checker, classDecl)) {
    return {
      edges: [],
      diagnostics: [{
        code: 'NEO_CONFIG_UNSUPPORTED',
        message: `Constructor '${className}' extends an unresolved mixin`,
      }],
    };
  }
  return { edges: [], diagnostics: [] };
}

function widestSignature(signatures: readonly ts.Signature[]): ts.Signature | undefined {
  return signatures.reduce<ts.Signature | undefined>((widest, signature) => {
    if (!widest) return signature;
    return signature.getParameters().length >= widest.getParameters().length ? signature : widest;
  }, undefined);
}

function isUnresolvedMixin(checker: ts.TypeChecker, classDecl: ClassLike): boolean {
  const heritage = classDecl.heritageClauses?.find(
    (clause) => clause.token === TSContext.ts.SyntaxKind.ExtendsKeyword,
  )?.types[0];
  if (!heritage) return false;
  const baseType = checker.getTypeFromTypeNode(heritage);
  const flags = TSContext.ts.TypeFlags;
  return (baseType.flags & flags.Any) !== 0 || (baseType.flags & flags.TypeParameter) !== 0;
}

function slotsFromConstructor(checker: ts.TypeChecker, constructor: ts.ConstructorDeclaration): ParameterSlot[] {
  return constructor.parameters.map((parameter, index) => ({
    name: parameterName(parameter.name),
    declaration: parameter,
    type: slotType(checker, parameter),
    index,
  }));
}

/** Annotation first: `flag?: boolean` stays `boolean`, and `{ a }: Logger` still has a type. */
function slotType(checker: ts.TypeChecker, parameter: ts.ParameterDeclaration): ts.Type | undefined {
  if (parameter.type) return checker.getTypeFromTypeNode(parameter.type);
  if (TSContext.ts.isIdentifier(parameter.name)) {
    const named = checker.getSymbolAtLocation(parameter.name);
    if (named) return checker.getTypeOfSymbol(named);
  }
  return checker.getTypeAtLocation(parameter);
}

function slotsFromSignature(checker: ts.TypeChecker, signature: ts.Signature): ParameterSlot[] {
  return signature.getParameters().map((parameterSymbol, index) => {
    const valueDeclaration = parameterSymbol.valueDeclaration;
    const declaration = valueDeclaration && TSContext.ts.isParameter(valueDeclaration)
      ? valueDeclaration
      : undefined;
    return {
      name: parameterSymbol.getName(),
      declaration,
      type: checker.getTypeOfSymbol(parameterSymbol),
      index,
    };
  });
}

function signatureFromSlots(
  checker: ts.TypeChecker,
  tokens: TokenResolverService,
  slots: readonly ParameterSlot[],
  origin: DependencyEdge['origin'],
  className: string,
  instanceType: ts.Type | undefined,
  knownTokenIds: Set<TokenId> | undefined,
): ConstructorSignature {
  const edges: DependencyEdge[] = [];
  const diagnostics: ConstructorDiagnostic[] = [];
  for (const slot of slots) {
    pushSlot(checker, tokens, slot, origin, className, instanceType, knownTokenIds, edges, diagnostics);
  }
  return { edges, diagnostics };
}

function pushSlot(
  checker: ts.TypeChecker,
  tokens: TokenResolverService,
  slot: ParameterSlot,
  origin: DependencyEdge['origin'],
  className: string,
  instanceType: ts.Type | undefined,
  knownTokenIds: Set<TokenId> | undefined,
  edges: DependencyEdge[],
  diagnostics: ConstructorDiagnostic[],
): void {
  const { name, declaration, type, index } = slot;
  if (declaration?.dotDotDotToken) {
    diagnostics.push({
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `Constructor '${className}' parameter '${name}' is a rest parameter`,
      paramName: name,
    });
    return;
  }
  const optional = parameterIsOptional(declaration, type);
  if (takePropertyToken(tokens, name, index, optional, origin, instanceType, knownTokenIds, edges)) return;
  if (!declaration?.type && !optional) {
    reportMissingType(diagnostics, className, name);
    return;
  }
  const tokenType = origin === 'inherited' && type ? stripUndefined(checker, type) : type;
  if (!tokenType) {
    pushAbsentOptional(edges, className, index, origin);
    return;
  }
  try {
    const tokenId = tokens.getTypeId(tokenType);
    edges.push({ tokenId, paramIndex: index, paramName: name, optional, multi: false, origin });
  } catch (error) {
    if (error instanceof NeoTokenError && error.code === 'NEO_TOKEN_BOUNDARY_UNSUPPORTED') {
      diagnostics.push({
        code: 'NEO_TOKEN_BOUNDARY_UNSUPPORTED',
        message: error.message,
        paramName: name,
      });
      return;
    }
    if (error instanceof NeoTokenError && error.code === 'NEO_TOKEN_UNSUPPORTED' && !optional) {
      diagnostics.push({
        code: 'NEO_TOKEN_UNSUPPORTED',
        message: error.message,
        paramName: name,
      });
      return;
    }
    if (!(error instanceof NeoTokenError) || error.code !== 'NEO_TOKEN_UNSUPPORTED' || !optional) throw error;
    pushAbsentOptional(edges, className, index, origin);
  }
}

function takePropertyToken(
  tokens: TokenResolverService,
  name: string,
  index: number,
  optional: boolean,
  origin: DependencyEdge['origin'],
  instanceType: ts.Type | undefined,
  knownTokenIds: Set<TokenId> | undefined,
  edges: DependencyEdge[],
): boolean {
  if (!knownTokenIds || !instanceType) return false;
  const propertyTokenId = tokens.getPropertyTokenId(instanceType, name);
  if (!knownTokenIds.has(propertyTokenId)) return false;
  edges.push({ tokenId: propertyTokenId, paramIndex: index, paramName: name, optional, multi: false, origin });
  return true;
}

/** Not a real token. Codegen prints `undefined`, so a default value applies. */
function pushAbsentOptional(
  edges: DependencyEdge[],
  className: string,
  index: number,
  origin: DependencyEdge['origin'],
): void {
  edges.push({
    tokenId: absentTokenId(className, index),
    paramIndex: index,
    optional: true,
    multi: false,
    origin,
  });
}

function absentTokenId(className: string, index: number): TokenId {
  return `AbsentOptional:${className}#${index}`;
}

function reportMissingType(
  diagnostics: ConstructorDiagnostic[],
  className: string,
  name: string,
): void {
  diagnostics.push({
    code: 'NEO_CONFIG_UNSUPPORTED',
    message: `Constructor '${className}' parameter '${name}' has no type annotation`,
    paramName: name,
  });
}

function parameterName(name: ts.BindingName): string {
  return TSContext.ts.isIdentifier(name) ? name.text : name.getText();
}

function parameterIsOptional(
  declaration: ts.ParameterDeclaration | undefined,
  type: ts.Type | undefined,
): boolean {
  if (declaration?.questionToken) return true;
  if (declaration?.initializer) return true;
  if (!type?.isUnion()) return false;
  return type.types.some((part) => (part.flags & TSContext.ts.TypeFlags.Undefined) !== 0);
}

function stripUndefined(checker: ts.TypeChecker, type: ts.Type): ts.Type {
  if (!type.isUnion()) return type;
  const undefinedFlag = TSContext.ts.TypeFlags.Undefined;
  if (!type.types.some((part) => (part.flags & undefinedFlag) !== 0)) return type;
  const kept = type.types.filter((part) => (part.flags & undefinedFlag) === 0);
  if (kept.length === 1) return kept[0];
  const nullFlag = TSContext.ts.TypeFlags.Null;
  if (type.types.some((part) => (part.flags & nullFlag) !== 0)) return type;
  return checker.getNonNullableType(type);
}
