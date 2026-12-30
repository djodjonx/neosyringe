import type { ts } from './plainFacts';
import { declarationNodes, valueDeclarationNode } from './plainFacts';
import type { SourceFileRef, Syntax } from '../../compiler';
import type {
  ConstructorDiagnostic,
  ConstructorSignature,
  DependencyEdge,
  ServiceDefinition,
  TokenId,
} from '../types';
import { NeoTokenError, UNNAMED_TYPE, isUnnamedType } from '../errors/NeoTokenError';
import { HashUtils } from './HashUtils';
import { declarationOrigin } from './tokenDescriptor';
import { parameterKindOf } from './parameterKind';
import { readingLabelOf } from './tokenLabel';
import { packageConstructorRefusal } from './tokensManifest';
import { child, children, parent, textOfName } from './syntaxReads';
import { isKind } from './nodeKinds';
import type { TokenResolverService } from './TokenResolverService';
import type { Semantics, SymbolRef, TypeRef, SignatureRef } from '../../compiler';

/** What a constructor reading needs besides the class: the tree, the semantics and the token service. */
interface Reading {
  readonly syntax: Syntax;
  readonly semantics: Semantics;
  readonly tokens: TokenResolverService;
}

export interface ParameterSlot {
  name: string;
  declaration: ts.ParameterDeclaration | undefined;
  type: TypeRef | undefined;
  index: number;
}

/** `${project-relative POSIX path}:${node start}`. Stable across two runs of one program. */
export function registrationIdFor(syntax: Syntax, file: SourceFileRef, node: ts.Node, root: string): string {
  return `${declarationOrigin(syntax.fileNameOf(file), root)}:${syntax.spanOf(node).start}`;
}

/**
 * Hash of the project-relative POSIX path, the call position and the config text.
 * The container name is not an input. The result is not an absolute path.
 */
export function containerKeyFor(syntax: Syntax, node: ts.Node, root: string): string {
  const sourceFile = syntax.sourceFileOf(node);
  return HashUtils.generateContainerId(
    declarationOrigin(syntax.fileNameOf(sourceFile), root),
    syntax.spanOf(node).start,
    syntax.textOf(node),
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
  syntax: Syntax,
  elements: readonly ts.Expression[],
): { code: 'NEO_CONFIG_UNSUPPORTED'; message: string; node: ts.Node } | undefined {
  let spread: ts.Node | undefined;
  let useValue = false;
  for (const element of elements) {
    if (syntax.is(element, 'SpreadElement')) spread = element;
    if (!syntax.is(element, 'ObjectLiteralExpression')) continue;
    for (const prop of children(syntax, element, 'properties')) {
      if (!syntax.is(prop, 'PropertyAssignment')) continue;
      const key = child(syntax, prop, 'name');
      if (key === undefined || !syntax.is(key, 'Identifier')) continue;
      if (syntax.literalTextOf(key) === 'useValue') useValue = true;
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
  syntax: Syntax,
  definition: ServiceDefinition,
  node: ts.Node,
  containerKey: string | undefined,
  root: string,
): void {
  definition.registrationId = registrationIdFor(syntax, syntax.sourceFileOf(node), node, root);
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
function holdingConst(syntax: Syntax, expression: ts.ClassExpression): ts.VariableDeclaration | undefined {
  const holder = parent<ts.Node>(syntax, expression);
  if (!isKind(syntax, holder, 'VariableDeclaration') || child(syntax, holder, 'initializer') !== expression) return undefined;
  const holderName = child(syntax, holder, 'name');
  if (holderName === undefined || !syntax.is(holderName, 'Identifier')) return undefined;
  const list = parent(syntax, holder);
  if (list === undefined || !syntax.is(list, 'VariableDeclarationList')) return undefined;
  return syntax.hasFact(list, 'isConst') ? holder : undefined;
}

/** The name the class answers to: a class expression answers to the const that holds it, a declaration to its own. */
export function classNameOf(syntax: Syntax, classDecl: ClassLike): string {
  if (isKind(syntax, classDecl, 'ClassExpression')) {
    const holder = holdingConst(syntax, classDecl);
    const holderName = holder && child(syntax, holder, 'name');
    if (holderName && syntax.is(holderName, 'Identifier')) return textOfName(syntax, holderName);
  }
  const own = child(syntax, classDecl, 'name');
  return (own && syntax.literalTextOf(own)) ?? 'Anonymous';
}

/** The name node whose symbol is the class value: the class name, or the name of the const that holds it. */
function classNameNode(syntax: Syntax, classDecl: ClassLike): ts.Identifier | undefined {
  const own = child<ts.Identifier>(syntax, classDecl, 'name');
  if (own) return own;
  if (!isKind(syntax, classDecl, 'ClassExpression')) return undefined;
  const holder = holdingConst(syntax, classDecl);
  const holderName = holder && child<ts.Identifier>(syntax, holder, 'name');
  return holderName && syntax.is(holderName, 'Identifier') ? holderName : undefined;
}

/**
 * The instance type a property token is keyed on. A class expression has none: a property token names a class
 * declaration, so no `useProperty` reaches a parameter of a class expression.
 */
function instanceTypeOf(syntax: Syntax, semantics: Semantics, classDecl: ClassLike): TypeRef | undefined {
  if (syntax.is(classDecl, 'ClassExpression')) return undefined;
  const name = child<ts.Node>(syntax, classDecl, 'name');
  return name ? semantics.typeAt(name) : undefined;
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
export function providerClassOf(syntax: Syntax, semantics: Semantics, symbol: SymbolRef): ProviderClass {
  const declarations = declarationNodes(semantics, symbol) ?? [];
  const declaration = declarations.find((candidate) => isKind(syntax, candidate, 'ClassDeclaration'));
  if (declaration) return { kind: 'class', node: declaration };
  for (const candidate of declarations) {
    if (!syntax.is(candidate, 'VariableDeclaration')) continue;
    const initializer = child(syntax, candidate, 'initializer');
    if (isKind(syntax, initializer, 'ClassExpression') && holdingConst(syntax, initializer) === candidate) {
      return { kind: 'class', node: initializer };
    }
  }
  if (!semantics.symbolIs(symbol, 'value') || declarations.length === 0) return { kind: 'none' };
  const at = valueDeclarationNode(semantics, symbol) ?? declarations[0];
  if (!at) return { kind: 'none' };
  const signatures = semantics.signaturesOf(semantics.typeOfSymbol(symbol, at), 'construct');
  const parameterless = signatures.length > 0 && signatures.every((signature) => semantics.parametersOf(signature).length === 0);
  return parameterless ? { kind: 'none' } : { kind: 'unreadable' };
}

/** The `provider` expression of a registration object literal. */
export function providerExpressionOf(syntax: Syntax, registration: ts.Node): ts.Expression | undefined {
  return propertyExpressionOf(syntax, registration, 'provider');
}

/** The expression an object literal writes for `key`. */
export function propertyExpressionOf(syntax: Syntax, literal: ts.Node, key: string): ts.Expression | undefined {
  if (!syntax.is(literal, 'ObjectLiteralExpression')) return undefined;
  for (const property of children(syntax, literal, 'properties')) {
    if (!syntax.is(property, 'PropertyAssignment')) continue;
    const name = child(syntax, property, 'name');
    if (name !== undefined && syntax.is(name, 'Identifier') && syntax.literalTextOf(name) === key) {
      return child<ts.Expression>(syntax, property, 'initializer');
    }
  }
  return undefined;
}

/** The expressions that name the tokens a factory or an alias takes: each `dependencies` element, or `useExisting`. */
export function takenExpressionsOf(syntax: Syntax, registration: ts.Node): ts.Expression[] {
  const target = propertyExpressionOf(syntax, registration, 'useExisting');
  if (target) return [target];
  const list = propertyExpressionOf(syntax, registration, 'dependencies');
  if (!list || !syntax.is(list, 'ArrayLiteralExpression')) return [];
  return children<ts.Expression>(syntax, list, 'elements').map((element) => propertyExpressionOf(syntax, element, 'all') ?? element);
}

/** The refusal of a provider whose constructor the build cannot read. The node is the `provider` expression. */
export function unreadableProviderDiagnostic(syntax: Syntax, provider: ts.Node): ConstructorDiagnostic {
  return {
    code: 'NEO_CONFIG_UNSUPPORTED',
    message: `NEO_CONFIG_UNSUPPORTED: provider '${syntax.textOf(provider)}' is not a class declaration or a const class expression, so its constructor cannot be read. Use a class declaration, or register it with useFactory: true.`,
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
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  classDecl: ClassLike,
  knownTokenIds?: Set<TokenId>,
): ConstructorSignature {
  return constructorSignatureOf({ syntax, semantics, tokens }, classDecl, knownTokenIds);
}

/** Told the type of each parameter whose token is read from it. */
export type ParameterReader = (name: string, type: TypeRef, declaration: ts.ParameterDeclaration | undefined) => void;

/** Reads the constructor again for an error: `onParameter` is told what each parameter is typed with. */
export function readParameters(
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  classDecl: ClassLike,
  onParameter: ParameterReader,
): void {
  constructorSignatureOf({ syntax, semantics, tokens }, classDecl, undefined, onParameter);
}

function constructorSignatureOf(
  reading: Reading,
  classDecl: ClassLike,
  knownTokenIds: Set<TokenId> | undefined,
  onParameter?: ParameterReader,
): ConstructorSignature {
  const { syntax, semantics } = reading;
  const className = classNameOf(syntax, classDecl);
  const declaredClassName = declarationNameOf(syntax, classDecl);
  const instanceType = instanceTypeOf(syntax, semantics, classDecl);
  const facts: ClassReading = { className, declaredClassName, instanceType, knownTokenIds, onParameter };
  const found = classConstructorOf(syntax, semantics, classDecl);
  if (!found) return unreadConstructorSignature(reading, classDecl, className);
  return signatureFromSlots(reading, found.slots, found.origin, { ...facts, heritage: found.heritage });
}

/** The constructor the container calls: the parameters of its own one, else of the inherited one. */
export interface ClassConstructor {
  origin: DependencyEdge['origin'];
  slots: readonly ParameterSlot[];
  /** The `extends` clause of a class that inherits its constructor. */
  heritage?: ts.ExpressionWithTypeArguments;
}

/** `undefined` when the build cannot read it: a base with no written constructor (`Error`), or an unresolved mixin. */
export function classConstructorOf(syntax: Syntax, semantics: Semantics, classDecl: ClassLike): ClassConstructor | undefined {
  const ownCtor = implementationConstructor(syntax, classDecl);
  if (ownCtor) return { origin: 'declared', slots: slotsFromConstructor(syntax, semantics, ownCtor) };
  const heritage = heritageOf(syntax, classDecl);
  if (!heritage) return { origin: 'declared', slots: [] };
  const nameNode = classNameNode(syntax, classDecl);
  const classSymbol = nameNode ? semantics.symbolAt(nameNode) : undefined;
  const staticType = classSymbol ? semantics.typeOfSymbol(classSymbol, classDecl) : undefined;
  const signature = widestSignature(semantics, staticType === undefined ? [] : semantics.signaturesOf(staticType, 'construct'));
  const declaration = signature === undefined ? undefined : semantics.declarationOfSignature(signature)?.node;
  if (signature && declaration && syntax.is(declaration, 'Constructor')) {
    return { origin: 'inherited', slots: slotsFromSignature(syntax, semantics, signature), heritage };
  }
  if (isUnresolvedMixin(semantics, heritage)) return undefined;
  // No class of the chain writes a constructor: the one TypeScript makes up takes nothing.
  const empty = signature !== undefined && declaration === undefined && semantics.parametersOf(signature).length === 0;
  return empty ? { origin: 'inherited', slots: [], heritage } : undefined;
}

/** No edge is read from a constructor the build cannot read. An unresolved mixin says why. */
function unreadConstructorSignature(reading: Reading, classDecl: ClassLike, className: string): ConstructorSignature {
  const heritage = heritageOf(reading.syntax, classDecl);
  if (!heritage || !isUnresolvedMixin(reading.semantics, heritage)) return { edges: [], diagnostics: [] };
  return {
    edges: [],
    diagnostics: [{
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `Constructor '${className}' extends an unresolved mixin`,
      causedAt: heritage,
    }],
  };
}

/** The name a `useProperty` can write for the class: a class expression and an unnamed default class have none. */
export function declarationNameOf(syntax: Syntax, classDecl: ClassLike): string | undefined {
  if (syntax.is(classDecl, 'ClassExpression')) return undefined;
  const own = child(syntax, classDecl, 'name');
  return own === undefined ? undefined : syntax.literalTextOf(own);
}

function implementationConstructor(syntax: Syntax, classDecl: ClassLike): ts.ConstructorDeclaration | undefined {
  const constructors = children<ts.ClassElement>(syntax, classDecl, 'members').filter((member) =>
    isKind(syntax, member, 'Constructor'),
  );
  if (constructors.length === 0) return undefined;
  return constructors.find((constructor) => child(syntax, constructor, 'body') !== undefined) ?? constructors[constructors.length - 1];
}

/** The class whose constructor is read: its name, its instance type, and the tokens a property may stand for. */
interface ClassReading {
  className: string;
  declaredClassName: string | undefined;
  onParameter: ParameterReader | undefined;
  instanceType: TypeRef | undefined;
  knownTokenIds: Set<TokenId> | undefined;
  /** The `extends` clause of a class that inherits its constructor. */
  heritage?: ts.ExpressionWithTypeArguments;
}

/** What the walk over the slots of one constructor fills: where the slots come from, the class, the edges and the diagnostics. */
interface SlotWalk extends ClassReading {
  origin: DependencyEdge['origin'];
  edges: DependencyEdge[];
  diagnostics: ConstructorDiagnostic[];
}

function widestSignature(semantics: Semantics, signatures: readonly SignatureRef[]): SignatureRef | undefined {
  return signatures.reduce<SignatureRef | undefined>((widest, signature) => {
    if (!widest) return signature;
    return semantics.parametersOf(signature).length >= semantics.parametersOf(widest).length ? signature : widest;
  }, undefined);
}

function heritageOf(syntax: Syntax, classDecl: ClassLike): ts.ExpressionWithTypeArguments | undefined {
  const extendsClause = children(syntax, classDecl, 'heritageClauses').find(
    (clause) => syntax.tokenOf(clause) === 'ExtendsKeyword',
  );
  return extendsClause && children<ts.ExpressionWithTypeArguments>(syntax, extendsClause, 'types')[0];
}

function isUnresolvedMixin(semantics: Semantics, heritage: ts.ExpressionWithTypeArguments): boolean {
  const baseType = semantics.typeFromTypeNode(heritage);
  return semantics.typeIs(baseType, 'any') || semantics.typeIs(baseType, 'typeParameter');
}

function slotsFromConstructor(syntax: Syntax, semantics: Semantics, constructor: ts.ConstructorDeclaration): ParameterSlot[] {
  const parameters = children<ts.ParameterDeclaration>(syntax, constructor, 'parameters');
  const unannotated = unannotatedTypes(syntax, semantics, parameters);
  return parameters.map((parameter, index) => ({
    name: parameterName(syntax, parameter),
    declaration: parameter,
    type: slotType(syntax, semantics, parameter, unannotated[index]),
    index,
  }));
}

/** Annotation first: `flag?: boolean` stays `boolean`, and `{ a }: Logger` still has a type. */
function slotType(syntax: Syntax, semantics: Semantics, parameter: ts.ParameterDeclaration, unannotated: TypeRef | undefined): TypeRef | undefined {
  const annotation = child<ts.TypeNode>(syntax, parameter, 'type');
  return annotation ? semantics.typeFromTypeNode(annotation) : unannotated;
}

/**
 * The type of each parameter that has no annotation, in the order of `parameters` (`undefined` for an annotated one), read as a
 * list: the symbol of a named parameter and its type, the type at the parameter for any other. Three requests at most, whatever the
 * number of parameters.
 */
function unannotatedTypes(syntax: Syntax, semantics: Semantics, parameters: readonly ts.ParameterDeclaration[]): (TypeRef | undefined)[] {
  const types: (TypeRef | undefined)[] = parameters.map(() => undefined);
  const bare = parameters.flatMap((parameter, index) => (child<ts.TypeNode>(syntax, parameter, 'type') === undefined ? [index] : []));
  const nameOf = (index: number): ts.Node | undefined => child<ts.Node>(syntax, parameters[index] as ts.ParameterDeclaration, 'name');
  const named = bare.filter((index) => {
    const name = nameOf(index);
    return name !== undefined && syntax.is(name, 'Identifier');
  });
  const symbols = semantics.symbolsAt(named.map((index) => nameOf(index) as ts.Node));
  const symbolic = named.filter((_, position) => symbols[position] !== undefined);
  const ofSymbols = semantics.typesOfSymbols(symbols.flatMap((symbol) => symbol ?? []));
  symbolic.forEach((index, position) => {
    types[index] = ofSymbols[position];
  });
  const rest = bare.filter((index) => types[index] === undefined);
  const atParameters = semantics.typesAt(rest.map((index) => parameters[index] as ts.ParameterDeclaration));
  rest.forEach((index, position) => {
    types[index] = atParameters[position];
  });
  return types;
}

/**
 * Asks the checker once for what reading the constructors of these classes will ask: the instance type of each class, and the type of
 * each parameter that has no annotation. The reads that follow find the answers on the view.
 */
export function readConstructorsAhead(syntax: Syntax, semantics: Semantics, classes: readonly ClassLike[]): void {
  const names = classes.flatMap((classDecl) => {
    const name = syntax.is(classDecl, 'ClassExpression') ? undefined : child<ts.Node>(syntax, classDecl, 'name');
    return name ? [name] : [];
  });
  if (names.length > 0) semantics.typesAt(names);
  const parameters = classes.flatMap((classDecl) => {
    const constructor = implementationConstructor(syntax, classDecl);
    return constructor ? children<ts.ParameterDeclaration>(syntax, constructor, 'parameters') : [];
  });
  if (parameters.length > 0) unannotatedTypes(syntax, semantics, parameters);
}

function slotsFromSignature(syntax: Syntax, semantics: Semantics, signature: SignatureRef): ParameterSlot[] {
  const parameters = semantics.parametersOf(signature);
  const types = semantics.typesOfSymbols(parameters);
  return parameters.map((parameterSymbol, index) => {
    const valueDeclaration = valueDeclarationNode(semantics, parameterSymbol);
    const declaration = isKind(syntax, valueDeclaration, 'Parameter')
      ? valueDeclaration
      : undefined;
    return {
      name: semantics.nameOf(parameterSymbol),
      declaration,
      type: types[index],
      index,
    };
  });
}

function signatureFromSlots(
  reading: Reading,
  slots: readonly ParameterSlot[],
  origin: DependencyEdge['origin'],
  facts: ClassReading,
): ConstructorSignature {
  const walk: SlotWalk = { ...facts, origin, edges: [], diagnostics: [] };
  for (const slot of slots) pushSlot(reading, slot, walk);
  return { edges: walk.edges, diagnostics: walk.diagnostics };
}

function pushSlot(reading: Reading, slot: ParameterSlot, walk: SlotWalk): void {
  const { origin, className, edges, diagnostics } = walk;
  const { syntax, semantics, tokens } = reading;
  const { name, declaration, type, index } = slot;
  if (declaration && child(syntax, declaration, 'dotDotDotToken')) {
    diagnostics.push({
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `Constructor '${className}' parameter '${name}' is a rest parameter`,
      paramName: name,
    });
    return;
  }
  const optional = parameterIsOptional(syntax, semantics, declaration, type);
  if (takePropertyToken(tokens, slot, optional, walk)) return;
  if (!(declaration && child(syntax, declaration, 'type')) && !optional) {
    reportMissingType(diagnostics, className, name);
    return;
  }
  const tokenType = origin === 'inherited' && type ? stripUndefined(semantics, type) : type;
  if (!tokenType) {
    pushAbsentOptional(edges, className, index, origin);
    return;
  }
  walk.onParameter?.(name, tokenType, declaration);
  try {
    const tokenId = tokens.getTypeId(tokenType);
    edges.push({ tokenId, paramIndex: index, paramName: name, optional, multi: false, origin, ...typeLabelOfSlot(reading, declaration, tokenType, origin) });
  } catch (error) {
    if (error instanceof NeoTokenError && error.code === 'NEO_TOKEN_BOUNDARY_UNSUPPORTED') {
      diagnostics.push({
        code: 'NEO_TOKEN_BOUNDARY_UNSUPPORTED',
        message: packageConstructorRefusal(syntax, declaration, error.message, { name: className, heritage: walk.heritage }),
        paramName: name,
        ...(error.boundaryReason === undefined ? {} : { reason: error.boundaryReason }),
      });
      return;
    }
    if (error instanceof NeoTokenError && error.code === 'NEO_TOKEN_UNSUPPORTED' && !optional) {
      // Only an object shape is named by its parameter: a function, a mapped or a generic type keeps the bare message.
      const kind = error.message === 'NEO_TOKEN_UNSUPPORTED: anonymous-object' ? parameterKindOf(semantics, tokenType, true) : undefined;
      const owner = className === 'Anonymous' ? '' : ` of '${className}'`;
      diagnostics.push({
        code: 'NEO_TOKEN_UNSUPPORTED',
        message: kind === undefined ? error.message : `${error.message}, parameter '${name}'${owner}`,
        paramName: name,
        causedAt: causeOfSlot(reading, slot, walk.heritage),
        ...(kind === undefined ? (isUnnamedType(error) ? { reason: UNNAMED_TYPE } : {}) : { reason: kind, className: walk.declaredClassName }),
      });
      return;
    }
    if (!(error instanceof NeoTokenError) || error.code !== 'NEO_TOKEN_UNSUPPORTED' || !optional) throw error;
    pushAbsentOptional(edges, className, index, origin);
  }
}

/** The type written on a parameter. */
function annotationOf(syntax: Syntax, declaration: ts.ParameterDeclaration | undefined): ts.TypeNode | undefined {
  return declaration && child<ts.TypeNode>(syntax, declaration, 'type');
}

/**
 * The `typeLabel` of the edge of a parameter: `Repo<O>` for an interface written with type arguments. An inherited
 * annotation that is not the type of its slot (`Repo<T>` of the base) names no argument, so it gives none.
 */
function typeLabelOfSlot(
  { syntax, semantics, tokens }: Reading,
  declaration: ts.ParameterDeclaration | undefined,
  type: TypeRef,
  origin: DependencyEdge['origin'],
): { typeLabel?: string } {
  const annotation = annotationOf(syntax, declaration);
  const typeLabel = readingLabelOf(syntax, semantics, tokens, annotation);
  if (annotation === undefined || typeLabel === undefined) return {};
  const read = stripUndefined(semantics, type);
  const symbol = semantics.symbolOfType(read);
  if (symbol !== undefined && semantics.symbolIs(symbol, 'class')) return {};
  if (origin === 'inherited' && stripUndefined(semantics, semantics.typeFromTypeNode(annotation)) !== read) return {};
  return { typeLabel };
}

/** What a refused slot was read from: its parameter, or the `extends` clause that gives the type of a generic one. */
function causeOfSlot(
  reading: Reading,
  { declaration, type }: ParameterSlot,
  heritage: ts.ExpressionWithTypeArguments | undefined,
): ts.ExpressionWithTypeArguments | ts.ParameterDeclaration | undefined {
  const { syntax, semantics } = reading;
  if (heritage === undefined || declaration === undefined) return declaration;
  const annotation = annotationOf(syntax, declaration);
  return annotation !== undefined && semantics.typeFromTypeNode(annotation) !== type ? heritage : declaration;
}

function takePropertyToken(tokens: TokenResolverService, slot: ParameterSlot, optional: boolean, walk: SlotWalk): boolean {
  const { name, index } = slot;
  const { origin, instanceType, knownTokenIds, edges } = walk;
  if (!knownTokenIds || !instanceType) return false;
  const propertyTokenId = propertyTokenIdOf(tokens, instanceType, name);
  if (propertyTokenId === undefined || !knownTokenIds.has(propertyTokenId)) return false;
  edges.push({ tokenId: propertyTokenId, paramIndex: index, paramName: name, optional, multi: false, origin });
  return true;
}

/**
 * `undefined` for a class of a package: it has no identity, so no `useProperty` names it, and a provider needs none.
 * Only the types of its constructor parameters do.
 */
function propertyTokenIdOf(tokens: TokenResolverService, instanceType: TypeRef, name: string): TokenId | undefined {
  try {
    return tokens.getPropertyTokenId(instanceType, name);
  } catch (error) {
    if (error instanceof NeoTokenError && error.code === 'NEO_TOKEN_BOUNDARY_UNSUPPORTED') return undefined;
    throw error;
  }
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

function parameterName(syntax: Syntax, parameter: ts.ParameterDeclaration): string {
  const name = child(syntax, parameter, 'name');
  if (name === undefined) return '';
  return syntax.is(name, 'Identifier') ? textOfName(syntax, name) : syntax.textOf(name);
}

function parameterIsOptional(
  syntax: Syntax,
  semantics: Semantics,
  declaration: ts.ParameterDeclaration | undefined,
  type: TypeRef | undefined,
): boolean {
  if (declaration && child(syntax, declaration, 'questionToken')) return true;
  if (declaration && child(syntax, declaration, 'initializer')) return true;
  if (type === undefined || !semantics.typeIs(type, 'union')) return false;
  return semantics.partsOf(type).some((part) => semantics.typeIs(part, 'undefined'));
}

function stripUndefined(semantics: Semantics, type: TypeRef): TypeRef {
  if (!semantics.typeIs(type, 'union')) return type;
  const parts = semantics.partsOf(type);
  if (!parts.some((part) => semantics.typeIs(part, 'undefined'))) return type;
  const kept = parts.filter((part) => !semantics.typeIs(part, 'undefined'));
  if (kept.length === 1) return kept[0];
  if (parts.some((part) => semantics.typeIs(part, 'null'))) return type;
  return semantics.nonNullable(type);
}
