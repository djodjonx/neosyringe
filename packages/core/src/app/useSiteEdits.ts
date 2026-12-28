import { NeoTokenError, readingArgument } from '../analyzer/errors/NeoTokenError';
import { formatUnsupportedMarker, resolveNeoMarkerOf, type NeoMarkerName } from '../analyzer/shared/markerProvenance';
import { TokenResolverService } from '../analyzer/shared/TokenResolverService';
import type { AnalysisError, DiagnosticReason } from '../analyzer/types';
import type { NodeRef, ProgramView, SourceFileRef } from '../compiler';
import type { SourceEdit, UsedTokenEntry } from '../model/sourceEdit';

/** What a walk of one file reads: the view it belongs to, and the file. */
interface Reads {
  view: ProgramView;
  file: SourceFileRef;
}

/** Every node of `root`, itself first, in `forEachChild` order, handed to `visit`. */
function walk(view: ProgramView, root: NodeRef, visit: (node: NodeRef) => void): void {
  const step = (node: NodeRef): void => {
    visit(node);
    view.syntax.forEachChild(node, step);
  };
  step(root);
}

/** The marker a call resolves to, or `null` when the node is no call of a marker. */
function markerOf(view: ProgramView, node: NodeRef): ReturnType<typeof resolveNeoMarkerOf> {
  return view.syntax.is(node, 'CallExpression') ? resolveNeoMarkerOf(view.syntax, view.semantics, node) : null;
}

/**
 * The call's result is read by a property, element, call, tag or non-null chain. Marking it PURE lets the bundler delete that
 * later effect. `as`, `satisfies`, `<T>` and parentheses are not a read: emit drops them, so the check walks through them and
 * only then looks for a chain.
 */
function partialCallFeedsChain(syntax: ProgramView['syntax'], node: NodeRef): boolean {
  let current = node;
  let chained = false;
  for (;;) {
    const parent = syntax.parentOf(current);
    if (!parent) return chained;
    const wraps = syntax.is(parent, 'ParenthesizedExpression') || syntax.is(parent, 'AsExpression')
      || syntax.is(parent, 'SatisfiesExpression') || syntax.is(parent, 'TypeAssertionExpression');
    const reads = syntax.is(parent, 'PropertyAccessExpression') || syntax.is(parent, 'ElementAccessExpression')
      || syntax.is(parent, 'NonNullExpression') || syntax.is(parent, 'CallExpression');
    if (wraps && syntax.childOf(parent, 'expression') === current) {
      current = parent;
      continue;
    }
    if (reads && syntax.childOf(parent, 'expression') === current) {
      chained = true;
      current = parent;
      continue;
    }
    if (syntax.is(parent, 'TaggedTemplateExpression') && syntax.childOf(parent, 'tag') === current) {
      chained = true;
      current = parent;
      continue;
    }
    return chained;
  }
}

/**
 * Insert offsets on `file`. A chained call is skipped: its result is already read. A non-string marker is ignored here; the
 * caller reports it.
 */
export function collectDefinePartialConfigPureEdits(view: ProgramView, file: SourceFileRef): SourceEdit[] {
  const edits: SourceEdit[] = [];
  walk(view, view.rootOf(file), (node) => {
    if (markerOf(view, node) === 'definePartialConfig' && !partialCallFeedsChain(view.syntax, node)) {
      const { start } = view.syntax.spanOf(node);
      edits.push({ start, end: start, text: '/* @__PURE__ */ ' });
    }
  });
  return edits;
}

/** The plain position of a node: its origin, and the 0-based line and character of its start. */
function plainPositionOf(reads: Reads, node: NodeRef): Pick<AnalysisError, 'origin' | 'line' | 'character'> {
  const { start, end } = reads.view.syntax.spanOf(node);
  const { line, character } = reads.view.syntax.positionOf(reads.file, start);
  return { origin: { file: reads.view.syntax.fileNameOf(reads.file), start, length: end - start }, line, character };
}

/** What the collector of one file holds: its reads, its resolver and the edits it has so far. */
interface Collector {
  reads: Reads;
  resolver: TokenResolverService;
  typed: boolean;
  edits: SourceEdit[];
  usedTokens?: Map<string, UsedTokenEntry>;
}

function tokenErrorAt(collector: Collector, error: NeoTokenError, node: NodeRef): never {
  const failure = error as NeoTokenError & { analysisErrors?: AnalysisError[] };
  const code = error.code === 'NEO_TOKEN_COLLISION' ? undefined : error.code;
  failure.analysisErrors = [{
    type: 'unsupported',
    ...(code !== undefined ? { code } : {}),
    ...(error.reason !== undefined ? { context: { reason: error.reason as DiagnosticReason } } : {}),
    message: error.message,
    ...plainPositionOf(collector.reads, node),
  }];
  throw failure;
}

/** The id as a typed expression around the type argument `typeArg`: two edits, the type argument text stays in place. */
function pushTyped(collector: Collector, node: NodeRef, typeArg: NodeRef, shape: { brand: 'InterfaceToken' | 'PropertyToken'; id: string; tail: string }): void {
  const { syntax } = collector.reads.view;
  const head = `${JSON.stringify(shape.id)} as string & { __brand: '${shape.brand}'; __type: `;
  collector.edits.push({ start: syntax.spanOf(node).start, end: syntax.spanOf(typeArg).start, text: head });
  collector.edits.push({ start: syntax.spanOf(typeArg).end, end: syntax.spanOf(node).end, text: `${shape.tail} }` });
}

/** The typed property id. `classArg` is the class identifier of the call, `nameLiteral` the property name. */
function pushTypedProperty(collector: Collector, node: NodeRef, property: { classArg: NodeRef; name: string; id: string }): void {
  const { view } = collector.reads;
  const { syntax } = view;
  const { start, end } = syntax.spanOf(node);
  const head = `${JSON.stringify(property.id)} as string & { __brand: 'PropertyToken'; __type: `;
  const nameField = `; __name: ${JSON.stringify(property.name)}`;
  const [first, second] = syntax.childrenOf(node, 'typeArguments');
  if (first && second) {
    // `useProperty<T, C>(...)`: `C` stays where the user wrote it.
    collector.edits.push({ start, end: syntax.spanOf(first).start, text: head });
    collector.edits.push({ start: syntax.spanOf(first).end, end: syntax.spanOf(second).start, text: '; __class: InstanceType<' });
    collector.edits.push({ start: syntax.spanOf(second).end, end, text: `>${nameField} }` });
    return;
  }
  if (first) {
    // `useProperty<T>(...)`: `C` is defaulted, `PropertyToken<T, InstanceType<Constructor<unknown>>>` has an `unknown` class.
    pushTyped(collector, node, first, { brand: 'PropertyToken', id: property.id, tail: `; __class: unknown${nameField}` });
    return;
  }
  // `useProperty(Class, 'name')`: `C` is inferred from the class, and `T` from the type the call is checked against.
  const resolved = view.semantics.aliasOf(view.semantics.typeAt(node))?.typeArguments[0];
  const value = resolved === undefined ? 'unknown' : view.semantics.typeTextAt(resolved, node);
  collector.edits.push({ start, end: syntax.spanOf(property.classArg).start, text: `${head}${value}; __class: InstanceType<typeof ` });
  collector.edits.push({ start: syntax.spanOf(property.classArg).end, end, text: `>${nameField} }` });
}

/** Keeps the first use of a token id, and refuses a second use whose descriptor is another one. */
function noteUsedToken(collector: Collector, found: { node: NodeRef; id: string; descriptor: string; interfaceName: string }): void {
  const { usedTokens } = collector;
  if (!usedTokens) return;
  const previous = usedTokens.get(found.id);
  if (previous && previous.descriptor !== found.descriptor) {
    throw tokenErrorAt(collector, new NeoTokenError(
      'NEO_TOKEN_COLLISION',
      `NEO_TOKEN_COLLISION: ${previous.descriptor} <> ${found.descriptor}`,
    ), found.node);
  }
  if (previous) return;
  const { view, file } = collector.reads;
  const at = view.syntax.positionOf(file, view.syntax.spanOf(found.node).start);
  usedTokens.set(found.id, {
    file: view.syntax.fileNameOf(file),
    line: at.line + 1,
    column: at.character + 1,
    interfaceName: found.interfaceName,
    descriptor: found.descriptor,
  });
}

function recordInterface(collector: Collector, node: NodeRef, typeArg: NodeRef): void {
  const { view } = collector.reads;
  const type = view.semantics.typeFromTypeNode(typeArg);
  let id: string;
  try {
    id = readingArgument(() => view.syntax.textOf(typeArg), () => collector.resolver.getTypeId(type));
  } catch (error: unknown) {
    if (!(error instanceof NeoTokenError)) throw error;
    throw tokenErrorAt(collector, error, node);
  }
  const descriptor = collector.resolver.describeType(type);
  if (collector.typed) pushTyped(collector, node, typeArg, { brand: 'InterfaceToken', id, tail: '' });
  else collector.edits.push({ ...spanEdit(view, node), text: `"${id}"` });
  const symbol = view.semantics.symbolOfType(type);
  noteUsedToken(collector, { node, id, descriptor, interfaceName: symbol === undefined ? id : view.semantics.nameOf(symbol) });
}

function spanEdit(view: ProgramView, node: NodeRef): { start: number; end: number } {
  const { start, end } = view.syntax.spanOf(node);
  return { start, end };
}

function recordProperty(collector: Collector, node: NodeRef): void {
  const { view } = collector.reads;
  const [classArg, nameArg] = view.syntax.childrenOf(node, 'arguments');
  const name = nameArg !== undefined && view.syntax.is(nameArg, 'StringLiteral') ? view.syntax.literalTextOf(nameArg) : undefined;
  if (!classArg || !view.syntax.is(classArg, 'Identifier') || name === undefined) throw new Error(formatUnsupportedMarker(node, view.syntax));
  let id: string;
  try {
    id = collector.resolver.getPropertyTokenId(view.semantics.typeAt(classArg), name);
  } catch (error: unknown) {
    if (!(error instanceof NeoTokenError)) throw error;
    throw tokenErrorAt(collector, error, node);
  }
  if (collector.typed) pushTypedProperty(collector, node, { classArg, name, id });
  else collector.edits.push({ ...spanEdit(view, node), text: JSON.stringify(id) });
}

function record(collector: Collector, node: NodeRef, marker: NeoMarkerName): void {
  if (marker === 'useProperty') {
    recordProperty(collector, node);
    return;
  }
  const [typeArg] = collector.reads.view.syntax.childrenOf(node, 'typeArguments');
  if (typeArg !== undefined) recordInterface(collector, node, typeArg);
}

/**
 * useInterface and useProperty edits on a file of `view`. Positions are taken from that file. The caller applies them once.
 *
 * `options.hash` is for tests. A constant hash puts two descriptors on one id so a cross-file collision can be asserted.
 *
 * `options.typed` is for the ts-patch Program. The id is then written as
 * `"id" as string & { __brand: 'InterfaceToken'; __type: X }` (and the property form), edits around the type
 * argument text, which stays in place so a factory copied from another file still rebinds its names. The checker
 * reads the token type `X` instead of a bare string. tsc erases `as`: the emitted JavaScript is the plain id.
 *
 * The property form has the `__class` of the type that `useProperty` returns (`PropertyToken<T, InstanceType<C>>`,
 * packages/neosyringe/src/types.ts:788-791): `unknown` when `C` is defaulted (one type argument), `InstanceType<C>` when
 * `C` is explicit (its text stays in place), `InstanceType<typeof Class>` when `C` is inferred from the class argument.
 * With no type argument `T` is the one the checker resolved for the call (a type annotation on the token gives it).
 */
export function collectUseSiteEdits(
  view: ProgramView,
  file: SourceFileRef,
  root: string,
  usedTokens?: Map<string, UsedTokenEntry>,
  options?: { hash?: (value: string) => string; typed?: boolean },
): SourceEdit[] {
  const collector: Collector = {
    reads: { view, file },
    resolver: TokenResolverService.of(view.semantics, root, undefined, { ...options, syntax: view.syntax }),
    typed: options?.typed === true,
    edits: [],
    usedTokens,
  };
  walk(view, view.rootOf(file), (node) => {
    const marker = markerOf(view, node);
    if (marker && typeof marker === 'object') throw new Error(formatUnsupportedMarker(node, view.syntax));
    if (marker === 'useInterface' || marker === 'useProperty') record(collector, node, marker);
  });
  return collector.edits;
}
