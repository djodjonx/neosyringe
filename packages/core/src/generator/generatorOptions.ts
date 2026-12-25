import type { CollisionRegistry } from '../model/artifactIdentity';
import type { NamePool, Snapshot } from './fragments';
import type { ModuleHelpers } from './moduleHelpers';

/** What `new Generator(graph, options)` is told besides the graph. */

/** What the identity of an artifact reads: the registry, a test hash, and the root the analysis of the graph used. */
export interface IdentityOptions {
  collisions?: CollisionRegistry;
  hash?: (descriptor: string) => string;
  /** Absent for a caller with no root: the identity is then unrooted. */
  root?: string;
}

/**
 * The options of a {@link Generator}, each by name. Every field is optional: a generator built with `{}` writes the text
 * the optimized emitter writes for a build of its own file, with the debug data in.
 */
export interface GeneratorOptions {
  /**
   * When true, symbol names are referenced directly (e.g. `MyService`) instead of via namespace imports (`Import_0.MyService`).
   * Use true when the generated code is inlined inside the same file as the original definitions (unplugin transform); use false
   * (default) when the generated code is written to a separate output file that needs explicit imports.
   */
  directSymbolNames?: boolean;
  /**
   * True when the project type-checks the output (`tsc`): what the output reads from a partial is written so that it passes, and
   * a type of the user counts as a read. Absent: a bundler erases the types, and the text stays the short one.
   */
  typed?: boolean;
  /**
   * The extension a generated import of a `.tsx` file takes in a file `tsc` compiles (`jsx` when it is emitted as `.jsx`). A `.ts`
   * file is then imported as `.js`, `.mts` as `.mjs` and `.cts` as `.cjs`. Absent: no extension, the form every bundler resolves.
   */
  importExtension?: 'js' | 'jsx';
  /**
   * Directory where the generated file will be written. Used to compute relative import paths when `directSymbolNames` is
   * false. Defaults to `process.cwd()` when not provided.
   */
  outputDir?: string;
  /**
   * Whether to embed the `_graph`/`_dependencyGraph` debug data (token ids and dependency edges) in the generated source at
   * all. This is a true build-time decision: when false, the literal data is never written into the output, so there is
   * nothing for a bundler's dead-code elimination to depend on, which is what matters for the plain `tsc`/ts-patch path. The
   * getters still exist either way (returning `[]` when disabled), so `container._graph` is never `undefined`. Default true.
   */
  debugHelpers?: boolean;
  /**
   * When true, the generated override() / clearOverrides() perform a real reconfigure. When false they reject
   * NEO_TEST_API_DISABLED. The choice is fixed here so the emitted source never reads `process`. Default false.
   */
  testOverrides?: boolean;
  /**
   * Which container emitter to use. `reference` is the generic resolver, kept as the witness; `optimized` emits one direct
   * accessor per registration (DirectEmitter). Absent: `optimized`, for every profile and mode.
   */
  emitter?: 'reference' | 'optimized';
  /** The registry of the build, a hash a test uses to force two descriptors onto one key, and the root the analysis used. */
  identity?: IdentityOptions;
  /**
   * Where the output comes from. `names` is the pool of the source file this output is written into: pass the same pool to
   * every Generator of one file so their bindings never collide with each other or with a name the file declares. Absent: a
   * private pool, which is right when the output has a file of its own. `snapshot` is the text user expressions are copied
   * from. Absent: the files the graph was read from. `shared` is the registry of the helpers every container of the file
   * calls (see `ModuleHelpers`): the caller writes its block once in the module. Absent: this output carries its own helpers.
   */
  provenance?: {
    snapshot?: Snapshot;
    names?: NamePool;
    shared?: ModuleHelpers;
  };
  /**
   * Internal. `linearMax` is the number of rows up to which a dispatch table of the optimized emitter is the linear
   * `if (token === key)` cases and not the shared table: `0` forces the table, `Infinity` forces the cases. Absent:
   * `DISPATCH_LINEAR_MAX`. The reference emitter has no table and ignores it.
   */
  dispatch?: { linearMax?: number };
  /**
   * Optional production observation (topic 22). `true` writes `observe()` and `stateSnapshot()` into the container and
   * observes its constructs, initialize steps and disposals. Absent or false: none of it is written, and the output is the
   * output of a build that never heard of the option.
   */
  observation?: boolean;
}
