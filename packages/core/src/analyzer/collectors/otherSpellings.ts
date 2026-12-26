import type { NodeRef, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import type { ProgramView } from '../../compiler';
import type { ClassReference, DependencyGraph, TokenId } from '../../model/graph';
import { ClassImports } from '../shared/classImports';
import { literalTokenList } from '../shared/literalTokenList';
import { resolveNeoMarkerOf } from '../shared/markerProvenance';
import { isIn, isKind } from '../shared/nodeKinds';
import { createClassReferences, declarationNodes } from '../shared/plainFacts';
import { child, children } from '../shared/syntaxReads';
import { TokenResolverService } from '../shared/TokenResolverService';
import { mayResolveTokens, resolutionKind, textCallsResolve } from './resolutionUsages';

/** A class a resolve of the program names by the class, and the file that does. */
interface NamedClass {
  symbol: SymbolRef;
  usedIn: SourceFileRef;
}

/** The classes the program writes as tokens: by `useInterface<C>()` anywhere, and by the class in a resolve. */
interface ProgramSpellings {
  interfaces: Set<TokenId>;
  classes: Map<TokenId, NamedClass>;
}

function classOf(view: ProgramView, type: ReturnType<ProgramView['semantics']['typeAt']>): SymbolRef | undefined {
  const symbol = view.semantics.symbolOfType(type);
  return symbol !== undefined && view.semantics.symbolIs(symbol, 'class') ? symbol : undefined;
}

/** The expressions of one `resolve`, `resolveAll` or `resolveMany` call that name a token. */
function tokensOfCall(view: ProgramView, call: NodeRef): readonly NodeRef[] {
  const { syntax, semantics } = view;
  const callee = child(syntax, call, 'expression');
  if (!isKind(syntax, callee, 'PropertyAccessExpression')) return [];
  const kind = resolutionKind(syntax, callee);
  const [argument] = children(syntax, call, 'arguments');
  const receiver = child(syntax, callee, 'expression');
  if (!kind || !argument || !receiver || !isIn(syntax, argument, 'Expression')) return [];
  if (!mayResolveTokens(syntax, semantics.typeAt(receiver), semantics)) return [];
  if (kind !== 'resolveMany') return [argument];
  const list = literalTokenList(syntax, argument);
  return list.kind === 'dynamic' ? [] : list.elements;
}

/**
 * Reads every file of the program, not only those the view lists: a resolve can be written in a file the container does not
 * import. A call the token service cannot read adds nothing: what is wrong with it is reported where it is analyzed.
 */
function collect(view: ProgramView, root: string): ProgramSpellings {
  const { syntax, semantics } = view;
  const tokens = TokenResolverService.of(semantics, root, undefined, { syntax });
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
    if (!text.includes('useInterface') && !textCallsResolve(text)) continue;
    const visit = (node: NodeRef): void => {
      if (isKind(syntax, node, 'CallExpression')) {
        attempt(() => {
          if (resolveNeoMarkerOf(syntax, semantics, node) === 'useInterface') interfaceSpelling(node);
          else for (const expression of tokensOfCall(view, node)) classSpelling(expression, file);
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

/** True when `declaration` is bound, under its name, where the container of `graph` is written, and before it. */
function boundBeforeContainer(syntax: Syntax, declaration: NodeRef, graph: DependencyGraph<unknown>): boolean {
  const at = graph.variableStatementStart;
  if (at === undefined || syntax.fileNameOf(syntax.sourceFileOf(declaration)) !== graph.sourceFileName) return false;
  const holder = syntax.parentOf(declaration);
  if (!holder || syntax.spanOf(declaration).start >= at) return false;
  if (syntax.is(holder, 'SourceFile')) return true;
  const span = syntax.spanOf(holder);
  return span.start <= at && at < span.end;
}

/**
 * Says, on each graph, which of its tokens the program also writes in the other spelling. A class no code of the container's
 * file can name (ambient, or not exported) is left out: its resolve stays a missing token, and the build stays green.
 */
export function createOtherSpellings(view: ProgramView, root: string): <G extends DependencyGraph<unknown>>(graph: G) => G {
  const { syntax, semantics } = view;
  let spellings: ProgramSpellings | undefined;
  const classes = createClassReferences(syntax, semantics, root);
  const imports = new ClassImports(syntax, semantics, classes, (symbol) => symbol);

  const usableClass = (named: NamedClass, graph: DependencyGraph<unknown>): ClassReference | undefined => {
    const [declaration] = declarationNodes(semantics, named.symbol);
    if (!declaration || isAmbient(syntax, declaration)) return undefined;
    const reference = imports.ofParent(named.symbol, named.usedIn);
    if (reference.generic || reference.global) return undefined;
    const inContainerFile = reference.path === graph.sourceFileName;
    if (inContainerFile && boundBeforeContainer(syntax, declaration, graph)) return reference;
    // An importable class declared after the container, in its file, is not initialized when the container is built.
    return inContainerFile || reference.unimportable ? undefined : reference;
  };

  return <G extends DependencyGraph<unknown>>(graph: G): G => {
    spellings ??= collect(view, root);
    const { interfaces, classes: named } = spellings;
    const other = new Map<TokenId, { classToken?: ClassReference }>();
    const add = (id: TokenId, byInterface: boolean): void => {
      if (other.has(id)) return;
      if (!byInterface) {
        if (interfaces.has(id)) other.set(id, {});
        return;
      }
      const use = named.get(id);
      const classToken = use && usableClass(use, graph);
      if (classToken) other.set(id, { classToken });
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
}
