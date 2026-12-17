import type * as ts from 'typescript';
import type { DependencyGraph, DependencyNode, FactoryDependency, TokenId } from '../analyzer/types';
import { getSimpleName } from '../analyzer/utils/TokenUtils';
import {
  concat,
  fragment,
  generatedCopy,
  generatedText,
  withNeeds,
  type NamePool,
  type Fragment,
  type HelperId,
  type Piece,
  type UserCopy,
  realm,
} from './fragments';
import { noProviderTypes, type GetProviderTypes } from './providerTypes';
import {
  emitFactoryPolicy,
  emitFactoryRead,
  emitLeaseOpen,
  type PolicyEntry,
} from './factoryLeaseEmitter';
import { inlineRefs, type HelperRefs } from './moduleHelpers';
import { inputRead } from './inputEmitter';
import { aliasPlanOf } from '../analyzer/shared/aliasLinks';
import { DEFAULT_MANY_NAMES, manyContextFunction, type ManyNames } from './manyEmitter';
import { contextTypeName, signalTypeName } from './signalEmitter';
import { observeBegin } from './observationEmitter';
import { READABLE_NAMES, rawName, type MemberNames } from './memberNames';

/**
 * Resolves a TypeScript symbol to a string reference usable in generated code.
 *
 * In direct-symbol mode (unplugin transform), this is just the symbol's name.
 * In imports mode (separate output file), this is `Import_N.SymbolName`.
 */
export type GetImport = (symbol: ts.Symbol) => string;

/**
 * Creates a valid JavaScript function name from a token ID.
 * @param tokenId - The token identifier.
 * @returns A sanitized factory function name.
 */
export function getFactoryName(tokenId: TokenId): string {
  return READABLE_NAMES.factory(tokenId);
}

/**
 * Cache key shared by resolveAll, initialize and destroy.
 * Hand-built graphs omit registrationId and keep the token:index fallback.
 * The index keeps two contributions that share one registrationId apart.
 */
export function multiRegistrationKey(node: DependencyNode, tokenId: TokenId, index: number): string {
  const registrationId = node.service.registrationId;
  if (registrationId) return JSON.stringify(`${registrationId}#${index}`);
  return JSON.stringify(`${tokenId}:${index}`);
}

/** Accessor names of the optimized emitter. `base` is a sanitized token id, plus `_<index>` for a contribution. */
export function getDirectName(tokenId: TokenId, index?: number): string {
  return READABLE_NAMES.direct(tokenId, index);
}

/** Same as {@link getDirectName}, plus the resolve notification of the full profile. */
export function getReadName(tokenId: TokenId): string {
  return READABLE_NAMES.read(tokenId);
}

/**
 * Optimized emitter only. A dependency registered in this container is read through
 * its own accessor instead of the generic resolver. `notify` keeps the full-profile
 * resolve event on every internal read (ADR005, "Événement resolve").
 */
export interface DirectReads {
  notify: boolean;
  /** The names of the members this class reads and declares. Absent: the readable names. */
  members?: MemberNames;
}

function directRead(tokenId: TokenId, direct: DirectReads, receiver = 'this'): string {
  const members = direct.members ?? READABLE_NAMES;
  return direct.notify ? `${receiver}.${members.read(tokenId)}()` : `${receiver}.${members.direct(tokenId)}()`;
}

function isLocalRegistration(graph: DependencyGraph, tokenId: TokenId): boolean {
  const node = graph.nodes.get(tokenId);
  return node !== undefined && node.service.type !== 'parent';
}

/**
 * Resolves constructor argument expressions for a list of dependency token IDs.
 *
 * @param getForeignImport - Like `getImport`, but always emits an explicit
 *   namespace import regardless of default/named export status. Required for
 *   a parent-provided class token: unlike the child's own local dependencies
 *   (which the child file necessarily already imports, since the user wrote
 *   `{ token: X }` there themselves), a class living in the parent's file is
 *   not guaranteed to be in scope in the child's file at all.
 */
function resolutionCalls(hasAsync: boolean, closed = false, receiver = 'this'): { one: string; all: string; internal: boolean } {
  // Closed sync factories must not call the public resolve. ADR006 lines 29-33.
  // `internal` is the one answer to "do the calls go through the private helpers": the emitters
  // take their helper needs from it, so the text of the call and the need cannot drift apart.
  return hasAsync || closed
    ? { one: `${receiver}._resolveInternal`, all: `${receiver}._resolveAllInternal`, internal: true }
    : { one: `${receiver}.resolve`, all: `${receiver}.resolveAll`, internal: false };
}

/**
 * The constructor arguments as text, with the helpers of the generated class that text calls.
 * A caller that writes `text` into a class must declare `needs` there.
 */
export function resolveConstructorArgs(
  dependencies: TokenId[],
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
  hasAsync = false,
  closed = false,
  direct?: DirectReads,
  className?: string,
  providerTypes: GetProviderTypes = noProviderTypes,
): { text: string; needs: HelperId[] } {
  const built = constructorArguments(dependencies, graph, getImport, getForeignImport, hasAsync, closed, direct, className, providerTypes);
  return { text: built.text, needs: built.needs };
}

interface ConstructorArgs {
  text: string;
  needs: HelperId[];
  args: string[];
  /** Positions whose value came from `_neoCtorArg` (a parent read that does not mark). */
  parentIndexes: number[];
}

/** A constructor dependency the child does not register, answered by a parent. The slot stores `new C(arg)`, not `arg`. */
function isUnmarkedParentArg(graph: DependencyGraph, depId: TokenId): boolean {
  if (graph.nodes.has(depId)) return false;
  return graph.parentResolvableTokens?.has(depId) === true || graph.parentClassTokenSymbols?.has(depId) === true;
}

/** True when a class creator of `sorted` (or a multi contribution) reads a parent through `_neoCtorArg`. */
export function readsParentConstructorArg(graph: DependencyGraph, sorted: readonly TokenId[]): boolean {
  const hit = (node: DependencyNode): boolean => {
    if (node.service.implementationSymbol === undefined) return false;
    if (node.service.type === 'factory' || node.service.type === 'value' || node.service.type === 'alias' || node.service.type === 'parent') return false;
    return node.dependencies.some((depId) => isUnmarkedParentArg(graph, depId));
  };
  for (const tokenId of sorted) {
    const node = graph.nodes.get(tokenId);
    if (node !== undefined && hit(node)) return true;
  }
  if (graph.multiNodes !== undefined) {
    for (const nodes of graph.multiNodes.values()) {
      if (nodes.some(hit)) return true;
    }
  }
  return false;
}

/**
 * `new Class(args)`, or a block that marks the result when it is one of the unmarked parent arguments.
 * The mark text is one line: a mutation drops it and the constructor-return test goes red.
 */
function builtClass(className: string, args: readonly string[], parentIndexes: readonly number[]): { expression: string; body: string } {
  if (parentIndexes.length === 0) {
    const expression = `new ${className}(${args.join(', ')})`;
    return { expression, body: `return ${expression};` };
  }
  const bound = parentIndexes.map((index) => `const __neoArg${index} = ${args[index]};`);
  const callArgs = args.map((arg, index) => (parentIndexes.includes(index) ? `__neoArg${index}` : arg)).join(', ');
  const same = parentIndexes.map((index) => `(__neoBuilt as unknown) === __neoArg${index}`).join(' || ');
  const mark = `if (${same}) this._neoBorrow(__neoBuilt);`;
  const body = `${bound.join('\n    ')}
    const __neoBuilt = new ${className}(${callArgs});
    ${mark}
    return __neoBuilt;`;
  const expression = `(() => { ${bound.join(' ')} const __neoBuilt = new ${className}(${callArgs}); ${mark} return __neoBuilt; })()`;
  return { expression, body };
}

function constructorArguments(
  dependencies: TokenId[],
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
  hasAsync: boolean,
  closed: boolean,
  direct: DirectReads | undefined,
  className?: string,
  providerTypes: GetProviderTypes = noProviderTypes,
): ConstructorArgs {
  const calls = resolutionCalls(hasAsync, closed || direct !== undefined);
  let reads = false;
  const called = (argument: string): string => {
    reads = true;
    return `${calls.one}(${argument})`;
  };
  // A generated string key is a compiler-validated constructor edge. Keep its narrowing local to
  // that parameter; the public compatibility overload itself must never manufacture an arbitrary T.
  const calledString = (tokenId: TokenId, position: number): string => {
    const read = called(JSON.stringify(tokenId));
    return calls.internal || className === undefined ? read : `${read} as ConstructorParameters<typeof ${className}>[${position}]`;
  };
  const args: string[] = [];
  const parentIndexes: number[] = [];
  // A parent read used as a constructor argument. It does not mark: the slot stores the new object.
  const parentArg = (argument: string, position: number): string => {
    parentIndexes.push(position);
    // The type argument is the parameter the class declares, so `new` stays checked. A direct call
    // would infer it; the binding that the identity mark compares cannot.
    return className === undefined
      ? `this._neoCtorArg(${argument})`
      : `this._neoCtorArg<ConstructorParameters<typeof ${className}>[${position}]>(${argument})`;
  };
  for (let position = 0; position < dependencies.length; position += 1) {
    const depId = dependencies[position]!;
    const depNode = graph.nodes.get(depId);
    if (direct && isLocalRegistration(graph, depId)) {
      const read = directRead(depId, direct);
      // The accessor has the type of its provider, so the compiler checks this argument against the parameter
      // the class declares: a provider that does not fit its token is an error in the output.
      if (depNode !== undefined && providerTypes(depNode).accessor !== undefined) {
        args.push(read);
        continue;
      }
      // Fallback, for a provider whose type the output cannot name (a type declared in another file and not
      // exported, an anonymous or generic type, a partial useValue read from `extends`, a hand-built graph):
      // the accessor answers `unknown`, and the argument is narrowed where the class declares its parameter.
      // That one assertion names the parameter and nothing else. It rests on an analyzer invariant, not on this
      // text: the edge's token id is the id of the constructor parameter's type
      // (analyzer/shared/registrationGraph.ts, `pushSlot`: `tokens.getTypeId(tokenType)`), and the provider
      // registered under an interface token was checked assignable to that type
      // (analyzer/validators/TypeValidator.ts, `checkTypeCompatibility`; test: packages/core/tests/analyzer/
      // TypeValidation.test.ts, 'should throw TypeMismatchError when provider does not implement token
      // interface'). A class token is not checked there: the public `Injection` type is its only check.
      // Tested: packages/core/tests/generator/t23-getter-types.test.ts, 'keeps `unknown` and narrows at the read'.
      args.push(className === undefined ? read : `${read} as ConstructorParameters<typeof ${className}>[${position}]`);
      continue;
    }
    if (!depNode) {
      // Not registered locally — check whether it's satisfied by a parent/legacy
      // container (see DependencyGraph.parentResolvableTokens for why only this
      // subset of parent-provided tokens is safe to wire this way via a string key).
      // The read is `_neoCtorArg`, not `resolve`: the generic tail would mark a value the slot does not store.
      if (graph.parentResolvableTokens?.has(depId)) {
        args.push(parentArg(JSON.stringify(depId), position));
        continue;
      }
      // A bare class token from the parent: resolved by class identity, not by
      // string, so we need the actual class reference — see parentClassTokenSymbols.
      const classSymbol = graph.parentClassTokenSymbols?.get(depId);
      if (classSymbol) {
        args.push(parentArg(getForeignImport(classSymbol), position));
        continue;
      }
      if (graph.parentProvidedTokens?.has(depId)) {
        // GraphValidator considers this dependency satisfied, but no symbol could
        // be captured for it (should not normally happen) — fail the build instead
        // of shipping a silently broken `undefined`.
        throw new Error(
          `[Generator] Cannot wire dependency '${getSimpleName(depId)}' from a parent/legacy container: ` +
          `it is registered as a class-based (non-interface) token there, and no symbol could be ` +
          `captured to reference it from here. Register '${getSimpleName(depId)}' with ` +
          `useInterface<...>() in the parent container, or register it directly in this container.`
        );
      }
      args.push('undefined');
      continue;
    }

    if (depNode.service.isInterfaceToken || depNode.service.isValueToken) {
      args.push(calledString(depNode.service.tokenId, position));
    } else if (depNode.service.tokenSymbol) {
      args.push(called(getImport(depNode.service.tokenSymbol)));
    } else if (depNode.service.implementationSymbol) {
      args.push(called(getImport(depNode.service.implementationSymbol)));
    } else {
      args.push('undefined');
    }
  }
  return { text: args.join(', '), args, parentIndexes, needs: reads && calls.internal ? ['resolveSingle'] : [] };
}

/**
 * Optimized emitter. What each alias reads, as an expression of the generated class: its canonical target, reached
 * directly (`_direct_<target>()`, no resolve event: the event is the alias token's, fired by the alias accessor), or,
 * when the target is a token a parent provides, through `_neoParent`. The chain is flattened once by
 * `aliasPlanOf`, so every alias names the end of its chain. `as <declared type>` is written only where the target's
 * accessor answers `unknown` and the alias token has a type the output can name: that read is the one place the
 * compiler cannot check, and the analyzer checked it (`aliasTypeMismatch`). A target a parent provides has no accessor
 * of its own to check an override, so the read asks `overrides` first when the profile honours them.
 */
export function aliasReadExpressions(
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
  providerTypes: GetProviderTypes,
  honourOverrides: boolean,
  members: MemberNames = READABLE_NAMES,
): Map<TokenId, string> {
  const reads = new Map<TokenId, string>();
  const plan = aliasPlanOf(graph);
  if (plan === undefined) return reads;
  for (const [tokenId, node] of graph.nodes) {
    if (!plan.isAlias(tokenId)) continue;
    const target = plan.canonicalOf(tokenId);
    const declared = providerTypes(node).accessor;
    if (plan.isLocal(tokenId)) {
      const targetNode = graph.nodes.get(target);
      const known = targetNode !== undefined && providerTypes(targetNode).accessor !== undefined;
      reads.set(tokenId, `this.${members.direct(target)}()${declared !== undefined && !known ? ` as ${declared}` : ''}`);
      continue;
    }
    const key = parentTokenKey(graph, target, getForeignImport);
    const fromParent = `this._neoParent(${key})${declared !== undefined ? ` as ${declared}` : ''}`;
    reads.set(tokenId, honourOverrides ? `(this.overrides.has(${key}) ? this._mock${declared !== undefined ? `<${declared}>` : ''}(${key}) : ${fromParent})` : fromParent);
  }
  return reads;
}

/** The runtime key of a token a parent provides, the way a dependency on it is written (see `constructorArguments`). */
export function parentTokenKey(graph: DependencyGraph, tokenId: TokenId, getForeignImport: GetImport): string {
  if (graph.parentResolvableTokens?.has(tokenId)) return JSON.stringify(tokenId);
  const symbol = graph.parentClassTokenSymbols?.get(tokenId);
  if (symbol) return getForeignImport(symbol);
  throw new Error(
    `[Generator] Cannot read '${getSimpleName(tokenId)}' from a parent/legacy container for an alias or a factory dependency: ` +
    `no registration provides it, and no symbol could be captured to reference it. Register it in this container or in the parent.`,
  );
}

/**
 * Resolves a service's runtime token key expression for use in generated code.
 * This is the value used as both the Map key (for instance caching) and the
 * token argument to `resolve()`.
 */
export function resolveTokenKey(service: DependencyNode['service'], getImport: GetImport): string {
  if (service.isInterfaceToken) return JSON.stringify(service.tokenId);
  if (service.tokenSymbol) return getImport(service.tokenSymbol);
  if (service.implementationSymbol) return getImport(service.implementationSymbol);
  return JSON.stringify(service.tokenId);
}

function dependencyKeyExpression(
  dep: FactoryDependency,
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
): string {
  const service = graph.nodes.get(dep.tokenId)?.service ?? graph.multiNodes?.get(dep.tokenId)?.[0]?.service;
  if (service) return resolveTokenKey(service, getImport);
  return parentTokenKey(graph, dep.tokenId, getForeignImport);
}

function isTransientDependency(dep: FactoryDependency, graph: DependencyGraph): boolean {
  // An alias has no lifecycle of its own: it is the one of the registration its chain ends at.
  const plan = aliasPlanOf(graph);
  const node = graph.nodes.get(plan?.isAlias(dep.tokenId) ? plan.canonicalOf(dep.tokenId) : dep.tokenId);
  if (node) return node.service.lifecycle === 'transient';
  const multi = graph.multiNodes?.get(dep.tokenId);
  if (!multi || multi.length === 0) return false;
  return multi.every((item) => item.service.lifecycle === 'transient');
}

function factoryAllowList(
  service: DependencyNode['service'],
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
): { entries: Array<[string, boolean]>; skipWarm: Map<string, boolean>; locals: Map<string, TokenId> } {
  const flags = new Map<string, boolean>();
  const skipWarm = new Map<string, boolean>();
  const locals = new Map<string, TokenId>();
  for (const dep of service.factoryDependencies ?? []) {
    const key = dependencyKeyExpression(dep, graph, getImport, getForeignImport);
    if (isLocalRegistration(graph, dep.tokenId)) locals.set(key, dep.tokenId);
    const previous = flags.get(key);
    const allFlag = previous || dep.all;
    flags.set(key, allFlag);
    const transientDep = isTransientDependency(dep, graph);
    const already = skipWarm.get(key);
    skipWarm.set(key, already === undefined ? transientDep : already && transientDep);
  }
  return { entries: [...flags.entries()], skipWarm, locals };
}

/**
 * Optimized emitter only. `ctx.resolve` reaches a declared local provider through its own
 * accessor. The generic resolver is called only for a declared token that is not a local
 * single registration (a parent token, a multi token). A factory with no such token has none.
 * The lines are the body of the read member of the declaration: they read from `host`, answer `unknown`, and the
 * lease asserts the type the user's factory text asks for (`as T`), the same contract as the public `resolve<T>(token)`.
 */
function directContextResolve(
  listed: ReturnType<typeof factoryAllowList>,
  direct: DirectReads,
  fallback: () => string,
): string {
  const locals = [...listed.locals.entries()];
  const hasOther = listed.entries.some(([key]) => !listed.locals.has(key));
  // The empty case is unreachable (the allow-list guard of the lease always throws).
  if (locals.length === 0 && !hasOther) return 'return undefined;';
  const lines = locals.map(([key, tokenId], index) => {
    const read = `return ${directRead(tokenId, direct, 'host')};`;
    return !hasOther && index === locals.length - 1 ? read : `if (token === ${key}) ${read}`;
  });
  if (hasOther) lines.push(`return ${fallback()}(token);`);
  return lines.join('\n    ');
}

/**
 * What the factory contexts of a graph still need from the generic resolvers.
 * `opaque`: an opaque factory may ask for any token. `multiAll`: multi tokens a declared
 * factory dependency reads with resolveAll.
 */
export function factoryContextNeeds(graph: DependencyGraph): { opaque: boolean; multiAll: Set<TokenId> } {
  const needs = { opaque: false, multiAll: new Set<TokenId>() };
  const visit = (service: DependencyNode['service']): void => {
    if (service.type !== 'factory' || !service.factorySource) return;
    if (service.opaque === true) needs.opaque = true;
    for (const dep of service.factoryDependencies ?? []) {
      if (dep.all && graph.multiNodes?.has(dep.tokenId)) needs.multiAll.add(dep.tokenId);
    }
  };
  for (const node of graph.nodes.values()) visit(node.service);
  for (const nodes of graph.multiNodes?.values() ?? []) nodes.forEach((node) => visit(node.service));
  return needs;
}

/**
 * What a factory the build does not flag async does with a native `Promise` it answers: it refuses it. The error is
 * built in place (a sync container has no `_neoFail` member) and names the token. `instanceof Promise` sees a promise of
 * this realm only: a promise from another realm, or a PromiseLike that is not a `Promise`, is a thenable service.
 */
function refusePromise(label: string, result = '__neoResult'): string {
  return `if (${result} instanceof ${realm('Promise')}) {
        const __neoRefused = new ${realm('Error')}('NEO_FACTORY_RETURNED_PROMISE: factory ' + ${label} + ' returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>') as Error & { code: string };
        __neoRefused.code = 'NEO_FACTORY_RETURNED_PROMISE';
        throw __neoRefused;
      }`;
}

/**
 * The locals a creator declares in the block where the user's factory text is read. The text can name any of them
 * (`provider: userFactory`, `provider: () => userFactory()`, a const `__neoLease`): the local of that name would be read in
 * its place, or before it is initialized. A local keeps the name it has always had unless the text reads that name and the
 * file declares it (issue #277).
 */
interface FactoryLocals {
  factory: string;
  lease: string;
  context: string;
  expire: string;
  result: string;
  expired: string;
  fail: string;
  resolveMany: string;
}

function factoryLocals(pool: NamePool | undefined, texts: readonly string[]): FactoryLocals {
  const local = (name: string): string => (pool === undefined ? name : pool.local(name, texts));
  return {
    factory: local('userFactory'),
    lease: local('__neoLease'),
    context: local('__neoContext'),
    expire: local('__neoExpire'),
    result: local('__neoResult'),
    expired: local('__neoExpired'),
    fail: local('__neoFail'),
    resolveMany: local('__neoResolveMany'),
  };
}

/**
 * A sync throw from warmup or from the factory must expire the context before it escapes. Only a factory the build
 * flags async (`isAsync`) is awaited. Any other answer is the service as it is, a thenable included, and a native
 * promise is refused with NEO_FACTORY_RETURNED_PROMISE after the context is expired (the catch below).
 */
function emitInvocation(warmup: string, release: string, hasAsync: boolean, isAsync: boolean, label: string, local: FactoryLocals): string {
  const { factory, context, expire, result } = local;
  // The flag covers the synchronous factory call only, not an await continuation.
  // Sync containers never read it: their initialize() does not branch on _syncInit.
  const call = isAsync
    ? `const ${result} = ${factory}(${context});
      if (${result} && typeof (${result} as { then?: unknown }).then === 'function') {
        return ${realm('Promise')}.resolve(${result}).then(
          (value) => { ${expire}(); ${release} return value; },
          (err) => { ${expire}(); ${release} throw err; },
        );
      }
      ${expire}();
      ${release}
      return ${result};`
    : `const ${result} = ${factory}(${context});
      ${expire}();
      ${release}
      ${refusePromise(label, result)}
      return ${result};`;
  const resultBlock = hasAsync
    ? `this._syncInit = (this._syncInit ?? 0) + 1;
    try {
      ${call}
    } finally {
      this._syncInit = (this._syncInit ?? 0) - 1;
    }`
    : call;
  return `try {
    ${warmup}
    ${resultBlock}
  } catch (__neoThrown) { ${expire}(); ${release} throw __neoThrown; }`;
}

/** What a factory emits: the body of its creator, and the static members that belong to its declaration. */
interface FactoryBody {
  body: Fragment;
  /** Static members of the generated class (the policy and the read of a declared factory). Empty for an opaque factory. */
  members: string;
}

/**
 * The type the copied user factory is written against: the public `Factory<T>` return, `T | PromiseLike<T>`
 * (packages/neosyringe/src/types.ts:202), for every factory. The analyzer flags `isAsync` only for an `async` function
 * or a return type named `Promise`/`PromiseLike` (packages/core/src/analyzer/parsers/InjectionParser.ts:725-743), so a union
 * with a promise or a thenable class is a valid factory that the flag does not tell apart. A provider type the output
 * can name types the factory, so a factory that does not fit its registration is an error in the output.
 * `unknown` where the type has no name.
 */
function factoryType(declared: string | undefined, names: ManyNames, className: string): string {
  const answer = declared === undefined ? 'unknown' : `${declared} | PromiseLike<${declared}>`;
  return `(context: ${contextTypeName(className)}) => ${answer}`;
}

/**
 * The first `()` of a parameterless provider is its parameter list. A rewrite that overlaps it
 * adds or replaces a parameter, so the lease stays: the flag was computed on the text before the rewrite.
 */
function rewriteTouchesParameterList(service: DependencyNode['service']): boolean {
  const origin = service.factoryOrigin;
  const source = service.factorySource;
  const rewrites = service.factoryRewrites;
  if (origin === undefined || source === undefined || rewrites === undefined) return false;
  const at = source.indexOf('()');
  if (at < 0) return false;
  const start = origin.start + at;
  const end = start + 2;
  return rewrites.some((rewrite) => rewrite.start < end && start < rewrite.end);
}

function emitFactoryBody(
  service: DependencyNode['service'],
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
  hasAsync: boolean,
  closed: boolean,
  direct: DirectReads | undefined,
  copy: UserCopy,
  className: string,
  factoryId: string,
  declared: string | undefined,
  names: ManyNames = DEFAULT_MANY_NAMES,
  refs: HelperRefs = inlineRefs(className),
  pool?: NamePool,
): FactoryBody {
  const local = factoryLocals(pool, service.factorySource === undefined ? [] : [service.factorySource]);
  const userFactory = concat(
    service.factorySource === undefined
      ? [generatedText('undefined')]
      : copy(service.factorySource, service.factoryOrigin, service.factoryRewrites),
  );
  const label = JSON.stringify(getSimpleName(service.tokenId));
  const opaqueFactory = service.opaque === true;
  const listed = factoryAllowList(service, graph, getImport, getForeignImport);
  const allowed = listed.entries;
  const callsOn = (receiver: string): ReturnType<typeof resolutionCalls> =>
    resolutionCalls(hasAsync, closed || direct !== undefined, receiver);
  // A helper is a need only where its call is written into the text below.
  const needs = new Set<HelperId>();
  const one = (receiver = 'this'): string => {
    const calls = callsOn(receiver);
    if (calls.internal) needs.add('resolveSingle');
    return calls.one;
  };
  const all = (receiver = 'this'): string => {
    const calls = callsOn(receiver);
    if (calls.internal) needs.add('resolveAll');
    return calls.all;
  };
  const warmupLines: string[] = [];
  if (!opaqueFactory) {
    for (const [key, isAll] of allowed) {
      const depIsTransient = listed.skipWarm.get(key) === true;
      if (depIsTransient) continue;
      const local = listed.locals.get(key);
      if (direct && local !== undefined && !isAll) {
        warmupLines.push(`${directRead(local, direct)};`);
        continue;
      }
      warmupLines.push(isAll ? `${all()}(${key});` : `${one()}(${key});`);
    }
  }
  const warmup = warmupLines.join('\n    ');
  const holdStart = '';
  const release = '';
  const typedFactory = `const ${local.factory}: ${factoryType(declared, names, className)} =`;
  // No parameter and no `arguments`: call the function as written. No lease, no policy, no context.
  if (service.factoryParameterless === true && !opaqueFactory && !rewriteTouchesParameterList(service)) {
    const answer = declared === undefined ? 'unknown' : `${declared} | PromiseLike<${declared}>`;
    const call = service.isAsync === true
      ? `const ${local.result} = ${local.factory}();
      if (${local.result} && typeof (${local.result} as { then?: unknown }).then === 'function') {
        return ${realm('Promise')}.resolve(${local.result});
      }
      return ${local.result};`
      : `const ${local.result} = ${local.factory}();
      ${refusePromise(label, local.result)}
      return ${local.result};`;
    const resultBlock = hasAsync
      ? `this._syncInit = (this._syncInit ?? 0) + 1;
    try {
      ${call}
    } finally {
      this._syncInit = (this._syncInit ?? 0) - 1;
    }`
      : call;
    const bare = fragment`const ${local.factory}: () => ${answer} = ${userFactory};
    ${warmup}
    ${resultBlock}`;
    return { body: withNeeds(bare, [...needs]), members: '' };
  }
  if (opaqueFactory) {
    const expireStmt = `const ${local.expire} = () => { ${local.expired} = true; };`;
    const failStmt = `const ${local.fail} = (code: string, detail: string): never => {
      const error = new ${realm('Error')}(code + ': factory ' + ${label} + ' ' + detail) as Error & { code: string };
      error.code = code;
      throw error;
    };`;
    // The batch reads through the context's own `resolve`, after its expiry check: it never reaches the container behind it.
    const expiredGuard = `if (${local.expired}) ${local.fail}('NEO_FACTORY_CONTEXT_EXPIRED', 'context used after the factory returned');`;
    const manyFunction = manyContextFunction(names, local.resolveMany, `${local.context}.resolve`, expiredGuard);
    const opaqueBody = fragment`${typedFactory} ${userFactory};
    let ${local.expired} = false;
    ${expireStmt}
    ${failStmt}
    ${manyFunction}
    const ${local.context} = new ${refs.contextClass}(
      (): ${signalTypeName(className)} => {
        ${expiredGuard}
        return this._neoSignal();
      },
      <T,>(token: ${names.token}<T>): T => {
        ${expiredGuard}
        return ${one()}<T>(token);
      },
      <T,>(token: ${names.token}<T>): T[] => {
        ${expiredGuard}
        return ${all()}<T>(token);
      },
      ${local.resolveMany},
    );
    ${holdStart}
    ${emitInvocation('', release, hasAsync, service.isAsync === true, label, local)}`;
    return { body: withNeeds(opaqueBody, [...needs, 'factoryContext']), members: '' };
  }
  // The read member answers `unknown` for the token of the call, from the `host` it is given.
  const resolveTail = direct
    ? directContextResolve(listed, direct, () => one('host'))
    : `return ${one('host')}(token);`;
  // No declared `all` dependency: the lease refuses every resolveAll, this line is never reached. It still has to be a list.
  const resolveAllTail = direct && !allowed.some(([, isAll]) => isAll) ? 'return [];' : `return ${all('host')}(token);`;
  const entries: PolicyEntry[] = allowed.map(([key, isAll]) => ({ keyExpression: key, mode: isAll ? 'all' : 'simple' }));
  const members = `\n  ${emitFactoryPolicy(className, factoryId, entries, refs)}\n  ${emitFactoryRead(className, factoryId, `if (all) ${resolveAllTail}\n    ${resolveTail}`)}`;
  const declaredBody = fragment`${typedFactory} ${userFactory};
    ${emitLeaseOpen(className, factoryId, label, refs, local)}
    ${holdStart}
    ${emitInvocation(warmup, release, hasAsync, service.isAsync === true, label, local)}`;
  return { body: withNeeds(declaredBody, [...needs, 'factoryPolicy', 'factoryLease']), members };
}

/** A captured useValue is read once. Hand-built graphs keep the original expression. */
function capturedValue(node: DependencyNode, copy: UserCopy): Piece {
  const { valueCapture, valueSource, valueOrigin, valueRewrites } = node.service;
  if (valueCapture !== undefined) return valueCapture;
  if (valueSource !== undefined) return concat(copy(valueSource, valueOrigin, valueRewrites));
  return 'undefined';
}

/** What the observation (topic 22) needs of a creator: the id its events carry, and whether its result is a promise it settles on: only a factory the build flags async. */
interface ObservedCreator {
  /** The registration id: the token id of the graph, `multi:<id>:<index>` for a contribution. */
  id: string;
  /** A factory the build flags async answers a promise, and its end is the settlement; a sync factory or a class provider ends when it returns. */
  settles: boolean;
}

/**
 * One `private create_X(): <type> { ... }` method, then the static members of its declaration. A creator with no type
 * of its own answers `unknown`: that is every factory's, because the creator of an async factory answers a promise and the copied
 * factory is typed `T | PromiseLike<T>`.
 *
 * An observed creator (the build asked for the observation) keeps its body in `_neoRaw_create_X` and the method of the
 * creator wraps it: `begin` before, `end` exactly once, with the settlement of a promise or the error the body throws.
 */
function creator(factoryId: string, body: Piece, needs: readonly HelperId[] = [], returns = 'unknown', members = '', observed?: ObservedCreator): Fragment {
  if (observed === undefined) {
    return withNeeds(fragment`
  private ${factoryId}(): ${returns} {
    ${body}
  }${members}`, needs);
  }
  const raw = rawName(factoryId);
  const run = observed.settles
    ? `return this._neoSettle(__neoEnd, this.${raw}());`
    : `const __neoBuilt = this.${raw}();
      __neoEnd('ok');
      return __neoBuilt;`;
  return withNeeds(fragment`
  private ${factoryId}(): ${returns} {
    const __neoEnd = ${observeBegin('construct', observed.id)};
    try {
      ${run}
    } catch (__neoThrown) {
      __neoEnd('error', __neoThrown);
      throw __neoThrown;
    }
  }

  private ${raw}(): ${returns} {
    ${body}
  }${members}`, needs);
}

/**
 * The `new Class(args)` of a class provider, for an accessor that builds it in place. The caller holds the class
 * symbol, which only a class registration has (packages/core/src/analyzer/graphAdapter.ts:454 drops one without it, and
 * the value and factory nodes at :406 and :432 set none). It does not declare the generic resolver its arguments call
 * (only `resolveSingle`, :194 of this file): the open public `resolve` already asks for it
 * (packages/core/src/generator/DirectEmitter.ts:258), and an accessor is inlined in open mode only.
 */
export function constructionExpression(
  node: DependencyNode,
  symbol: ts.Symbol,
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
  hasAsync: boolean,
  closed: boolean,
  direct: DirectReads | undefined,
  providerTypes: GetProviderTypes,
): { expression: string; needs: HelperId[] } {
  const className = getImport(symbol);
  const args = constructorArguments(node.dependencies, graph, getImport, getForeignImport, hasAsync, closed, direct, className, providerTypes);
  return { expression: builtClass(className, args.args, args.parentIndexes).expression, needs: args.needs };
}

/** `return new Class(args);`, with the need of the generic resolver its arguments call. */
function construction(
  node: DependencyNode,
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
  hasAsync: boolean,
  closed: boolean,
  direct: DirectReads | undefined,
  className: string,
  providerTypes: GetProviderTypes,
): { body: string; needs: HelperId[] } {
  const args = constructorArguments(node.dependencies, graph, getImport, getForeignImport, hasAsync, closed, direct, className, providerTypes);
  return { body: builtClass(className, args.args, args.parentIndexes).body, needs: args.needs };
}

/**
 * The class a hand-built caller declares its factories in, when it does not say: the statics of a declared factory
 * are members of that class. The two emitters of the generator always pass the name of the class they write.
 */
const DEFAULT_CLASS_NAME = 'NeoContainer';

/** Generates a factory method for each service in topological order. */
export function generateFactories(
  graph: DependencyGraph,
  sorted: TokenId[],
  getImport: GetImport,
  getForeignImport: GetImport,
  hasAsync = false,
  closed = false,
  direct?: DirectReads,
  copy: UserCopy = generatedCopy,
  providerTypes: GetProviderTypes = noProviderTypes,
  className = DEFAULT_CLASS_NAME,
  inlined: ReadonlySet<TokenId> = new Set(),
  names: ManyNames = DEFAULT_MANY_NAMES,
  observation = false,
  refs: HelperRefs = inlineRefs(className),
  pool?: NamePool,
): Fragment[] {
  const factories: Fragment[] = [];
  const members = direct?.members ?? READABLE_NAMES;

  for (const tokenId of sorted) {
    const node = graph.nodes.get(tokenId);
    if (!node) continue;
    if (node.service.type === 'parent') continue;
    // An alias builds nothing and keeps nothing: its accessor reads its target, there is no creator.
    if (node.service.type === 'alias') continue;
    // A creator the accessor writes in its own body has no method of its own.
    if (inlined.has(tokenId)) continue;

    const factoryId = members.factory(tokenId);

    // A scope input has no provider: its creator reads the value the scope was given.
    if (node.service.inputSlot !== undefined) {
      factories.push(creator(factoryId, fragment`return ${inputRead(node.service.inputSlot)};`));
      continue;
    }

    if (node.service.type === 'value' && node.service.valueSource !== undefined) {
      factories.push(creator(factoryId, fragment`return ${capturedValue(node, copy)};`, [], providerTypes(node).creator));
      continue;
    }

    if (node.service.type === 'factory' && node.service.factorySource) {
      const emitted = emitFactoryBody(node.service, graph, getImport, getForeignImport, hasAsync, closed, direct, copy, className, factoryId, providerTypes(node).accessor, names, refs, pool);
      factories.push(creator(factoryId, emitted.body, emitted.body.needs, 'unknown', emitted.members, observation ? { id: tokenId, settles: node.service.isAsync === true } : undefined));
    } else {
      if (!node.service.implementationSymbol) {
        throw new Error(
          `[Generator] No implementation symbol for token '${tokenId}'. ` +
          `This is likely a bug — ensure all non-factory registrations have a provider class.`
        );
      }
      const className = getImport(node.service.implementationSymbol);
      const built = construction(node, graph, getImport, getForeignImport, hasAsync, closed, direct, className, providerTypes);
      factories.push(creator(factoryId, built.body, built.needs, providerTypes(node).creator, '', observation ? { id: tokenId, settles: false } : undefined));
    }
  }

  return factories;
}

/** Generates indexed factory methods for multi-registration nodes. */
export function generateMultiFactories(
  graph: DependencyGraph,
  getImport: GetImport,
  getForeignImport: GetImport,
  hasAsync = false,
  closed = false,
  direct?: DirectReads,
  copy: UserCopy = generatedCopy,
  providerTypes: GetProviderTypes = noProviderTypes,
  className = DEFAULT_CLASS_NAME,
  names: ManyNames = DEFAULT_MANY_NAMES,
  observation = false,
  refs: HelperRefs = inlineRefs(className),
  pool?: NamePool,
): Fragment[] {
  const factories: Fragment[] = [];
  if (!graph.multiNodes) return factories;
  const members = direct?.members ?? READABLE_NAMES;

  for (const [tokenId, nodes] of graph.multiNodes) {
    nodes.forEach((node, index) => {
      const factoryId = members.factory(tokenId, index);

      if (node.service.type === 'factory' && node.service.factorySource) {
        const emitted = emitFactoryBody(node.service, graph, getImport, getForeignImport, hasAsync, closed, direct, copy, className, factoryId, providerTypes(node).accessor, names, refs, pool);
        factories.push(creator(factoryId, emitted.body, emitted.body.needs, 'unknown', emitted.members, observation ? { id: `multi:${tokenId}:${index}`, settles: node.service.isAsync === true } : undefined));
      } else if (node.service.type === 'value' && node.service.valueSource !== undefined) {
        factories.push(creator(factoryId, fragment`return ${capturedValue(node, copy)};`, [], providerTypes(node).creator));
      } else {
        if (!node.service.implementationSymbol) return;
        const className = getImport(node.service.implementationSymbol);
        const built = construction(node, graph, getImport, getForeignImport, hasAsync, closed, direct, className, providerTypes);
        factories.push(creator(factoryId, built.body, built.needs, providerTypes(node).creator, '', observation ? { id: `multi:${tokenId}:${index}`, settles: false } : undefined));
      }
    });
  }

  return factories;
}
