import type * as ts from 'typescript';
import type { Declaration, NodeRef, Semantics, SignatureRef, SymbolRef, TupleElementName, TypeRef } from '../../compiler';
import { enumMember, hasLibFileName } from '../shared/reads';
import { SYMBOL_FACT_FLAGS, TUPLE_ELEMENT_FLAGS, TYPE_FACT_FLAGS } from '../shared/tables';
import { defaultLibDirectory } from './defaultLib';

type Compiler = typeof ts;

const asNode = (node: NodeRef): ts.Node => node as ts.Node;
const asSymbol = (symbol: SymbolRef): ts.Symbol => symbol as ts.Symbol;
const asType = (type: TypeRef): ts.Type => type as ts.Type;
const asSignature = (signature: SignatureRef): ts.Signature => signature as ts.Signature;

/** The reads on symbols and types of a program, over the classic TypeScript API (5.9 and 6.0). Every handle is the real object. */
export function createSemantics(compiler: Compiler, program: ts.Program): Semantics {
  return createSemanticsOf(compiler, program.getTypeChecker(), (node) => program.isSourceFileDefaultLibrary(node.getSourceFile()));
}

/**
 * The reads of a checker that has no program in hand: a library file is a declaration file with the `no-default-lib` directive,
 * which every file of the default library carries.
 */
export function createCheckerSemantics(compiler: Compiler, checker: ts.TypeChecker): Semantics {
  return createSemanticsOf(compiler, checker, (node) => {
    const file = node.getSourceFile();
    return file.isDeclarationFile && file.hasNoDefaultLib;
  });
}

/**
 * The classic test of a library file, for a program and for a lone checker: the name, under the folder of the default library of the
 * compiler or under a `typescript/lib` folder. Neither `isSourceFileDefaultLibrary` (true for a project file with the
 * `no-default-lib` directive) nor `hasNoDefaultLib` (false for the libraries of 6.0) answers it.
 */
function isCompilerLibFile(compiler: Compiler, fileName: string): boolean {
  if (!hasLibFileName(fileName)) return false;
  const normalized = fileName.replace(/\\/g, '/');
  return normalized.startsWith(`${defaultLibDirectory(compiler, {})}/`) || normalized.includes('/typescript/lib/');
}

function createSemanticsOf(compiler: Compiler, checker: ts.TypeChecker, inDefaultLib: (node: ts.Node) => boolean): Semantics {
  const declaration = (node: ts.Node): Declaration => {
    const file = node.getSourceFile();
    return { span: { file: file.fileName, start: node.getStart(file), end: node.getEnd() }, node };
  };
  const flags = flagReaders(compiler);
  return {
    ...symbolReads(flags, checker, inDefaultLib),
    ...declarationReads(declaration),
    ...typeReads(flags, checker),
    ...structureReads(flags, checker),
    isDefaultLibFile: (node) => isCompilerLibFile(compiler, declaration(asNode(node)).span.file),
  };
}

/** The value of a member of one flag enum, by name. */
type Flag = (name: string) => number;

interface Flags {
  readonly symbol: Flag;
  readonly type: Flag;
  readonly object: Flag;
  readonly element: Flag;
  readonly typeFormat: Flag;
}

/**
 * Each member of the flag enums is read from the compiler once per view: the reads of the port are too many to ask it on each.
 * A member the compiler lacks is not kept, so every read that needs it names it.
 */
function flagReaders(compiler: Compiler): Flags {
  const reader = (owner: string, enumObject: () => object): Flag => {
    const known = new Map<string, number>();
    return (name) => {
      let value = known.get(name);
      if (value === undefined) known.set(name, (value = enumMember(owner, enumObject(), name)));
      return value;
    };
  };
  return {
    symbol: reader('typescript SymbolFlags', () => compiler.SymbolFlags),
    type: reader('typescript TypeFlags', () => compiler.TypeFlags),
    object: reader('typescript ObjectFlags', () => compiler.ObjectFlags),
    element: reader('typescript ElementFlags', () => compiler.ElementFlags),
    typeFormat: reader('typescript TypeFormatFlags', () => compiler.TypeFormatFlags),
  };
}

function symbolReads(
  flags: Flags,
  checker: ts.TypeChecker,
  inDefaultLib: (node: ts.Node) => boolean,
): Pick<
  Semantics,
  'symbolAt' | 'symbolsAt' | 'aliasedSymbol' | 'immediateAliasOf' | 'shorthandValueSymbol' | 'exportsOf' | 'namesInScope' | 'scopeSymbols' | 'isDefaultLibSymbol' | 'nameOf' | 'symbolIs'
> {
  const isAlias = (symbol: ts.Symbol): boolean => (symbol.flags & flags.symbol('Alias')) !== 0;
  const everywhere = flags.symbol('Value') | flags.symbol('Type') | flags.symbol('Namespace') | flags.symbol('Alias');
  const symbolsAt = (nodes: readonly NodeRef[]): (ts.Symbol | undefined)[] => nodes.map((node) => checker.getSymbolAtLocation(asNode(node)));
  return {
    symbolAt: (node) => symbolsAt([node])[0],
    symbolsAt,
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
    symbolIs: (symbol, fact) => (asSymbol(symbol).flags & flags.symbol(SYMBOL_FACT_FLAGS[fact])) !== 0,
  };
}

function declarationReads(
  declaration: (node: ts.Node) => Declaration,
): Pick<Semantics, 'declarationsOf' | 'valueDeclarationOf' | 'declarationOfSignature'> {
  return {
    declarationsOf: (symbol) => (asSymbol(symbol).declarations ?? []).map(declaration),
    valueDeclarationOf: (symbol) => {
      const node = asSymbol(symbol).valueDeclaration;
      return node === undefined ? undefined : declaration(node);
    },
    declarationOfSignature: (signature) => {
      const node = asSignature(signature).getDeclaration();
      return node === undefined ? undefined : declaration(node);
    },
  };
}

function typeReads(
  flags: Flags,
  checker: ts.TypeChecker,
): Pick<
  Semantics,
  'typeAt' | 'typesAt' | 'typeFromTypeNode' | 'typeOfSymbol' | 'typesOfSymbols' | 'declaredTypeOf' | 'typeText' | 'typeTextAt' | 'isAssignable' | 'nonNullable' | 'typeIs' | 'literalValueOf' | 'substitutionBaseOf'
> {
  const typesAt = (nodes: readonly NodeRef[]): ts.Type[] => nodes.map((node) => checker.getTypeAtLocation(asNode(node)));
  const typesOfSymbols = (symbols: readonly SymbolRef[]): ts.Type[] => symbols.map((symbol) => checker.getTypeOfSymbol(asSymbol(symbol)));
  return {
    typeAt: (node) => typesAt([node])[0] as ts.Type,
    typesAt,
    typeFromTypeNode: (node) => checker.getTypeFromTypeNode(asNode(node) as ts.TypeNode),
    typeOfSymbol: (symbol, at) =>
      at === undefined ? (typesOfSymbols([symbol])[0] as ts.Type) : checker.getTypeOfSymbolAtLocation(asSymbol(symbol), asNode(at)),
    typesOfSymbols,
    declaredTypeOf: (symbol) => checker.getDeclaredTypeOfSymbol(asSymbol(symbol)),
    typeText: (type) => checker.typeToString(asType(type)),
    typeTextAt: (type, at) =>
      checker.typeToString(
        asType(type),
        asNode(at),
        flags.typeFormat('NoTruncation') | flags.typeFormat('UseAliasDefinedOutsideCurrentScope'),
      ),
    isAssignable: (source, target) => checker.isTypeAssignableTo(asType(source), asType(target)),
    nonNullable: (type) => checker.getNonNullableType(asType(type)),
    typeIs: (type, fact) => {
      if (fact === 'array') return checker.isArrayType(asType(type));
      if (fact === 'tuple') return checker.isTupleType(asType(type));
      return (asType(type).flags & flags.type(TYPE_FACT_FLAGS[fact])) !== 0;
    },
    literalValueOf: (type) => {
      const target = asType(type);
      if (!target.isLiteral()) return undefined;
      const value = target.value;
      return typeof value === 'object' ? { base10Value: value.base10Value, negative: value.negative } : value;
    },
    substitutionBaseOf: (type) => {
      const target = asType(type);
      return (target.flags & flags.type('Substitution')) !== 0 ? (target as ts.SubstitutionType).baseType : undefined;
    },
  };
}

function structureReads(
  flags: Flags,
  checker: ts.TypeChecker,
): Pick<
  Semantics,
  'partsOf' | 'typeArgumentsOf' | 'targetOf' | 'aliasOf' | 'symbolOfType' | 'propertiesOf' | 'propertyOf' | 'baseTypesOf' | 'signaturesOf' | 'returnTypeOf' | 'parametersOf' | 'tupleOf'
> {
  const isReference = (type: ts.Type): type is ts.TypeReference =>
    (type.flags & flags.type('Object')) !== 0
    && ((type as ts.ObjectType).objectFlags & flags.object('Reference')) !== 0;
  return {
    partsOf: (type) => {
      const target = asType(type);
      return target.isUnionOrIntersection() ? target.types : [];
    },
    typeArgumentsOf: (type) => {
      const target = asType(type);
      return isReference(target) ? checker.getTypeArguments(target) : [];
    },
    targetOf: (type) => {
      const target = asType(type);
      return isReference(target) ? target.target : undefined;
    },
    aliasOf: (type) => {
      const target = asType(type);
      return target.aliasSymbol === undefined ? undefined : { symbol: target.aliasSymbol, typeArguments: target.aliasTypeArguments ?? [] };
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
      if (!checker.isTupleType(target) || !isReference(target)) return undefined;
      const tuple = target.target as ts.TupleType;
      return { elements: tuple.elementFlags.map((flag) => tupleElement(flags, flag)), readonly: tuple.readonly };
    },
  };
}

function tupleElement(flags: Flags, flag: ts.ElementFlags): TupleElementName {
  const names: TupleElementName[] = ['variadic', 'rest', 'optional', 'required'];
  const found = names.find((name) => (flag & flags.element(TUPLE_ELEMENT_FLAGS[name])) !== 0);
  return found ?? 'required';
}
