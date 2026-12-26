import type { NodeRef, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import type { ProgramView } from '../../compiler';
import type { DependencyGraph, OtherSpelling, TokenId } from '../../model/graph';
import { ClassImports } from '../shared/classImports';
import { literalTokenList } from '../shared/literalTokenList';
import { resolveNeoMarkerOf } from '../shared/markerProvenance';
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

/** The classes the program writes as tokens: by `useInterface<C>()` anywhere, and by the class in a resolve or a factory dependency. */
interface ProgramSpellings {
  interfaces: Set<TokenId>;
  classes: Map<TokenId, NamedClass>;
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
  const receiver = child(syntax, callee, 'expression');
  if (!receiver || !mayResolveTokens(syntax, semantics.typeAt(receiver), semantics)) return undefined;
  return resolutionKind(syntax, callee);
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

/**
 * Reads every file of the program, not only those the view lists: a resolve can be written in a file the container does not
 * import. A call the token service cannot read adds nothing: what is wrong with it is reported where it is analyzed.
 */
function collect(view: ProgramView, tokens: TokenResolverService): ProgramSpellings {
  const { syntax, semantics } = view;
  const found: ProgramSpellings = { interfaces: new Set(), classes: new Map() };

  const interfaceSpelling = (call: NodeRef): void => {
    const [typeArgument] = children(syntax, call, 'typeArguments');
    if (!typeArgument || !isKind(syntax, call, 'CallExpression') || !classOf(view, semantics.typeFromTypeNode(typeArgument))) return;
    found.interfaces.add(tokens.extractInterfaceTokenId(call));
  };
  const classSpelling = (expression: NodeRef, usedIn: SourceFileRef): void => {
    if (!isIn(syntax, expression, 'Expression')) return;
    const value = tokens.resolveToInitializer(expression) ?? expression;
    if (tokens.isUseInterfaceCall(value)) return;
    const [construct] = semantics.signaturesOf(semantics.typeAt(expression), 'construct');
    const symbol = construct && classOf(view, semantics.returnTypeOf(construct));
    const id = symbol && tokens.resolveTokenId(expression);
    if (symbol && id) found.classes.set(id, { symbol, usedIn });
  };
  const attempt = (read: () => void): void => {
    try {
      read();
    } catch {
      // Reported by the analysis of the file that writes it.
    }
  };

  for (const file of view.projectFiles?.() ?? view.sourceFiles()) {
    if (syntax.hasFact(file, 'isDeclarationFile') || syntax.fileNameOf(file).includes('/node_modules/')) continue;
    const text = syntax.textOf(view.rootOf(file));
    // `resolve` alone: a function taken off a context is called under its own name, or under a new one. `dependencies`: a factory
    // names a class there that no other line of its file may name.
    if (!['useInterface', 'resolve', 'dependencies'].some((word) => text.includes(word))) continue;
    const visit = (node: NodeRef): void => {
      if (isKind(syntax, node, 'CallExpression')) {
        attempt(() => {
          if (resolveNeoMarkerOf(syntax, semantics, node) === 'useInterface') interfaceSpelling(node);
          else for (const expression of tokensOfCall(view, node)) classSpelling(expression, file);
        });
      } else if (isKind(syntax, node, 'ObjectLiteralExpression') && propertyExpressionOf(syntax, node, 'dependencies')) {
        attempt(() => {
          for (const expression of takenExpressionsOf(syntax, node)) classSpelling(expression, file);
        });
      }
      syntax.forEachChild(node, visit);
    };
    visit(view.rootOf(file));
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

/** What the program writes in the other spelling of a token, read from every file once. */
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

export function createOtherSpellings(view: ProgramView, root: string, placeOfContainer: (config: ConfigGraph) => ContainerPlace): OtherSpellings {
  const { syntax, semantics } = view;
  let spellings: ProgramSpellings | undefined;
  const tokens = TokenResolverService.of(semantics, root, undefined, { syntax });
  const classes = createClassReferences(syntax, semantics, root);
  const imports = new ClassImports(syntax, semantics, classes, (symbol) => tokens.resolveSymbol(symbol));

  const program = (): ProgramSpellings => (spellings ??= collect(view, tokens));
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
    const { interfaces, classes: named } = program();
    const other = new Map<TokenId, OtherSpelling>();
    const add = (id: TokenId, byInterface: boolean): void => {
      if (other.has(id)) return;
      if (!byInterface) {
        if (interfaces.has(id)) other.set(id, {});
        return;
      }
      const use = named.get(id);
      const spelling = use && usableClass(use, graph);
      if (spelling) other.set(id, spelling);
    };
    // The registrations of this container first: they say how its own tokens are keyed, whatever its parents do.
    for (const [id, node] of graph.nodes) add(id, node.service.isInterfaceToken === true);
    for (const [id, list] of graph.multiNodes ?? []) add(id, list[0].service.isInterfaceToken === true);
    const local = (id: TokenId): boolean => graph.nodes.has(id) || graph.multiNodes?.has(id) === true;
    for (const id of graph.parentResolvableTokens ?? []) if (!local(id)) add(id, true);
    for (const id of graph.parentClassTokens?.keys() ?? []) if (!local(id)) add(id, false);
    if (other.size > 0) graph.otherSpellings = other;
    return graph;
  };

  const canName = (tokenId: TokenId, config: ConfigGraph): boolean => {
    const named = program().classes.get(tokenId);
    return named !== undefined && usableClass(named, placeOfContainer(config)) !== undefined;
  };

  return { mark, canName };
}
