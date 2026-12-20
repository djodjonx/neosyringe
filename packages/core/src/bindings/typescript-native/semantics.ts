import type { Declaration, NodeRef, Semantics, SignatureRef, SymbolRef, TupleElementName, TypeRef } from '../../compiler';
import { enumMember } from '../shared/reads';
import { SYMBOL_FACT_FLAGS, TUPLE_ELEMENT_FLAGS, TYPE_FACT_FLAGS } from '../shared/tables';
import type { NativeChecker, NativeCompiler, NativeHandle, NativeNode, NativeProgram, NativeSignature, NativeSymbol, NativeType } from './api';

const asNode = (node: NodeRef): NativeNode => node as NativeNode;
const asSymbol = (symbol: SymbolRef): NativeSymbol => symbol as NativeSymbol;
const asType = (type: TypeRef): NativeType => type as NativeType;
const asSignature = (signature: SignatureRef): NativeSignature => signature as NativeSignature;

/**
 * A read the view keeps by its key. `readAll` asks `many` once for the keys it lacks, so a list is one request, and the single
 * read of a key that a list already answered is no request at all. A view holds one program: the same key has one answer.
 */
function kept<K extends object, V>(one: (key: K) => V, many: (keys: K[]) => V[]): { read(key: K): V; readAll(keys: readonly K[]): V[] } {
  const answers = new WeakMap<K, V>();
  return {
    read: (key) => {
      if (answers.has(key)) return answers.get(key) as V;
      const answer = one(key);
      answers.set(key, answer);
      return answer;
    },
    readAll: (keys) => {
      const lacking = [...new Set(keys)].filter((key) => !answers.has(key));
      if (lacking.length > 0) many(lacking).forEach((answer, index) => answers.set(lacking[index] as K, answer));
      return keys.map((key) => answers.get(key) as V);
    },
  };
}

/** The reads on symbols and types, over TypeScript 7.1. A declaration is resolved to the node of the file walk. */
export function createSemantics(compiler: NativeCompiler, program: NativeProgram): Semantics {
  const checker = program.getProject().checker;
  const declaration = (handle: NativeHandle): Declaration => {
    const node = handle.resolve();
    const file = node.getSourceFile();
    return { span: { file: file.fileName, start: node.getStart(), end: node.getEnd() }, node };
  };
  return {
    ...symbolReads(compiler, checker, program),
    ...declarationReads(declaration),
    ...typeReads(compiler, checker),
    ...structureReads(compiler, checker),
  };
}

function symbolReads(
  compiler: NativeCompiler,
  checker: NativeChecker,
  program: NativeProgram,
): Pick<
  Semantics,
  'symbolAt' | 'symbolsAt' | 'aliasedSymbol' | 'immediateAliasOf' | 'shorthandValueSymbol' | 'exportsOf' | 'namesInScope' | 'scopeSymbols' | 'isDefaultLibSymbol' | 'nameOf' | 'symbolIs'
> {
  const flags = (name: string): number => enumMember('typescript/sync SymbolFlags', compiler.sync.SymbolFlags, name);
  const isAlias = (symbol: NativeSymbol): boolean => (symbol.flags & flags('Alias')) !== 0;
  const inDefaultLib = (handle: NativeHandle): boolean => program.isSourceFileDefaultLibrary(handle.resolve().getSourceFile());
  const everywhere = flags('Value') | flags('Type') | flags('Namespace') | flags('Alias');
  const symbols = kept<NativeNode, NativeSymbol | undefined>(
    (node) => checker.getSymbolAtLocation(node),
    (nodes) => checker.getSymbolAtLocation(nodes),
  );
  return {
    symbolAt: (node) => symbols.read(asNode(node)),
    symbolsAt: (nodes) => symbols.readAll(nodes.map(asNode)),
    aliasedSymbol: (symbol) => (isAlias(asSymbol(symbol)) ? checker.getAliasedSymbol(asSymbol(symbol)) : symbol),
    immediateAliasOf: (symbol) => (isAlias(asSymbol(symbol)) ? checker.getImmediateAliasedSymbol(asSymbol(symbol)) : undefined),
    shorthandValueSymbol: (node) => checker.getShorthandAssignmentValueSymbol(asNode(node)),
    exportsOf: (moduleSymbol) => checker.getExportsOfModule(asSymbol(moduleSymbol)),
    scopeSymbols: (at) => checker.getSymbolsInScope(asNode(at), everywhere),
    namesInScope: (at) =>
      new Set(
        checker
          .getSymbolsInScope(asNode(at), everywhere)
          .filter((symbol) => (symbol.declarations ?? []).some((candidate) => !inDefaultLib(candidate)))
          .map((symbol) => symbol.name),
      ),
    isDefaultLibSymbol: (symbol) => (asSymbol(symbol).declarations ?? []).some(inDefaultLib),
    nameOf: (symbol) => asSymbol(symbol).name,
    symbolIs: (symbol, fact) => (asSymbol(symbol).flags & flags(SYMBOL_FACT_FLAGS[fact])) !== 0,
  };
}

function declarationReads(
  declaration: (handle: NativeHandle) => Declaration,
): Pick<Semantics, 'declarationsOf' | 'valueDeclarationOf' | 'declarationOfSignature'> {
  return {
    declarationsOf: (symbol) => (asSymbol(symbol).declarations ?? []).map(declaration),
    valueDeclarationOf: (symbol) => {
      const handle = asSymbol(symbol).valueDeclaration;
      return handle === undefined ? undefined : declaration(handle);
    },
    declarationOfSignature: (signature) => {
      const handle = asSignature(signature).declaration;
      return handle === undefined ? undefined : declaration(handle);
    },
  };
}

function typeReads(
  compiler: NativeCompiler,
  checker: NativeChecker,
): Pick<
  Semantics,
  'typeAt' | 'typesAt' | 'typeFromTypeNode' | 'typeOfSymbol' | 'typesOfSymbols' | 'declaredTypeOf' | 'typeText' | 'typeTextAt' | 'isAssignable' | 'nonNullable' | 'typeIs' | 'literalValueOf' | 'substitutionBaseOf'
> {
  const flags = (name: string): number => enumMember('typescript/sync TypeFlags', compiler.sync.TypeFlags, name);
  const typesAtNodes = kept<NativeNode, NativeType>(
    (node) => checker.getTypeAtLocation(node),
    (nodes) => checker.getTypeAtLocation(nodes),
  );
  const typesOfSymbols = kept<NativeSymbol, NativeType>(
    (symbol) => checker.getTypeOfSymbol(symbol),
    (symbols) => checker.getTypeOfSymbol(symbols),
  );
  return {
    typeAt: (node) => typesAtNodes.read(asNode(node)),
    typesAt: (nodes) => typesAtNodes.readAll(nodes.map(asNode)),
    typeFromTypeNode: (node) => checker.getTypeFromTypeNode(asNode(node)),
    typeOfSymbol: (symbol, at) =>
      at === undefined ? typesOfSymbols.read(asSymbol(symbol)) : checker.getTypeOfSymbolAtLocation(asSymbol(symbol), asNode(at)),
    typesOfSymbols: (symbols) => typesOfSymbols.readAll(symbols.map(asSymbol)),
    declaredTypeOf: (symbol) => checker.getDeclaredTypeOfSymbol(asSymbol(symbol)),
    typeText: (type) => checker.typeToString(asType(type)),
    typeTextAt: (type, at) =>
      checker.typeToString(
        asType(type),
        asNode(at),
        enumMember('typescript/sync TypeFormatFlags', compiler.sync.TypeFormatFlags, 'NoTruncation')
          | enumMember('typescript/sync TypeFormatFlags', compiler.sync.TypeFormatFlags, 'UseAliasDefinedOutsideCurrentScope'),
      ),
    isAssignable: (source, target) => checker.isTypeAssignableTo(asType(source), asType(target)),
    nonNullable: (type) => checker.getNonNullableType(asType(type)),
    typeIs: (type, fact) => {
      if (fact === 'array') return checker.isArrayType(asType(type));
      if (fact === 'tuple') return checker.isTupleType(asType(type));
      return (asType(type).flags & flags(TYPE_FACT_FLAGS[fact])) !== 0;
    },
    literalValueOf: (type) => {
      const value: unknown = Reflect.get(asType(type), 'value');
      if (typeof value === 'string' || typeof value === 'number') return value;
      const base10Value: unknown = typeof value === 'object' && value !== null ? Reflect.get(value, 'base10Value') : undefined;
      return typeof base10Value === 'string' ? { base10Value, negative: Reflect.get(value as object, 'negative') === true } : undefined;
    },
    substitutionBaseOf: (type) => {
      const target = asType(type);
      return (target.flags & flags('Substitution')) === 0 ? undefined : target.getBaseType();
    },
  };
}

function structureReads(
  compiler: NativeCompiler,
  checker: NativeChecker,
): Pick<
  Semantics,
  'partsOf' | 'typeArgumentsOf' | 'targetOf' | 'aliasOf' | 'symbolOfType' | 'propertiesOf' | 'propertyOf' | 'baseTypesOf' | 'signaturesOf' | 'returnTypeOf' | 'parametersOf' | 'tupleOf'
> {
  return {
    partsOf: (type) => {
      const target = asType(type);
      return target.isUnionType() || target.isIntersectionType() ? target.getTypes() : [];
    },
    // `getTypeArguments` panics in the native checker on a type that is not a reference: the guard is the contract.
    typeArgumentsOf: (type) => (asType(type).isTypeReference() ? checker.getTypeArguments(asType(type)) : []),
    targetOf: (type) => (asType(type).isTypeReference() ? asType(type).getTarget() : undefined),
    aliasOf: (type) => {
      const symbol = asType(type).getAliasSymbol();
      return symbol === undefined ? undefined : { symbol, typeArguments: asType(type).getAliasTypeArguments() ?? [] };
    },
    symbolOfType: (type) => asType(type).getSymbol(),
    propertiesOf: (type) => checker.getPropertiesOfType(asType(type)),
    propertyOf: (type, name) => asType(type).getProperty(name),
    baseTypesOf: (type) => asType(type).getBaseTypes() ?? [],
    signaturesOf: (type, kind) => (kind === 'call' ? asType(type).getCallSignatures() : asType(type).getConstructSignatures()),
    returnTypeOf: (signature) => checker.getReturnTypeOfSignature(asSignature(signature)),
    parametersOf: (signature) => asSignature(signature).getParameters(),
    tupleOf: (type) => {
      const target = asType(type);
      if (!target.isTupleType() || !target.isTypeReference()) return undefined;
      const tuple = target.getTarget();
      const elementFlags: unknown = Reflect.get(tuple, 'elementFlags');
      const list = Array.isArray(elementFlags) ? elementFlags.filter((flag): flag is number => typeof flag === 'number') : [];
      return { elements: list.map((flag) => tupleElement(compiler, flag)), readonly: Reflect.get(tuple, 'readonly') === true };
    },
  };
}

function tupleElement(compiler: NativeCompiler, flag: number): TupleElementName {
  const names: TupleElementName[] = ['variadic', 'rest', 'optional', 'required'];
  const found = names.find((name) => (flag & enumMember('typescript/sync ElementFlags', compiler.sync.ElementFlags, TUPLE_ELEMENT_FLAGS[name])) !== 0);
  return found ?? 'required';
}
