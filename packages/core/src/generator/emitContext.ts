import type { ClassReference, DependencyGraph, TokenId } from '../model/graph';
import { generatedCopy, type NamePool, type UserCopy } from './fragments';
import { inlineRefs, type HelperRefs, type SharedHelpers } from './helperRefs';
import { DEFAULT_MANY_NAMES, type ManyNames } from './manyEmitter';
import { READABLE_NAMES, type MemberNames } from './memberNames';
import { noProviderTypes, type GetProviderTypes } from './providerTypes';

// The values every emitter reads, built once by `Generator` for the container it writes. An emitter function takes this context and
// at most four arguments of its own. This file imports no emitter: the emitters import it, so no value travels between them by
// position and no type needs an emitter to be named.

/**
 * Resolves the reference of a class to a string usable in generated code.
 *
 * In direct-symbol mode (unplugin transform), this is just the name of the class.
 * In imports mode (separate output file), this is `Import_N.ClassName`.
 */
export type GetImport = (reference: ClassReference) => string;

/** The default name of the generated container class, for an emitter called with no class of its own. */
export const DEFAULT_CLASS_NAME = 'NeoContainer';

/** What one container's emitters share. The values are fixed before the first emitter runs. */
export interface EmitContext {
  /** The retained graph. Pruned providers must not appear in any member the emitters write. */
  readonly graph: DependencyGraph;
  /** The tokens of `graph` in dependency order. */
  readonly sorted: TokenId[];
  readonly getImport: GetImport;
  /** Like `getImport`, but always an explicit namespace import: the way to name a class a parent container provides. */
  readonly getForeignImport: GetImport;
  readonly hasAsync: boolean;
  readonly closed: boolean;
  /** Runtime profile. Minimal drops `on()`, `override()`, `clearOverrides()` and their state. */
  readonly minimal: boolean;
  /** The generated class has the reconfiguration state: test overrides on, and the full profile or a parent that resets it. */
  readonly reconfigurable: boolean;
  /** The generated `override()` and `clearOverrides()` do a real reconfigure. */
  readonly testOverrides: boolean;
  /** The container has `useContainer` parents. */
  readonly parents: boolean;
  /** The build asked for the observation (topic 22): the creators, the steps and the disposals are observed. */
  readonly observation: boolean;
  /** Name of the generated container class. */
  readonly className: string;
  readonly notFoundErrorClassName: string;
  /** Identity of the container among the artifacts of the build. */
  readonly containerId: string;
  /** Names of the type aliases `resolveMany` and the factory contexts are written with. */
  readonly manyNames: ManyNames;
  /** The names of the per-service members. */
  readonly members: MemberNames;
  /** The pool of the file: a local of a creator takes another name when the user's factory text reads it and the file declares it. */
  readonly names: NamePool | undefined;
  /** What the text calls for the helpers: the names of the module, or the members of the class. */
  readonly refs: HelperRefs;
  /** The helpers of the module this class is written into. Absent: the class carries them. */
  readonly shared: SharedHelpers | undefined;
  /** The type of each getter, from the provider. */
  readonly providerTypes: GetProviderTypes;
  /** How a user expression enters the output. */
  readonly copy: UserCopy;
}

/** The fields of a context that have a default: a caller that writes a context by hand (a test, an emitter alone) gives the others. */
export type EmitContextInit = Pick<EmitContext, 'graph' | 'getImport' | 'getForeignImport'> & Partial<EmitContext>;

/**
 * A context from the values a caller has, the rest at the defaults of an emitter called alone: a sync open container of the
 * full profile, class `NeoContainer`, readable member names, generated text, helpers carried by the class.
 */
export function emitContextOf(init: EmitContextInit): EmitContext {
  const className = init.className ?? DEFAULT_CLASS_NAME;
  const minimal = init.minimal ?? false;
  return {
    sorted: [],
    hasAsync: false,
    closed: false,
    minimal,
    reconfigurable: !minimal,
    testOverrides: false,
    parents: true,
    observation: false,
    notFoundErrorClassName: 'NeoServiceNotFoundError',
    containerId: className,
    manyNames: DEFAULT_MANY_NAMES,
    members: READABLE_NAMES,
    names: undefined,
    refs: inlineRefs(className),
    shared: undefined,
    providerTypes: noProviderTypes,
    copy: generatedCopy,
    ...init,
    className,
  };
}
