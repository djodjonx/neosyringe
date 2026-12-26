import type { NodeRef, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import type { ProgramView } from '../../compiler';
import type { DependencyGraph, OtherSpelling, ServiceDefinition, TokenId } from '../../model/graph';
import { ClassImports } from '../shared/classImports';
import { literalTokenList } from '../shared/literalTokenList';
import { readCalleesAhead, resolveNeoMarkerOf } from '../shared/markerProvenance';
import { isIn, isKind } from '../shared/nodeKinds';
import { createClassReferences, declarationNodes, type ConfigGraph } from '../shared/plainFacts';
import { propertyExpressionOf, takenExpressionsOf } from '../shared/registrationGraph';
import { child, children } from '../shared/syntaxReads';
import { TokenResolverService } from '../shared/TokenResolverService';
import { detachedResolutionKind, mayResolveTokens, resolutionKind } from './resolutionUsages';

/** A class a resolve or a factory dependency of the program names by the class, and the file that does. */
interface NamedClass {
  symbol: SymbolRef;
  usedIn: SourceFileRef;
}

/** A place that may name a class as a token: a read of a container, or the `dependencies` of a factory. */
interface ClassSite {
  node: NodeRef;
  file: SourceFileRef;
  /** The receiver or the function whose type says whether a call reads a container. Absent for a factory. */
  probe?: NodeRef;
}

function classOf(view: ProgramView, type: ReturnType<ProgramView['semantics']['typeAt']>): SymbolRef | undefined {
  const symbol = view.semantics.symbolOfType(type);
  return symbol !== undefined && view.semantics.symbolIs(symbol, 'class') ? symbol : undefined;
}

/** Which read a call makes: of a container or a factory context, or of a function taken off one. */
function kindOfCall(view: ProgramView, call: NodeRef): ReturnType<typeof detachedResolutionKind> {
  const { syntax, semantics } = view;
  const callee = child(syntax, call, 'expression');
  if (isKind(syntax, callee, 'Identifier')) return detachedResolutionKind(syntax, semantics.typeAt(callee), semantics);
  if (!isKind(syntax, callee, 'PropertyAccessExpression')) return undefined;
  // The name first: it is read from the text, the type of the receiver is asked to the compiler.
  const kind = resolutionKind(syntax, callee);
  const receiver = kind && child(syntax, callee, 'expression');
  return receiver && mayResolveTokens(syntax, semantics.typeAt(receiver), semantics) ? kind : undefined;
}

/** The expressions of one `resolve`, `resolveAll` or `resolveMany` call that name a token. */
function tokensOfCall(view: ProgramView, call: NodeRef): readonly NodeRef[] {
  const { syntax } = view;
  const [argument] = children(syntax, call, 'arguments');
  if (!argument || !isIn(syntax, argument, 'Expression')) return [];
  const kind = kindOfCall(view, call);
  if (!kind) return [];
  if (kind !== 'resolveMany') return [argument];
  const list = literalTokenList(syntax, argument);
  return list.kind === 'dynamic' ? [] : list.elements;
}

/** Expressions whose text says they are no class: no request is made for a call that only hands them over. */
const NEVER_A_CLASS = [
  'StringLiteral', 'NumericLiteral', 'NoSubstitutionTemplateLiteral',
  'ArrowFunction', 'FunctionExpression', 'ObjectLiteralExpression',
] as const;

function mayNameClass(syntax: Syntax, argument: NodeRef): boolean {
  if (syntax.is(argument, 'ArrayLiteralExpression')) {
    return children(syntax, argument, 'elements').some((element) => mayNameClass(syntax, element));
  }
  return !NEVER_A_CLASS.some((kind) => syntax.is(argument, kind));
}

/** A call that may read a token, read from its text alone, or a factory registration that lists some. */
function classSite(syntax: Syntax, node: NodeRef, file: SourceFileRef): ClassSite | undefined {
  if (isKind(syntax, node, 'ObjectLiteralExpression')) {
    const registration = ['token', 'provider', 'dependencies'].every((key) => propertyExpressionOf(syntax, node, key));
    return registration ? { node, file } : undefined;
  }
  if (!isKind(syntax, node, 'CallExpression')) return undefined;
  const [argument] = children(syntax, node, 'arguments');
  if (!argument || !mayNameClass(syntax, argument)) return undefined;
  const callee = child(syntax, node, 'expression');
  if (isKind(syntax, callee, 'Identifier')) return { node, file, probe: callee };
  if (!isKind(syntax, callee, 'PropertyAccessExpression') || !resolutionKind(syntax, callee)) return undefined;
  const probe = child(syntax, callee, 'expression');
  return probe && { node, file, probe };
}

/**
 * Walks every file of the program, not only those the view lists: a resolve can be written in a file the container does not
 * import.
 */
function eachNode(view: ProgramView, take: (node: NodeRef, file: SourceFileRef) => void): void {
  const { syntax } = view;
  for (const file of view.projectFiles?.() ?? view.sourceFiles()) {
    if (syntax.hasFact(file, 'isDeclarationFile') || syntax.fileNameOf(file).includes('/node_modules/')) continue;
    const text = syntax.textOf(view.rootOf(file));
    // `resolve` alone: a function taken off a context is called under its own name, or under a new one. `dependencies`: a factory
    // names a class there that no other line of its file may name.
    if (!['useInterface', 'resolve', 'dependencies'].some((word) => text.includes(word))) continue;
    const visit = (node: NodeRef): void => {
      take(node, file);
      syntax.forEachChild(node, visit);
    };
    visit(view.rootOf(file));
  }
}

/** A call the token service cannot read adds nothing: what is wrong with it is reported where it is analyzed. */
function attempt(read: () => void): void {
  try {
    read();
  } catch {
    // Reported by the analysis of the file that writes it.
  }
}

/** The classes the program writes by `useInterface<C>()`: a call of one type argument and no argument. */
function interfaceSpellings(view: ProgramView, tokens: TokenResolverService): Set<TokenId> {
  const { syntax, semantics } = view;
  const calls: NodeRef[] = [];
  eachNode(view, (node) => {
    if (!isKind(syntax, node, 'CallExpression') || children(syntax, node, 'arguments').length > 0) return;
    if (children(syntax, node, 'typeArguments').length === 1) calls.push(node);
  });
  readCalleesAhead(syntax, semantics, calls);
  const found = new Set<TokenId>();
  for (const call of calls) {
    attempt(() => {
      if (!isKind(syntax, call, 'CallExpression') || resolveNeoMarkerOf(syntax, semantics, call) !== 'useInterface') return;
      const [typeArgument] = children(syntax, call, 'typeArguments');
      if (typeArgument && classOf(view, semantics.typeFromTypeNode(typeArgument))) found.add(tokens.extractInterfaceTokenId(call));
    });
  }
  return found;
}

/** The classes the program names by the class, in a read of a container or in the `dependencies` of a factory. */
function classSpellings(view: ProgramView, tokens: TokenResolverService): Map<TokenId, NamedClass> {
  const { syntax, semantics } = view;
  const sites: ClassSite[] = [];
  eachNode(view, (node, file) => {
    const site = classSite(syntax, node, file);
    if (site) sites.push(site);
  });
  // One request for every receiver and function: the reads of `kindOfCall` find their types on the view.
  semantics.typesAt(sites.flatMap((site) => site.probe ?? []));

  const found = new Map<TokenId, NamedClass>();
  const classSpelling = (expression: NodeRef, usedIn: SourceFileRef): void => {
    if (!isIn(syntax, expression, 'Expression')) return;
    const value = tokens.resolveToInitializer(expression) ?? expression;
    if (tokens.isUseInterfaceCall(value)) return;
    const [construct] = semantics.signaturesOf(semantics.typeAt(expression), 'construct');
    const symbol = construct && classOf(view, semantics.returnTypeOf(construct));
    const id = symbol && tokens.resolveTokenId(expression);
    if (symbol && id) found.set(id, { symbol, usedIn });
  };
  for (const { node, file } of sites) {
    attempt(() => {
      const taken = isKind(syntax, node, 'ObjectLiteralExpression') ? takenExpressionsOf(syntax, node) : tokensOfCall(view, node);
      for (const expression of taken) classSpelling(expression, file);
    });
  }
  return found;
}

function isAmbient(syntax: Syntax, declaration: NodeRef): boolean {
  if (syntax.hasFact(syntax.sourceFileOf(declaration), 'isDeclarationFile')) return false;
  // The port names no `declare` modifier: the class, or a namespace or module around it, is read as it is written.
  for (let node: NodeRef | undefined = declaration; node && !syntax.is(node, 'SourceFile'); node = syntax.parentOf(node)) {
    if (/^(export\s+)?(default\s+)?declare\s/.test(syntax.textOf(node))) return true;
  }
  return false;
}

/** Where a container is written: its file, and where its statement starts. */
export type ContainerPlace = Pick<DependencyGraph<unknown>, 'sourceFileName' | 'variableStatementStart'>;

/**
 * Where `declaration` is bound for the container of `graph`, in its file: before it, after it (`late`: not initialized yet when
 * the container is built), or not at all.
 */
function placeOf(syntax: Syntax, declaration: NodeRef, graph: ContainerPlace): 'before' | 'late' | undefined {
  const at = graph.variableStatementStart;
  if (at === undefined || syntax.fileNameOf(syntax.sourceFileOf(declaration)) !== graph.sourceFileName) return undefined;
  const holder = syntax.parentOf(declaration);
  if (!holder) return undefined;
  if (!syntax.is(holder, 'SourceFile')) {
    const span = syntax.spanOf(holder);
    if (at < span.start || at >= span.end) return undefined;
  }
  return syntax.spanOf(declaration).start < at ? 'before' : 'late';
}

/** What the program writes in the other spelling of a token. Each spelling is read from every file, once, and only when a token needs it. */
export interface OtherSpellings {
  /**
   * Says, on `graph`, which of its tokens the program also writes in the other spelling. A class no code of the container's
   * file can name (ambient, or not exported) is left out.
   */
  mark<G extends DependencyGraph<unknown>>(graph: G): G;
  /**
   * Whether the container of `config` can name the class the program writes `tokenId` with. A class it cannot name is not
   * answered beside its interface key: the check refuses it.
   */
  canName(tokenId: TokenId, config: ConfigGraph): boolean;
}

/** What the reads of the spellings take from the analysis of the registrations. */
export interface RegistrationReads {
  placeOfContainer(config: ConfigGraph): ContainerPlace;
  /** Whether a `useInterface<C>()` of a registration names a class: an interface key of an interface has no other spelling. */
  namesClass(tokenId: TokenId): boolean;
}

export function createOtherSpellings(view: ProgramView, root: string, { placeOfContainer, namesClass }: RegistrationReads): OtherSpellings {
  const { syntax, semantics } = view;
  let interfaces: Set<TokenId> | undefined;
  let named: Map<TokenId, NamedClass> | undefined;
  const tokens = TokenResolverService.of(semantics, root, undefined, { syntax });
  const classes = createClassReferences(syntax, semantics, root);
  const imports = new ClassImports(syntax, semantics, classes, (symbol) => tokens.resolveSymbol(symbol));

  const writtenByInterface = (): Set<TokenId> => (interfaces ??= interfaceSpellings(view, tokens));
  const writtenByClass = (): Map<TokenId, NamedClass> => (named ??= classSpellings(view, tokens));
  const usableClass = (named: NamedClass, graph: ContainerPlace): OtherSpelling | undefined => {
    const [declaration] = declarationNodes(semantics, named.symbol);
    if (!declaration || isAmbient(syntax, declaration)) return undefined;
    const reference = imports.ofParent(named.symbol, named.usedIn);
    if (reference.global) return undefined;
    if (reference.path !== graph.sourceFileName) return reference.unimportable ? undefined : { classToken: reference };
    const place = placeOf(syntax, declaration, graph);
    if (!place) return undefined;
    return place === 'late' ? { classToken: reference, late: true } : { classToken: reference };
  };

  const mark = <G extends DependencyGraph<unknown>>(graph: G): G => {
    const other = new Map<TokenId, OtherSpelling>();
    const add = (id: TokenId, byInterface: boolean): void => {
      if (other.has(id)) return;
      if (!byInterface) {
        if (writtenByInterface().has(id)) other.set(id, {});
        return;
      }
      if (!namesClass(id)) return;
      const use = writtenByClass().get(id);
      const spelling = use && usableClass(use, graph);
      if (spelling) other.set(id, spelling);
    };
    const addOwn = (id: TokenId, { isInterfaceToken, tokenClass, implementationClass }: ServiceDefinition): void => {
      if (isInterfaceToken === true) add(id, true);
      // With no class to key it by, a token is held under its id, which is its interface key: nothing to add.
      else if (tokenClass ?? implementationClass) add(id, false);
    };
    // The registrations of this container first: they say how its own tokens are keyed, whatever its parents do.
    for (const [id, node] of graph.nodes) addOwn(id, node.service);
    for (const [id, list] of graph.multiNodes ?? []) addOwn(id, list[0].service);
    const local = (id: TokenId): boolean => graph.nodes.has(id) || graph.multiNodes?.has(id) === true;
    for (const id of graph.parentResolvableTokens ?? []) if (!local(id)) add(id, true);
    for (const id of graph.parentClassTokens?.keys() ?? []) if (!local(id)) add(id, false);
    if (other.size > 0) graph.otherSpellings = other;
    return graph;
  };

  const canName = (tokenId: TokenId, config: ConfigGraph): boolean => {
    const use = writtenByClass().get(tokenId);
    return use !== undefined && usableClass(use, placeOfContainer(config)) !== undefined;
  };

  return { mark, canName };
}
