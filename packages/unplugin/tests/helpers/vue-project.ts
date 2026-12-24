import path from 'node:path';
import { rspack } from '@rspack/core';
import webpack from 'webpack';
import { neoSyringePlugin } from '../../src/index';
import { callHook, Hooks, Workspace } from './session-harness';

/**
 * A temporary project with a container file, and the plugin driven on a component as a bundler drives it: a transform
 * runs only on an id `transformInclude` takes.
 */

export const TYPES = [
  'export interface IGreeter { greet(): string }',
  'export interface IOther { other(): string }',
  '',
].join('\n');

export const CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import type { IGreeter } from './types';",
  "export class Greeter implements IGreeter { greet() { return 'hello'; } }",
  'export const container = defineBuilderConfig({',
  '  injections: [{ token: useInterface<IGreeter>(), provider: Greeter }],',
  '});',
  '',
].join('\n');

export const IMPORT_MARKER = "import { useInterface } from '@djodjonx/neosyringe';";
export const IMPORT_GREETER = "import type { IGreeter } from './types';";

export interface Output {
  code: string;
  map: unknown;
}

export interface Seen {
  watched: string[];
  warnings: string[];
  invalidated: string[];
}

export class VueProject {
  readonly workspace = new Workspace();
  readonly dir: string;
  readonly tsconfig: string;
  readonly seen: Seen = { watched: [], warnings: [], invalidated: [] };
  readonly #context: object;

  constructor() {
    this.dir = this.workspace.tempDir('neo-vue-');
    this.workspace.writeFiles(this.dir, { 'types.ts': TYPES, 'container.ts': CONTAINER });
    this.tsconfig = this.workspace.writeTsconfig(this.dir);
    this.#context = {
      addWatchFile: (file: string) => this.seen.watched.push(file),
      warn: (message: string) => this.seen.warnings.push(message),
      environment: {
        name: 'client',
        moduleGraph: {
          getModuleById: (id: string) => ({ id }),
          invalidateModule: (module: { id: string }) => this.seen.invalidated.push(module.id),
        },
      },
    };
  }

  file(name: string): string {
    return path.join(this.dir, name);
  }

  /** A Vite plugin after `configResolved`; a `serve` one has its dev server too. */
  async vite(command: 'serve' | 'build'): Promise<Hooks> {
    const hooks = this.workspace.vite(this.tsconfig);
    callHook(hooks.plugin, 'configResolved', {}, [{ command, root: this.dir }]);
    if (command === 'serve') await callHook(hooks.plugin, 'configureServer', {}, [{}]);
    return hooks;
  }

  takes(hooks: Hooks, id: string): boolean {
    return callHook(hooks.plugin, 'transformInclude', {}, [id]) === true;
  }

  /** The result of the transform of `code` under the id of the file `name`, or undefined when it is left as it is. */
  transform(hooks: Hooks, code: string, name = 'App.vue'): Output | undefined {
    const id = this.file(name);
    this.workspace.writeFiles(this.dir, { [name.split('?')[0]!]: code });
    if (!this.takes(hooks, id)) return undefined;
    const result = callHook(hooks.plugin, 'transform', this.#context, [code, id]);
    if (typeof result !== 'object' || result === null || !('code' in result) || typeof result.code !== 'string') return undefined;
    return { code: result.code, map: 'map' in result ? result.map : null };
  }

  watchChange(hooks: Hooks, name: string): void {
    callHook(hooks.plugin, 'watchChange', this.#context, [this.file(name), { event: 'update' }]);
  }

  /** The id the container file registers `IGreeter` under, in quotes, as a call is replaced by it. */
  greeterId(hooks: Hooks): string {
    const output = this.transform(hooks, CONTAINER, 'container.ts');
    const found = /"IGreeter_[0-9a-f]+"/.exec(output?.code ?? '')?.[0];
    if (found === undefined) throw new Error('the container file holds no IGreeter id');
    return found;
  }

  release(): Promise<void> {
    return this.workspace.release();
  }
}

/** The rules of a real webpack or Rspack compiler with the plugin, never run: what `use` of the loader rule answers. */
export function loaderUse(framework: 'webpack' | 'rspack', context: string): (data: { resource: string }) => unknown[] {
  const compiler = framework === 'webpack'
    ? webpack({ context, plugins: [neoSyringePlugin.webpack()] })
    : rspack({ context, plugins: [neoSyringePlugin.rspack()] });
  const rules: readonly unknown[] = compiler.options.module.rules;
  for (const rule of rules) {
    if (typeof rule !== 'object' || rule === null || !('enforce' in rule) || !('use' in rule)) continue;
    const use = rule.use;
    if (rule.enforce === 'pre' && typeof use === 'function') return (data) => use(data) as unknown[];
  }
  throw new Error(`no ${framework} loader rule`);
}
