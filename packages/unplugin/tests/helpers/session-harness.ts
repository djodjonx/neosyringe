import { rm } from 'node:fs/promises';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { TSContext, programOf } from '@djodjonx/neosyringe-core/context';
import type * as ts from 'typescript';
import { neoSyringePlugin } from '../../src/index';
import { liveSession, sessionStateKey, type SessionState } from '../../src/session';

/**
 * What the topic 04 files share: a temporary project, the plugin driven through its public hooks only, and the
 * release of everything a test opened. A test calls `release()` in `afterEach`.
 */

export const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';";

export function repoRoot(): string {
  let dir = path.resolve(process.cwd());
  for (;;) {
    try {
      readFileSync(path.join(dir, 'pnpm-workspace.yaml'));
      return dir;
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) throw new Error('repository root not found');
      dir = parent;
    }
  }
}

const ROOT = repoRoot();

export function compilerOptions(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    strict: true,
    noLib: true,
    types: [],
    skipLibCheck: true,
    baseUrl: '.',
    paths: { '@djodjonx/neosyringe': [path.join(ROOT, 'packages/neosyringe/src/index.ts')] },
    ...extra,
  };
}

/** The program of the session of an environment as it stands, or undefined when no session is open. */
export function programOfState(state: SessionState, environment?: string): ts.Program | undefined {
  const session = liveSession(state, environment);
  return session ? programOf<ts.Program>(session.view()) : undefined;
}

export function isSessionState(value: unknown): value is SessionState {
  return typeof value === 'object' && value !== null && 'registeredTokens' in value && 'usedTokens' in value;
}

export function stateOf(plugin: object): SessionState {
  const value: unknown = Reflect.get(plugin, sessionStateKey);
  if (!isSessionState(value)) throw new Error('missing session state');
  return value;
}

/** Calls a hook of a plugin object with the given `this`. A hook the plugin does not have is skipped. */
export function callHook(plugin: object, name: string, context: object, args: unknown[]): unknown {
  const hook: unknown = Reflect.get(plugin, name);
  if (typeof hook !== 'function') return undefined;
  return Reflect.apply(hook, context, args);
}

/** The text a transform returned, or `error: <message>` when it threw. */
export function outcome(run: () => string): string {
  try {
    return run();
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

export function captured(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

/** A plugin of one bundler, its hooks called by hand. */
export class Hooks {
  readonly plugin: object;

  constructor(plugin: object) {
    this.plugin = plugin;
  }

  transform(file: string, text?: string, context: object = {}): string {
    const source = text ?? readFileSync(file, 'utf8');
    const result = callHook(this.plugin, 'transform', context, [source, file]);
    if (typeof result === 'string') return result;
    if (typeof result === 'object' && result !== null && 'code' in result && typeof result.code === 'string') return result.code;
    return source;
  }

  buildStart(watchMode = false): void {
    callHook(this.plugin, 'buildStart', { meta: { watchMode } }, [{}]);
  }

  buildEnd(context: object = {}): void {
    callHook(this.plugin, 'buildEnd', context, []);
  }

  watchChange(file: string, event: 'create' | 'update' | 'delete'): void {
    callHook(this.plugin, 'watchChange', {}, [file, { event }]);
  }

  closeBundle(watchMode: boolean): void {
    callHook(this.plugin, 'closeBundle', { meta: { watchMode } }, []);
  }

  closeWatcher(): void {
    callHook(this.plugin, 'closeWatcher', { meta: { watchMode: true } }, []);
  }

  get state(): SessionState {
    return stateOf(this.plugin);
  }
}

/** Temporary projects and the plugins opened on them. */
export class Workspace {
  readonly #dirs: string[] = [];
  readonly #plugins: object[] = [];
  #cwd: string | undefined;

  /** The real path of a new temporary directory: a bundler hands the plugin real paths, never the `/var` of macOS. */
  tempDir(prefix: string): string {
    const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), prefix)));
    this.#dirs.push(dir);
    return dir;
  }

  chdir(dir: string): void {
    this.#cwd ??= process.cwd();
    process.chdir(dir);
  }

  writeFiles(dir: string, files: Record<string, string>): void {
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(dir, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
  }

  writeTsconfig(dir: string, options: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): string {
    const file = path.join(dir, 'tsconfig.json');
    writeFileSync(file, JSON.stringify({ compilerOptions: compilerOptions(options), include: ['**/*.ts'], ...extra }));
    return file;
  }

  /** A Vite plugin. `project` is omitted when the test resolves the tsconfig itself. Closed by `release`. */
  vite(project?: string): Hooks {
    const plugin = neoSyringePlugin.vite(project === undefined ? {} : { project });
    this.#plugins.push(plugin);
    return new Hooks(plugin);
  }

  /**
   * The factory of the plugin as the esbuild adapter of unplugin calls it (`meta.framework` is `esbuild`), driven by an
   * esbuild plugin that does what that adapter does: `onStart` -> buildStart, `onLoad` -> transform, `onEnd` -> buildEnd.
   * `unplugin` gives the adapter no way to read the state of the plugin it builds, and the tests read it.
   */
  esbuild(project: string): { plugin: esbuild.Plugin; hooks: Hooks } {
    const raw = neoSyringePlugin.raw({ project }, { framework: 'esbuild', versions: {} });
    const hooks = new Hooks(raw);
    const context = { meta: { framework: 'esbuild' }, warn: (): void => undefined };
    this.#plugins.push(raw);
    const plugin: esbuild.Plugin = {
      name: 'neosyringe-test-adapter',
      setup(build) {
        build.onStart(() => {
          callHook(raw, 'buildStart', context, [{}]);
        });
        build.onLoad({ filter: /\.ts$/ }, (args) => {
          const text = readFileSync(args.path, 'utf8');
          const result = callHook(raw, 'transform', context, [text, args.path]);
          const code = typeof result === 'object' && result !== null && 'code' in result && typeof result.code === 'string' ? result.code : text;
          return { contents: code, loader: 'ts' };
        });
        build.onEnd(() => {
          callHook(raw, 'buildEnd', context, []);
        });
      },
    };
    return { plugin, hooks };
  }

  /** A Rollup plugin. `project` is omitted when the test resolves the tsconfig itself. Closed by `release`. */
  rollup(project?: string): Hooks {
    const plugin = neoSyringePlugin.rollup(project === undefined ? {} : { project });
    this.#plugins.push(plugin);
    return new Hooks(plugin);
  }

  async release(): Promise<void> {
    await esbuild.stop();
    for (const plugin of this.#plugins.splice(0)) callHook(plugin, 'closeWatcher', { meta: { watchMode: false } }, []);
    if (this.#cwd !== undefined) {
      process.chdir(this.#cwd);
      this.#cwd = undefined;
    }
    TSContext.reset();
    for (const dir of this.#dirs.splice(0)) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
