import type { NodeRef, ProgramView, SymbolFact, SymbolRef, TypeFact, TypeRef } from '../../src/compiler';

/** Every operation of the port, `syntax.x` and `semantics.x`, with the view operations. The suite names one that a binding lacks. */
export const OPERATIONS: readonly string[] = [
  ...[
    'kindOf', 'is', 'isIn', 'parentOf', 'forEachChild', 'spanOf', 'startWithDocOf', 'textOf', 'literalTextOf', 'sourceFileOf', 'fileNameOf',
    'fullTextOf', 'positionOf', 'hasModifier', 'hasFact', 'tokenOf', 'nameOfDeclaration', 'childOf', 'childrenOf',
  ].map((name) => `syntax.${name}`),
  ...[
    'symbolAt', 'aliasedSymbol', 'immediateAliasOf', 'shorthandValueSymbol', 'exportsOf', 'namesInScope', 'scopeSymbols', 'isDefaultLibSymbol', 'isDefaultLibFile',
    'nameOf', 'symbolIs', 'declarationsOf', 'valueDeclarationOf', 'declarationOfSignature', 'typeAt', 'typeFromTypeNode',
    'typeOfSymbol', 'declaredTypeOf', 'typeText', 'typeTextAt', 'isAssignable', 'nonNullable', 'typeIs', 'partsOf', 'typeArgumentsOf', 'targetOf',
    'aliasOf', 'symbolOfType', 'propertiesOf', 'propertyOf', 'baseTypesOf', 'signaturesOf', 'returnTypeOf', 'parametersOf',
    'literalValueOf', 'substitutionBaseOf', 'tupleOf',
  ].map((name) => `semantics.${name}`),
  ...['sourceFiles', 'sourceFile', 'rootOf', 'resolutionOf', 'close'].map((name) => `view.${name}`),
];

/** The operations a view answers, by the same names as `OPERATIONS`. */
export function operationsOf(view: ProgramView): string[] {
  const own = (owner: object, prefix: string): string[] =>
    Object.keys(owner).filter((name) => typeof Reflect.get(owner, name) === 'function').map((name) => `${prefix}.${name}`);
  return [...own(view.syntax, 'syntax'), ...own(view.semantics, 'semantics'), ...own(view, 'view')];
}

/** The operations of `OPERATIONS` that `view` does not answer. */
export function missingOperations(view: ProgramView): string[] {
  const present = new Set(operationsOf(view));
  return OPERATIONS.filter((name) => !present.has(name));
}

const TYPE_FACTS: readonly TypeFact[] = [
  'any', 'array', 'bigint', 'bigintLiteral', 'boolean', 'booleanLiteral', 'conditional', 'esSymbol', 'index', 'indexedAccess',
  'intersection', 'never', 'nonPrimitive', 'null', 'number', 'numberLiteral', 'string', 'stringLiteral', 'stringMapping',
  'substitution', 'templateLiteral', 'tuple', 'typeParameter', 'undefined', 'union', 'unknown', 'void',
];
const SYMBOL_FACTS: readonly SymbolFact[] = ['alias', 'class', 'enum', 'enumMember', 'namespaceModule', 'value', 'valueModule'];

/** Every node of a file, parent before children, in `forEachChild` order. */
export function walk(view: ProgramView, root: NodeRef): NodeRef[] {
  const found: NodeRef[] = [];
  const visit = (node: NodeRef): void => {
    found.push(node);
    view.syntax.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

export function fileNamed(view: ProgramView, root: string, name: string): NodeRef {
  const file = view.sourceFile(`${root}/src/${name}.ts`);
  if (file === undefined) throw new Error(`the fixture has no file ${name}`);
  return view.rootOf(file);
}

/** The identifiers called `name` in a file, in walk order. */
export function identifiersNamed(view: ProgramView, file: NodeRef, name: string): NodeRef[] {
  return walk(view, file).filter((node) => view.syntax.is(node, 'Identifier') && view.syntax.literalTextOf(node) === name);
}

function relative(root: string, fileName: string): string {
  return fileName.replaceAll('\\', '/').replace(`${root}/`, '');
}

function sortedCounts(values: readonly string[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : 1)));
}

export interface Observations {
  readonly syntax: Record<string, unknown>;
  readonly symbols: Record<string, unknown>;
  readonly types: Record<string, unknown>;
  readonly declarations: Record<string, unknown>;
  readonly scope: Record<string, unknown>;
  readonly names: Record<string, unknown>;
}

/** Everything the contract compares, as plain data: the same project must give the same answers on every compiler. */
export function observe(view: ProgramView, root: string): Observations {
  return {
    syntax: syntaxAnswers(view, root),
    symbols: symbolAnswers(view, root),
    types: typeAnswers(view, root),
    declarations: declarationAnswers(view, root),
    scope: scopeAnswers(view, root),
    names: nameAnswers(view, root),
  };
}

function syntaxAnswers(view: ProgramView, root: string): Record<string, unknown> {
  const { syntax } = view;
  const file = fileNamed(view, root, 'syntax');
  const nodes = walk(view, file);
  const kinds = nodes.map((node) => syntax.kindOf(node));
  const named = (kind: Parameters<typeof syntax.is>[1]): NodeRef[] => nodes.filter((node) => syntax.is(node, kind));
  const nameOf = (node: NodeRef): string => syntax.literalTextOf(syntax.childOf(node, 'name') ?? node) ?? '';
  const classes = named('ClassDeclaration');
  const call = named('CallExpression')[0];
  const construction = nodes.find((node) => syntax.kindOf(node) === 'Other' && syntax.childrenOf(node, 'typeArguments').length > 0);
  const assignment = named('BinaryExpression').find((node) => syntax.hasFact(syntax.childOf(node, 'operatorToken') ?? node, 'isAssignmentOperator'));
  return {
    kindSequence: kinds,
    kindCounts: sortedCounts(kinds),
    endOfFile: syntax.kindOf(nodes.at(-1) ?? file),
    sourceFile: {
      isExternalModule: syntax.hasFact(file, 'isExternalModule'),
      isDeclarationFile: syntax.hasFact(file, 'isDeclarationFile'),
      fileName: relative(root, syntax.fileNameOf(syntax.sourceFileOf(file))),
      statements: syntax.childrenOf(file, 'statements').length,
      // The offset is read from the full text: it stays inside the file, and `fullTextOf` is called on every run.
      position: syntax.positionOf(syntax.sourceFileOf(file), Math.min(100, syntax.fullTextOf(syntax.sourceFileOf(file)).length)),
    },
    classes: classes.map((node) => ({
      name: nameOf(node),
      abstract: syntax.hasModifier(node, 'abstract'),
      export: syntax.hasModifier(node, 'export'),
      heritage: syntax.childrenOf(node, 'heritageClauses').map((clause) => syntax.tokenOf(clause)),
      members: syntax.childrenOf(node, 'members').length,
      span: { ...syntax.spanOf(node), file: relative(root, syntax.spanOf(node).file) },
      startWithDoc: syntax.startWithDocOf(node),
    })),
    mainFunction: named('FunctionDeclaration').map((node) => ({
      name: nameOf(node),
      modifiers: (['abstract', 'async', 'default', 'export'] as const).filter((modifier) => syntax.hasModifier(node, modifier)),
      parameters: syntax.childrenOf(node, 'parameters').map((parameter) => ({
        name: syntax.literalTextOf(syntax.childOf(parameter, 'name') ?? parameter),
        rest: syntax.childOf(parameter, 'dotDotDotToken') !== undefined,
      })),
      text: syntax.textOf(node).slice(0, 40),
    })),
    imports: named('ImportSpecifier').map((node) => ({ name: nameOf(node), typeOnly: syntax.hasFact(node, 'isTypeOnly') })),
    call: call === undefined ? null : {
      callee: syntax.kindOf(syntax.childOf(call, 'expression') ?? call),
      arguments: syntax.childrenOf(call, 'arguments').map((argument) => syntax.kindOf(argument)),
      text: syntax.textOf(call),
    },
    construction: construction === undefined ? null : syntax.childrenOf(construction, 'typeArguments').map((argument) => syntax.textOf(argument)),
    assignment: assignment === undefined ? null : syntax.textOf(assignment),
    members: named('ClassDeclaration').flatMap((node) =>
      syntax.childrenOf(node, 'members').map((member) => ({
        kind: syntax.kindOf(member),
        static: syntax.hasModifier(member, 'static'),
        decorated: syntax.hasModifier(member, 'decorator'),
      })),
    ),
    namedExports: named('NamedExports').length,
    constLists: named('VariableDeclarationList').map((node) => syntax.hasFact(node, 'isConst')),
    literals: named('StringLiteral').map((node) => syntax.literalTextOf(node)),
    stringLike: nodes.filter((node) => syntax.isIn(node, 'StringLiteralLike')).length,
    expressions: nodes.filter((node) => syntax.isIn(node, 'Expression')).length,
    parentOfFile: syntax.parentOf(file) === undefined,
    parents: nodes.slice(1).every((node) => syntax.parentOf(node) !== undefined),
  };
}

function symbolAnswers(view: ProgramView, root: string): Record<string, unknown> {
  const { semantics } = view;
  const main = fileNamed(view, root, 'main');
  const describe = (symbol: SymbolRef | undefined): unknown =>
    symbol === undefined ? null : { name: semantics.nameOf(symbol), facts: SYMBOL_FACTS.filter((fact) => semantics.symbolIs(symbol, fact)) };
  const at = (name: string, index = 0): SymbolRef | undefined => {
    const node = identifiersNamed(view, main, name)[index];
    return node === undefined ? undefined : semantics.symbolAt(node);
  };
  const service = at('Service');
  const renamed = at('RenamedRepo');
  const repo = at('Repo');
  const exportsOfReexport = view.sourceFile(`${root}/src/reexport.ts`);
  const reexportSymbol = exportsOfReexport === undefined ? undefined : semantics.symbolAt(view.rootOf(exportsOfReexport));
  const facts = fileNamed(view, root, 'facts');
  const declaredIn = (name: string): SymbolRef | undefined => {
    const node = identifiersNamed(view, facts, name)[0];
    return node === undefined ? undefined : semantics.symbolAt(node);
  };
  return {
    // The declaration sites of `facts.ts`: an enum and its member, a namespace that holds a value, one that holds only a type.
    enum: describe(declaredIn('Color')),
    enumMember: describe(declaredIn('Red')),
    valueNamespace: describe(declaredIn('Box')),
    typeNamespace: describe(declaredIn('Shapes')),
    service: describe(service),
    serviceAliased: service === undefined ? null : describe(semantics.aliasedSymbol(service)),
    serviceImmediate: service === undefined ? null : describe(semantics.immediateAliasOf(service)),
    renamed: describe(renamed),
    renamedAliased: renamed === undefined ? null : describe(semantics.aliasedSymbol(renamed)),
    repo: describe(repo),
    repoNotAnAlias: repo === undefined ? null : semantics.immediateAliasOf(repo) !== undefined,
    sameClassThroughTwoPaths: renamed !== undefined && repo !== undefined && semantics.aliasedSymbol(renamed) === semantics.aliasedSymbol(repo),
    reexportExports: reexportSymbol === undefined ? [] : semantics.exportsOf(reexportSymbol).map((symbol) => semantics.nameOf(symbol)).sort(),
    shorthand: describe(shorthandSymbol(view, root)),
    typeOfRepoSymbol: repo === undefined ? null : semantics.typeText(semantics.typeOfSymbol(semantics.aliasedSymbol(repo))),
    typeTextAtMain: repo === undefined ? null : semantics.typeTextAt(semantics.typeOfSymbol(semantics.aliasedSymbol(repo)), identifiersNamed(view, main, 'registry')[0] ?? main),
    typeOfRepoAtMain: repo === undefined ? null : semantics.typeText(semantics.typeOfSymbol(semantics.aliasedSymbol(repo), identifiersNamed(view, main, 'registry')[0])),
    importResolutions: walk(view, main)
      .filter((node) => view.syntax.is(node, 'ImportDeclaration'))
      .map((node) => view.resolutionOf(view.syntax.childOf(node, 'moduleSpecifier') ?? node) ?? null),
  };
}

function shorthandSymbol(view: ProgramView, root: string): SymbolRef | undefined {
  const file = fileNamed(view, root, 'syntax');
  const node = walk(view, file).find((candidate) => view.syntax.is(candidate, 'ShorthandPropertyAssignment') && view.syntax.textOf(candidate) === 'flag');
  return node === undefined ? undefined : view.semantics.shorthandValueSymbol(node);
}

function typeAnswers(view: ProgramView, root: string): Record<string, unknown> {
  const { syntax, semantics } = view;
  const file = fileNamed(view, root, 'types');
  const answers: Record<string, unknown> = {};
  for (const node of walk(view, file)) {
    // A variable, or a parameter of `generic`: its type is generic there, so a conditional, an index and an indexed access exist.
    const isParameter = syntax.is(node, 'Parameter') && syntax.is(syntax.parentOf(node) ?? node, 'FunctionDeclaration');
    if (!syntax.is(node, 'VariableDeclaration') && !isParameter) continue;
    const name = syntax.childOf(node, 'name');
    const label = name === undefined ? undefined : syntax.literalTextOf(name);
    if (name !== undefined && label !== undefined) answers[isParameter ? `generic:${label}` : label] = typeAnswer(view, semantics.typeAt(name));
  }
  const inline = identifiersNamed(view, file, 'tInlineUnion')[0];
  const inlineType = inline === undefined ? undefined : semantics.typeAt(inline);
  const string = inlineType === undefined ? undefined : semantics.partsOf(inlineType).find((part) => semantics.typeIs(part, 'string'));
  const literalName = identifiersNamed(view, file, 'tLiteral')[0];
  const literalType = literalName === undefined ? undefined : semantics.typeAt(literalName);
  const generic = walk(view, file).find((node) => syntax.is(node, 'VariableDeclaration') && syntax.textOf(node).startsWith('tGeneric'));
  const typeNode = generic === undefined ? undefined : syntax.childOf(generic, 'type');
  const factsFile = fileNamed(view, root, 'facts');
  const bigint = identifiersNamed(view, factsFile, 'tBigintLiteral')[0];
  answers['extra'] = {
    // A type whose value the two compilers do not both give: only its facts are compared.
    factTypes: { tBigintLiteral: bigint === undefined ? null : TYPE_FACTS.filter((fact) => semantics.typeIs(semantics.typeAt(bigint), fact)) },
    nonNullableOfInlineUnion: inlineType === undefined ? null : semantics.typeText(semantics.nonNullable(inlineType)),
    literalAssignableToString: literalType !== undefined && string !== undefined && semantics.isAssignable(literalType, string),
    stringAssignableToLiteral: literalType !== undefined && string !== undefined && semantics.isAssignable(string, literalType),
    typeFromTypeNode: typeNode === undefined ? null : semantics.typeText(semantics.typeFromTypeNode(typeNode)),
  };
  return answers;
}

function typeAnswer(view: ProgramView, type: TypeRef): unknown {
  const { semantics } = view;
  const text = (item: TypeRef): string => semantics.typeText(item);
  const alias = semantics.aliasOf(type);
  const owner = semantics.symbolOfType(type);
  const target = semantics.targetOf(type);
  return {
    text: text(type),
    facts: TYPE_FACTS.filter((fact) => semantics.typeIs(type, fact)),
    parts: semantics.partsOf(type).map(text),
    typeArguments: semantics.typeArgumentsOf(type).map(text),
    target: target === undefined ? null : text(target),
    alias: alias === undefined ? null : { symbol: semantics.nameOf(alias.symbol), typeArguments: alias.typeArguments.map(text) },
    tuple: semantics.tupleOf(type) ?? null,
    symbol: owner === undefined ? null : semantics.nameOf(owner),
    // The members of the default library differ by compiler version and by symbol id: only the declared ones are compared.
    properties: semantics.propertiesOf(type).filter((symbol) => semantics.declarationsOf(symbol).length > 0 && !semantics.isDefaultLibSymbol(symbol)).map((symbol) => semantics.nameOf(symbol)).sort(),
    calls: semantics.signaturesOf(type, 'call').map((signature) => signatureAnswer(view, signature)),
    constructs: semantics.signaturesOf(type, 'construct').map((signature) => signatureAnswer(view, signature)),
    literal: semantics.literalValueOf(type) ?? null,
  };
}

function signatureAnswer(view: ProgramView, signature: Parameters<ProgramView['semantics']['returnTypeOf']>[0]): unknown {
  const { semantics } = view;
  return {
    returns: semantics.typeText(semantics.returnTypeOf(signature)),
    parameters: semantics.parametersOf(signature).map((symbol) => semantics.nameOf(symbol)),
  };
}

function declarationAnswers(view: ProgramView, root: string): Record<string, unknown> {
  const { syntax, semantics } = view;
  const types = fileNamed(view, root, 'types');
  const lib = walk(view, fileNamed(view, root, 'lib'));
  const repoAlias = identifiersNamed(view, types, 'Repo')[0];
  const repo = repoAlias === undefined ? undefined : semantics.symbolAt(repoAlias);
  const target = repo === undefined ? undefined : semantics.aliasedSymbol(repo);
  const declared = target === undefined ? [] : semantics.declarationsOf(target);
  const instance = identifiersNamed(view, types, 'tClass')[0];
  const construct = instance === undefined ? undefined : semantics.signaturesOf(semantics.typeAt(instance), 'construct')[0];
  const signatureDeclaration = construct === undefined ? undefined : semantics.declarationOfSignature(construct);
  const derived = identifiersNamed(view, fileNamed(view, root, 'syntax'), 'Derived')[0];
  const derivedSymbol = derived === undefined ? undefined : semantics.symbolAt(derived);
  const bases = derivedSymbol === undefined ? [] : semantics.baseTypesOf(semantics.declaredTypeOf(derivedSymbol));
  return {
    repo: declared.map((declaration) => ({
      file: relative(root, declaration.span.file),
      start: declaration.span.start,
      end: declaration.span.end,
      kind: syntax.kindOf(declaration.node),
      isWalkedNode: lib.includes(declaration.node),
    })),
    valueDeclaration: target === undefined ? null : semantics.valueDeclarationOf(target) !== undefined,
    constructorDeclaration: signatureDeclaration === undefined ? null : syntax.kindOf(signatureDeclaration.node),
    declaredTypeOfRepo: target === undefined ? null : semantics.typeText(semantics.declaredTypeOf(target)),
    baseTypesOfDerived: bases.map((base) => semantics.typeText(base)),
  };
}

/** The port with `scopeSymbols`: the suite names an operation a binding lacks before it fails on the answer. */
type Scoped = ProgramView['semantics'] & { scopeSymbols?(at: NodeRef): readonly SymbolRef[] };

/** The symbols in scope at `registry`, the library ones among them, and a global that another file of the program declares. */
function scopeSymbolAnswers(view: ProgramView, root: string, at: NodeRef | undefined): unknown {
  const semantics: Scoped = view.semantics;
  if (at === undefined || semantics.scopeSymbols === undefined) return null;
  const symbols = semantics.scopeSymbols(at);
  const named = (name: string): SymbolRef | undefined => symbols.find((symbol) => semantics.nameOf(symbol) === name);
  const describe = (name: string): unknown => {
    const symbol = named(name);
    if (symbol === undefined) return { name, found: false };
    const declaration = semantics.declarationsOf(symbol)[0];
    return {
      name,
      found: true,
      defaultLib: semantics.isDefaultLibSymbol(symbol),
      libraryFile: declaration === undefined ? null : semantics.isDefaultLibFile(declaration.node),
      value: semantics.symbolIs(symbol, 'value'),
      file: declaration === undefined || semantics.isDefaultLibSymbol(symbol) ? null : relative(root, declaration.span.file),
    };
  };
  return {
    // `globalThis` and `undefined` are the compiler's own: no declaration, in no file.
    declared: symbols.filter((symbol) => !semantics.isDefaultLibSymbol(symbol) && semantics.declarationsOf(symbol).length > 0).map((symbol) => semantics.nameOf(symbol)).sort(),
    library: ['Array', 'Promise', 'Symbol'].map(describe),
    anotherFile: describe('sharedGlobal'),
    local: describe('local'),
  };
}

function scopeAnswers(view: ProgramView, root: string): Record<string, unknown> {
  const { semantics } = view;
  const main = fileNamed(view, root, 'main');
  const first = identifiersNamed(view, main, 'registry')[0];
  const names = first === undefined ? new Set<string>() : semantics.namesInScope(first);
  const symbol = identifiersNamed(view, main, 'Symbol')[0];
  const lib = symbol === undefined ? undefined : semantics.symbolAt(symbol);
  const local = identifiersNamed(view, main, 'Used')[0];
  const localSymbol = local === undefined ? undefined : semantics.symbolAt(local);
  return {
    names: [...names].sort(),
    scopeSymbols: scopeSymbolAnswers(view, root, first),
    hidesDefaultLib: !names.has('Symbol') && !names.has('Array') && !names.has('Promise'),
    libSymbol: lib === undefined ? null : semantics.isDefaultLibSymbol(lib),
    localSymbol: localSymbol === undefined ? null : semantics.isDefaultLibSymbol(localSymbol),
  };
}

/** The suite fails here when a binding lacks an operation, and the message names it. */
export function assertEveryOperation(view: ProgramView, binding: string): void {
  const missing = missingOperations(view);
  if (missing.length > 0) throw new Error(`${binding} binding has no operation ${missing.join(', ')}`);
}

function nameAnswers(view: ProgramView, root: string): Record<string, unknown> {
  const { syntax, semantics } = view;
  const names = walk(view, fileNamed(view, root, 'names'));
  const declared = (kind: Parameters<typeof syntax.is>[1]): unknown[] =>
    names.filter((node) => syntax.is(node, kind)).map((node) => {
      const name = syntax.nameOfDeclaration(node);
      return name === undefined ? null : syntax.textOf(name);
    });
  const types = fileNamed(view, root, 'types');
  const generic = identifiersNamed(view, types, 'tGeneric')[0];
  const genericType = generic === undefined ? undefined : semantics.typeAt(generic);
  const narrow = walk(view, types).filter(
    (node) => syntax.is(node, 'TypeReference') && syntax.textOf(node) === 'T' && syntax.is(syntax.parentOf(node) ?? node, 'TypeReference'),
  );
  const substituted = narrow.map((node) => semantics.typeFromTypeNode(node));
  return {
    exportAssignment: declared('ExportAssignment'),
    exportEquals: names.filter((node) => syntax.is(node, 'ExportAssignment')).map((node) => syntax.hasFact(node, 'isExportEquals')),
    binary: declared('BinaryExpression'),
    elementAccess: declared('ElementAccessExpression'),
    classes: declared('ClassDeclaration'),
    variables: declared('VariableDeclaration'),
    propertyOf: {
      item: genericType === undefined ? null : (semantics.propertyOf(genericType, 'item') === undefined ? null : 'item'),
      missing: genericType === undefined ? null : semantics.propertyOf(genericType, 'missing') === undefined,
    },
    substitution: substituted.map((type) => ({
      is: semantics.typeIs(type, 'substitution'),
      base: ((base) => (base === undefined ? null : semantics.typeText(base)))(semantics.substitutionBaseOf(type)),
    })),
    files: view.sourceFiles().map((file) => relative(root, syntax.fileNameOf(file))).filter((name) => name.startsWith('src/')).sort(),
  };
}
