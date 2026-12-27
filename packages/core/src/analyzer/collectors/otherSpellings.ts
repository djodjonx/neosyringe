import type { NodeRef, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import type { ProgramView } from '../../compiler';
import type { DependencyGraph, OtherSpelling, ServiceDefinition, TokenId } from '../../model/graph';
import { ClassImports } from '../shared/classImports';
import { isIn } from '../shared/nodeKinds';
import { createClassReferences, declarationNodes, type ConfigGraph, type InjectionInfo } from '../shared/plainFacts';
import { propertyExpressionOf, takenExpressionsOf } from '../shared/registrationGraph';
import { TokenResolverService } from '../shared/TokenResolverService';

/** A class the container reads for itself, and the file that writes it. */
interface NamedClass {
  symbol: SymbolRef;
  usedIn: SourceFileRef;
}

function classOf(view: ProgramView, type: ReturnType<ProgramView['semantics']['typeAt']>): SymbolRef | undefined {
  const symbol = view.semantics.symbolOfType(type);
  return symbol !== undefined && view.semantics.symbolIs(symbol, 'class') ? symbol : undefined;
}

/** A read the token service cannot follow adds nothing: what is wrong with it is reported where it is analyzed. */
function attempt(read: () => void): void {
  try {
    read();
  } catch {
    // Reported by the analysis of the file that writes it.
  }
}

/** The classes one container reads, by token. */
type ClassReads = Map<TokenId, NamedClass[]>;

function addRead(reads: ClassReads, tokenId: TokenId, ...named: NamedClass[]): void {
  reads.set(tokenId, [...(reads.get(tokenId) ?? []), ...named]);
}

/** A config and every partial it extends, nested ones included. */
function withPartials(config: ConfigGraph, allConfigs: ReadonlyMap<string, ConfigGraph>, seen = new Set<ConfigGraph>()): ConfigGraph[] {
  if (seen.has(config)) return [];
  seen.add(config);
  const partials = (config.extendsLinks ?? []).flatMap((link) => {
    const partial = allConfigs.get(link.key);
    return partial ? withPartials(partial, allConfigs, seen) : [];
  });
  return [config, ...partials];
}

/**
 * What a container reads by the class: the providers and factory `dependencies` of its own list and of its partials, and what
 * its parents hold or answer (a closed one by its roots only). A resolve call or a root never counts: the second keys of a
 * container do not depend on the files that call it.
 */
function createClassReads(view: ProgramView, tokens: TokenResolverService) {
  const { syntax, semantics } = view;
  const cache = new WeakMap<ConfigGraph, ClassReads>();

  const read = (reads: ClassReads, expression: NodeRef | undefined, usedIn: SourceFileRef): void => {
    if (!expression || !isIn(syntax, expression, 'Expression')) return;
    attempt(() => {
      const value = tokens.resolveToInitializer(expression) ?? expression;
      if (tokens.isUseInterfaceCall(value)) return;
      const [construct] = semantics.signaturesOf(semantics.typeAt(expression), 'construct');
      const symbol = construct && classOf(view, semantics.returnTypeOf(construct));
      const id = symbol && tokens.resolveTokenId(expression);
      if (symbol && id) addRead(reads, id, { symbol, usedIn });
    });
  };

  const readRegistration = (reads: ClassReads, { node, definition }: InjectionInfo, usedIn: SourceFileRef): void => {
    // A class-held registration holds its class, whatever builds its value.
    if (definition.isInterfaceToken !== true) read(reads, propertyExpressionOf(syntax, node, 'token'), usedIn);
    if (definition.type === 'factory') {
      for (const expression of takenExpressionsOf(syntax, node)) read(reads, expression, usedIn);
    } else if (definition.type !== 'alias') {
      read(reads, propertyExpressionOf(syntax, node, 'provider'), usedIn);
    }
  };

  const of = (config: ConfigGraph, allConfigs: ReadonlyMap<string, ConfigGraph>): ClassReads => {
    const known = cache.get(config);
    if (known) return known;
    const reads: ClassReads = new Map();
    // Set before the walk: a parent chain that loops reads what is there.
    cache.set(config, reads);
    for (const source of withPartials(config, allConfigs)) {
      for (const info of [...source.localInjections.values(), ...[...(source.multiInjections?.values() ?? [])].flat()]) {
        readRegistration(reads, info, source.sourceFile);
      }
    }
    const parent = config.useContainerKind === 'config' && config.useContainerKey !== undefined ? allConfigs.get(config.useContainerKey) : undefined;
    if (parent) {
      const roots = parent.optimizationMode === 'closed' ? new Set([...(parent.publicRoots ?? []), ...(parent.publicMultiRoots ?? [])]) : undefined;
      for (const [id, named] of of(parent, allConfigs)) if (!roots || roots.has(id)) addRead(reads, id, ...named);
    }
    if (config.useContainerKind === 'declared') {
      for (const [id, entry] of config.legacyParentEntries ?? []) {
        // A class no file can import as a value, and that the container's file does not declare, gets no second key.
        if (entry.symbol && (entry.importedBy || entry.localFile === syntax.fileNameOf(config.sourceFile))) {
          addRead(reads, id, { symbol: entry.symbol, usedIn: config.sourceFile });
        }
      }
    }
    return reads;
  };
  return of;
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

/** The second keys of a container: what it answers in the other spelling of its tokens. */
export interface OtherSpellings {
  /**
   * Says, on `graph`, which of its tokens it answers in the other spelling. A token held by its class answers its interface
   * key. A token held by its interface key answers its class when one of `configs`, the containers of the graph, reads it and
   * can name it (not ambient, not unexported in another file).
   */
  mark<G extends DependencyGraph<unknown>>(graph: G, configs: readonly ConfigGraph[], allConfigs: ReadonlyMap<string, ConfigGraph>): G;
  /** Whether the container of `config` answers `tokenId` by a class. */
  answers(tokenId: TokenId, config: ConfigGraph, allConfigs: ReadonlyMap<string, ConfigGraph>): boolean;
}

/** What the reads of the spellings take from the analysis of the registrations. */
export interface RegistrationReads {
  placeOfContainer(config: ConfigGraph): ContainerPlace;
  /** Whether a `useInterface<C>()` of a registration names a class: an interface key of an interface has no other spelling. */
  namesClass(tokenId: TokenId): boolean;
}

export function createOtherSpellings(view: ProgramView, root: string, { placeOfContainer, namesClass }: RegistrationReads): OtherSpellings {
  const { syntax, semantics } = view;
  const tokens = TokenResolverService.of(semantics, root, undefined, { syntax });
  const classes = createClassReferences(syntax, semantics, root);
  const imports = new ClassImports(syntax, semantics, classes, (symbol) => tokens.resolveSymbol(symbol));
  const readsOf = createClassReads(view, tokens);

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

  const firstUsable = (named: readonly NamedClass[] | undefined, graph: ContainerPlace): OtherSpelling | undefined => {
    for (const candidate of named ?? []) {
      const spelling = usableClass(candidate, graph);
      if (spelling) return spelling;
    }
    return undefined;
  };

  const mark = <G extends DependencyGraph<unknown>>(graph: G, configs: readonly ConfigGraph[], allConfigs: ReadonlyMap<string, ConfigGraph>): G => {
    const other = new Map<TokenId, OtherSpelling>();
    const classOfToken = (id: TokenId): OtherSpelling | undefined =>
      firstUsable(configs.flatMap((config) => readsOf(config, allConfigs).get(id) ?? []), graph);
    const addByInterface = (id: TokenId): void => {
      const spelling = !other.has(id) && namesClass(id) ? classOfToken(id) : undefined;
      if (spelling) other.set(id, spelling);
    };
    const addOwn = (id: TokenId, { isInterfaceToken, tokenClass, implementationClass }: ServiceDefinition): void => {
      if (isInterfaceToken === true) addByInterface(id);
      // With no class to key it by, a token is held under its id, which is its interface key: nothing to add.
      else if (tokenClass ?? implementationClass) other.set(id, {});
    };
    // The registrations of this container first: they say how its own tokens are keyed, whatever its parents do.
    for (const [id, node] of graph.nodes) addOwn(id, node.service);
    for (const [id, list] of graph.multiNodes ?? []) addOwn(id, list[0].service);
    const local = (id: TokenId): boolean => graph.nodes.has(id) || graph.multiNodes?.has(id) === true;
    for (const id of graph.parentResolvableTokens ?? []) if (!local(id)) addByInterface(id);
    // A class of a parent is read by the interface key too, when the file of this container can name it.
    for (const id of graph.parentClassTokens?.keys() ?? []) if (!local(id) && classOfToken(id)) other.set(id, {});
    if (other.size > 0) graph.otherSpellings = other;
    return graph;
  };

  const answers = (tokenId: TokenId, config: ConfigGraph, allConfigs: ReadonlyMap<string, ConfigGraph>): boolean =>
    firstUsable(readsOf(config, allConfigs).get(tokenId), placeOfContainer(config)) !== undefined;

  return { mark, answers };
}
