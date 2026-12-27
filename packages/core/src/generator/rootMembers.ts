import type { DependencyGraph, TokenId } from '../model/graph';
import { exportedRootIds } from '../model/exportedRoots';
import { FILL_CHUNK_MAX } from './dispatchEmitter';
import type { GetImport } from './emitContext';
import { realm } from './fragments';
import { isOtherKey, otherSpelledTokens, resolveTokenKey, secondKeyMember } from './tokenKeys';

/** The exported root sets of a closed container and the guard that reads them. */

/**
 * Exported root sets and their guard. Closed mode only. ADR006 lines 29-33.
 *
 * The two sets are the same for every container of the class, so the class builds them once (`__neoReadRootSets`, on the first
 * container, not when the class is defined: a root is an expression of the user's file, and one that is declared further down
 * or comes from an import cycle may not be bound yet) and a container keeps a reference. A container that was made with a root
 * that still read `undefined` does not store them: the next one builds them again. Before, each container built its own two
 * sets, and a closed `create` kept them alive with it (contributing/benchmarks/stage-f-compile-overhead.md, "Runtime cost").
 *
 * The sets are shared by every container of the class, so their type is `ReadonlySet`: the generated code only reads them, and
 * a later change that adds or deletes a token fails the strict typecheck of the emitted program.
 * The two fields read the pair one after the other, so a construction made while a root reads `undefined` builds the pair twice
 * (four sets, nothing kept). This is left as it is: a single read would need a third field and would change the names the
 * guard and its tests read, for a case that lasts only until the root is bound.
 */
export function rootMembers(
  graph: DependencyGraph,
  closed: boolean,
  getImport: GetImport,
  getForeignImport: GetImport,
  className: string,
): { rootFields: string; assertRootMethod: string } {
  const exported = closed ? exportedRootIds(graph) : undefined;
  const rootFields = exported
    ? `\n  private readonly _singleRoots: ReadonlySet<unknown> = ${className}.__neoReadRootSets()[0];\n  private readonly _multiRoots: ReadonlySet<unknown> = ${className}.__neoReadRootSets()[1];`
    : '';
  const fill = exported ? rootSetFill(className, exported, graph, getImport, getForeignImport) : { calls: '', members: '' };
  // A late class is not initialized when the sets are built: its key is read here, only for a token no set holds.
  const late = exported ? otherSpelledTokens(graph, getImport, getForeignImport).filter((token) => token.late) : [];
  const lateRoots = late.flatMap((token) => [
    ...(exported?.single.includes(token.id) ? [`\n    if (!all && ${isOtherKey(token)}) return;`] : []),
    ...(exported?.multi.includes(token.id) ? [`\n    if (all && ${isOtherKey(token)}) return;`] : []),
  ]).join('');
  const assertRootMethod = exported ? `

  private static __neoRootSets?: readonly [ReadonlySet<unknown>, ReadonlySet<unknown>];

  private static __neoReadRootSets(): readonly [ReadonlySet<unknown>, ReadonlySet<unknown>] {
    let __neoSets = ${className}.__neoRootSets;
    if (__neoSets === undefined) {
      const __neoSingle = new ${realm('Set')}<unknown>();
      const __neoMulti = new ${realm('Set')}<unknown>();
      ${fill.calls}
      __neoSets = [__neoSingle, __neoMulti];
      if (!__neoSingle.has(undefined) && !__neoMulti.has(undefined)) ${className}.__neoRootSets = __neoSets;
    }
    return __neoSets;
  }
${fill.members}
  private _assertRoot(token: unknown, all: boolean): void {
    if ((all ? this._multiRoots : this._singleRoots).has(token)) return;${lateRoots}
    const error = new ${realm('Error')}('NEO_ROOT_NOT_EXPORTED: [' + this.name + '] token is not an exported root') as Error & { code: string };
    error.code = 'NEO_ROOT_NOT_EXPORTED';
    throw error;
  }` : '';
  const secondKeys = secondKeyMember(otherSpelledTokens(graph, getImport, getForeignImport), className);
  return { rootFields, assertRootMethod: `${assertRootMethod}${secondKeys}` };
}

/**
 * The statements that fill the two root sets. Up to `FILL_CHUNK_MAX` roots in all they are written in `__neoReadRootSets`; more
 * roots are added by private static members `__neoRootSetsFillSingle<n>` / `__neoRootSetsFillMulti<n>` of at most that many `add`
 * each, called in root order, so no body holds one statement per root.
 */
function rootSetFill(
  className: string,
  exported: { single: readonly TokenId[]; multi: readonly TokenId[] },
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
): { calls: string; members: string } {
  const spelled = otherSpelledTokens(graph, getImport, getForeignImport);
  // A root answers both spellings: the second keys come after the keys of the registrations.
  const adds = (set: string, ids: readonly TokenId[]): string[] => [
    ...rootKeyAdds(set, ids, graph, getImport),
    ...spelled.filter((token) => !token.late && ids.includes(token.id)).map((token) => `${set}.add(${token.other});`),
  ];
  const single = adds('__neoSingle', exported.single);
  const multi = adds('__neoMulti', exported.multi);
  if (single.length + multi.length <= FILL_CHUNK_MAX) {
    return { calls: [...single, ...multi].join('\n      '), members: '' };
  }
  const calls: string[] = [];
  const members: string[] = [];
  for (const [kind, set, lines] of [['Single', '__neoSingle', single], ['Multi', '__neoMulti', multi]] as const) {
    for (let from = 0, index = 0; from < lines.length; from += FILL_CHUNK_MAX, index += 1) {
      const name = `__neoRootSetsFill${kind}${index}`;
      calls.push(`${className}.${name}(${set});`);
      members.push(`  private static ${name}(${set}: Set<unknown>): void {
    ${lines.slice(from, from + FILL_CHUNK_MAX).join('\n    ')}
  }`);
    }
  }
  return { calls: calls.join('\n      '), members: members.length === 0 ? '' : `\n${members.join('\n\n')}\n` };
}

/** One `set.add(key);` statement per root: a literal with one element per root stops `tspc` with TS2590 at about 3000 roots. */
function rootKeyAdds(set: string, ids: readonly TokenId[], graph: DependencyGraph, getImport: GetImport): string[] {
  return ids.map((id) => {
    const node = graph.nodes.get(id) ?? graph.multiNodes?.get(id)?.[0];
    return `${set}.add(${node ? resolveTokenKey(node.service, getImport) : JSON.stringify(id)});`;
  });
}
