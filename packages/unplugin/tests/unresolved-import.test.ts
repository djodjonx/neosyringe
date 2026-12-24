import type { SpawnSyncReturns } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { neoSyringePlugin } from '../src/index';
import {
  containerFile,
  LOGGER,
  needsExtension,
  noSuchModule,
  removeProjects,
  unresolvedAt,
  writeProject,
} from '../../core/tests/helpers/unresolvedProject';

// Acceptance line -> test: A11 plugin message, A12 Deno factory body.

/** `deno` of the Deno project: only its `spawnSync` is replaced, every other process is started. */
const deno = vi.hoisted(() => ({ answer: (): string => '' }));

vi.mock('node:child_process', async (actual) => {
  const real = await actual<typeof import('node:child_process')>();
  return {
    ...real,
    spawnSync: (command: string, args: readonly string[], options: object): SpawnSyncReturns<string> => {
      if (command !== 'deno') return real.spawnSync(command, args, options) as unknown as SpawnSyncReturns<string>;
      const stdout = args[0] === '--version' ? 'deno 2.9.9 (stable)\n' : deno.answer();
      return { pid: 1, status: 0, signal: null, stdout, stderr: '', output: [null, stdout, ''] };
    },
  };
});

afterEach(removeProjects);

/** The messages of the errors a Vite build of the plugin stops the transform of `src/container.ts` with. */
function pluginMessages(root: string, project: string): string[] {
  const plugin = neoSyringePlugin.vite({ project: `${root}/${project}` });
  const context = { meta: { watchMode: true }, addWatchFile: () => {} };
  const hook = (name: string, args: unknown[]): unknown => {
    const found: unknown = Reflect.get(plugin, name);
    return typeof found === 'function' ? Reflect.apply(found, context, args) : undefined;
  };
  const file = `${root}/src/container.ts`;
  try {
    hook('buildStart', [{}]);
    hook('transform', [readFileSync(file, 'utf8'), file]);
    return [];
  } catch (error) {
    const found = (error as { analysisErrors?: Array<{ message: string }> }).analysisErrors;
    if (found === undefined) throw error;
    return found.map((item) => item.message).sort();
  } finally {
    hook('closeWatcher', []);
  }
}

describe('an import that names no module in the plugin', () => {
  it('plugin message', () => {
    const container = containerFile(["import { Logger } from './logger';"], ['{ token: Logger }']);
    const root = writeProject({ 'src/logger.ts': LOGGER, 'src/container.ts': container });

    expect(pluginMessages(root, 'tsconfig.json')).toEqual([unresolvedAt('src/container.ts', container, './logger', needsExtension('./logger'))]);
  }, 60_000);

  it('Deno factory body', () => {
    // `pick` is only used in a factory body, `gone` is what a token needs. Neither names a module, on Deno or in a tsconfig project.
    const container = containerFile(
      ["import { Picked } from 'pick';", "import { Gone } from 'gone';", 'interface IMade {}'],
      ['{ token: useInterface<IMade>(), provider: () => new Picked(), useFactory: true, dependencies: [] }', '{ token: Gone }'],
    );
    const root = writeProject({ 'src/container.ts': container });
    writeFileSync(`${root}/deno.json`, '{}');
    deno.answer = () => {
      const to = (name: string): { specifier: string } => ({ specifier: pathToFileURL(`${root}/${name}`).href });
      const dependencies = [
        { specifier: '@djodjonx/neosyringe', code: to('node_modules/@djodjonx/neosyringe/index.d.ts') },
        { specifier: 'pick', code: to('pick.ts') },
        { specifier: 'gone', code: to('gone.ts') },
      ];
      // Deno gives a module it cannot read an entry with the reason.
      const missing = ['pick.ts', 'gone.ts'].map((name) => ({ ...to(name), error: 'Module not found' }));
      return JSON.stringify({ version: 1, modules: [{ kind: 'esm', ...to('src/container.ts'), dependencies }, ...missing] });
    };
    const at = (specifier: string, reason: string): string => unresolvedAt('src/container.ts', container, specifier, reason);

    expect({ deno: pluginMessages(root, 'deno.json'), tsconfig: pluginMessages(root, 'tsconfig.json') }).toEqual({
      deno: [at('gone', 'Module not found'), at('pick', 'Module not found')],
      tsconfig: [at('gone', noSuchModule('gone'))],
    });
  }, 60_000);
});
