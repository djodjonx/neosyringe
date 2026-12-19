import * as ts from 'typescript';
import {
  formatUnsupportedMarker,
  NeoTokenError,
  resolveNeoMarker,
  TokenResolverService,
  type AnalysisError,
} from '@djodjonx/neosyringe-core/analyzer';

/** The plain position of a node: its origin, and the 0-based line and character of its start. */
function plainPositionOf(sourceFile: ts.SourceFile, node: ts.Node): Pick<AnalysisError, 'origin' | 'line' | 'character'> {
  const start = node.getStart(sourceFile);
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
  return { origin: { file: sourceFile.fileName, start, length: node.getEnd() - start }, line, character };
}

export type SourceEdit = { start: number; end: number; text: string };

/**
 * The call's result is read by a property, element, call, tag or non-null
 * chain. Marking it PURE lets the bundler delete that later effect.
 * `as`, `satisfies`, `<T>` and parentheses are not a read. Emit drops them,
 * so the check walks through them and only then looks for a chain.
 */
function partialCallFeedsChain(node: ts.Node): boolean {
  let current = node;
  let chained = false;
  for (;;) {
    const parent = current.parent;
    if (!parent) return chained;
    if (
      (ts.isParenthesizedExpression(parent) ||
        ts.isAsExpression(parent) ||
        ts.isSatisfiesExpression(parent) ||
        ts.isTypeAssertionExpression(parent)) &&
      parent.expression === current
    ) {
      current = parent;
      continue;
    }
    if (
      (ts.isPropertyAccessExpression(parent) ||
        ts.isElementAccessExpression(parent) ||
        ts.isNonNullExpression(parent)) &&
      parent.expression === current
    ) {
      chained = true;
      current = parent;
      continue;
    }
    if (ts.isCallExpression(parent) && parent.expression === current) {
      chained = true;
      current = parent;
      continue;
    }
    if (ts.isTaggedTemplateExpression(parent) && parent.tag === current) {
      chained = true;
      current = parent;
      continue;
    }
    return chained;
  }
}

/**
 * Insert offsets on `sourceFile`. A chained call is skipped: its result is
 * already read. A non-string marker is ignored here; the caller reports it.
 */
export function collectDefinePartialConfigPureEdits(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
): SourceEdit[] {
  const edits: SourceEdit[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const marker = resolveNeoMarker(checker, node);
      if (marker === 'definePartialConfig' && !partialCallFeedsChain(node)) {
        const start = node.getStart(sourceFile);
        edits.push({ start, end: start, text: '/* @__PURE__ */ ' });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return edits;
}

export type UsedTokenEntry = {
  file: string;
  line: number;
  column: number;
  interfaceName: string;
  /** Full canonical descriptor, kept so a later file can detect a hash collision. */
  descriptor: string;
};

/**
 * useInterface and useProperty edits on an existing SourceFile.
 * Positions are taken from that file. The caller applies them once.
 *
 * `options.hash` is for tests. A constant hash puts two descriptors on one id
 * so a cross-file collision can be asserted.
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
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  root: string,
  usedTokens?: Map<string, UsedTokenEntry>,
  options?: { hash?: (value: string) => string; typed?: boolean },
): SourceEdit[] {
  const resolver = new TokenResolverService(checker, root, undefined, options);
  const typed = options?.typed === true;
  const edits: SourceEdit[] = [];

  /** The id as a typed expression around the type argument `typeArg`: two edits, the type argument text stays in place. */
  const pushTyped = (
    node: ts.CallExpression,
    typeArg: ts.TypeNode,
    brand: 'InterfaceToken' | 'PropertyToken',
    id: string,
    tail: string,
  ): void => {
    const head = `${JSON.stringify(id)} as string & { __brand: '${brand}'; __type: `;
    edits.push({ start: node.getStart(sourceFile), end: typeArg.getStart(sourceFile), text: head });
    edits.push({ start: typeArg.getEnd(), end: node.getEnd(), text: `${tail} }` });
  };

  /** The typed property id. `classArg` is the class identifier of the call, `nameLiteral` the property name. */
  const pushTypedProperty = (node: ts.CallExpression, classArg: ts.Identifier, nameLiteral: string, id: string): void => {
    const start = node.getStart(sourceFile);
    const head = `${JSON.stringify(id)} as string & { __brand: 'PropertyToken'; __type: `;
    const nameField = `; __name: ${JSON.stringify(nameLiteral)}`;
    const typeArgs = node.typeArguments ?? [];
    const first = typeArgs[0];
    const second = typeArgs[1];
    if (first && second) {
      // `useProperty<T, C>(...)`: `C` stays where the user wrote it.
      edits.push({ start, end: first.getStart(sourceFile), text: head });
      edits.push({ start: first.getEnd(), end: second.getStart(sourceFile), text: '; __class: InstanceType<' });
      edits.push({ start: second.getEnd(), end: node.getEnd(), text: `>${nameField} }` });
      return;
    }
    if (first) {
      // `useProperty<T>(...)`: `C` is defaulted, `PropertyToken<T, InstanceType<Constructor<unknown>>>` has an `unknown` class.
      pushTyped(node, first, 'PropertyToken', id, `; __class: unknown${nameField}`);
      return;
    }
    // `useProperty(Class, 'name')`: `C` is inferred from the class, and `T` from the type the call is checked against.
    const resolved = checker.getTypeAtLocation(node).aliasTypeArguments?.[0];
    const value = resolved === undefined ? 'unknown' : checker.typeToString(resolved, node, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope);
    edits.push({ start, end: classArg.getStart(sourceFile), text: `${head}${value}; __class: InstanceType<typeof ` });
    edits.push({ start: classArg.getEnd(), end: node.getEnd(), text: `>${nameField} }` });
  };

  const tokenErrorAt = (error: NeoTokenError, node: ts.CallExpression): never => {
    const failure = error as NeoTokenError & { analysisErrors?: AnalysisError[] };
    const code = error.code === 'NEO_TOKEN_BOUNDARY_UNSUPPORTED' ? error.code : undefined;
    failure.analysisErrors = [{
      type: 'unsupported',
      ...(code !== undefined ? { code } : {}),
      message: error.message,
      ...plainPositionOf(sourceFile, node),
    }];
    throw failure;
  };

  const record = (node: ts.CallExpression, marker: 'useInterface' | 'useProperty'): void => {
    if (marker === 'useInterface' && node.typeArguments && node.typeArguments.length > 0) {
      const nodeStart = node.getStart(sourceFile);
      const typeArg = node.typeArguments[0];
      const type = checker.getTypeFromTypeNode(typeArg);
      let tokenId: string;
      try {
        tokenId = resolver.getTypeId(type);
      } catch (error: unknown) {
        if (!(error instanceof NeoTokenError)) throw error;
        throw tokenErrorAt(error, node);
      }
      const descriptor = resolver.describeType(type);
      if (typed) pushTyped(node, typeArg, 'InterfaceToken', tokenId, '');
      else edits.push({ start: nodeStart, end: node.getEnd(), text: `"${tokenId}"` });
      if (usedTokens) {
        const previous = usedTokens.get(tokenId);
        if (previous && previous.descriptor !== descriptor) {
          throw tokenErrorAt(new NeoTokenError(
            'NEO_TOKEN_COLLISION',
            `NEO_TOKEN_COLLISION: ${previous.descriptor} <> ${descriptor}`,
          ), node);
        }
        if (!previous) {
          const line = sourceFile.getLineAndCharacterOfPosition(nodeStart);
          usedTokens.set(tokenId, {
            file: sourceFile.fileName,
            line: line.line + 1,
            column: line.character + 1,
            interfaceName: type.getSymbol()?.getName() ?? tokenId,
            descriptor,
          });
        }
      }
      return;
    }
    if (marker === 'useProperty') {
      const classArg = node.arguments[0];
      const nameArg = node.arguments[1];
      if (!classArg || !ts.isIdentifier(classArg) || !nameArg || !ts.isStringLiteral(nameArg)) {
        throw new Error(formatUnsupportedMarker(node));
      }
      const classType = checker.getTypeAtLocation(classArg);
      const tokenId = resolver.getPropertyTokenId(classType, nameArg.text);
      if (typed) {
        pushTypedProperty(node, classArg, nameArg.text, tokenId);
        return;
      }
      edits.push({
        start: node.getStart(sourceFile),
        end: node.getEnd(),
        text: JSON.stringify(tokenId),
      });
    }
  };

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const marker = resolveNeoMarker(checker, node);
      if (marker && typeof marker === 'object') {
        throw new Error(formatUnsupportedMarker(node));
      }
      if (marker === 'useInterface' || marker === 'useProperty') record(node, marker);
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return edits;
}
