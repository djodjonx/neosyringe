import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { neoSyringePlugin, type NeoSyringePluginOptions } from '../src/index';

/** The `bun.setup` hook run with a plain build object, outside Bun, then the transform of a container file of the project. */

const SOURCE = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Logger {}
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Logger }] });
`;

interface BuildObject {
  config: { root?: string; entrypoints: string[] };
}

interface Hooks {
  bun?: { setup?: (build: BuildObject) => unknown };
  transform?: unknown;
}

const made: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A working directory that holds no tsconfig, with no tsconfig above it either. */
function workingDirectory(): string {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'bun-root-')));
  made.push(directory);
  vi.spyOn(process, 'cwd').mockReturnValue(directory);
  return directory;
}

function write(file: string, text: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

/** A project folder with a tsconfig and one container file. */
function projectIn(cwd: string, name: string, file = 'main.ts'): string {
  write(path.join(cwd, name, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true }, include: ['**/*.ts'] }));
  return write(path.join(cwd, name, file), SOURCE);
}

function pluginOf(framework: 'bun' | 'esbuild' | 'rollup', options?: NeoSyringePluginOptions): Hooks {
  return neoSyringePlugin.raw(options, { framework } as Parameters<typeof neoSyringePlugin.raw>[1]) as Hooks;
}

/** The text the transform answers for a file of the disk, or the message it threw. */
function transformed(plugin: Hooks, id: string, code = SOURCE): string {
  if (typeof plugin.transform !== 'function') return 'no transform hook';
  try {
    const answer: unknown = Reflect.apply(plugin.transform, {}, [code, id]);
    return typeof answer === 'object' && answer !== null && 'code' in answer && typeof answer.code === 'string' ? answer.code : 'unchanged';
  } catch (error: unknown) {
    return String(error);
  }
}

describe('the project root on Bun', () => {
  it('the bun hook takes the root from the build config', () => {
    const cwd = workingDirectory();
    const file = projectIn(cwd, 'app');
    const plugin = pluginOf('bun');

    // The entry point is in a folder with no tsconfig: only `root` leads to the project.
    plugin.bun?.setup?.({ config: { root: 'app', entrypoints: [write(path.join(cwd, 'elsewhere/entry.ts'), '')] } });

    expect(transformed(plugin, file)).toContain('class NeoContainer');
  });

  it('the entry points give the root when the config has none', () => {
    const cwd = workingDirectory();
    const file = projectIn(cwd, 'app', 'src/main.ts');
    write(path.join(cwd, 'app/jobs/worker.ts'), '');
    const plugin = pluginOf('bun');

    // Relative entry points start at the working directory; the tsconfig is above their common directory.
    plugin.bun?.setup?.({ config: { entrypoints: ['app/src/main.ts', 'app/jobs/worker.ts'] } });

    expect(transformed(plugin, file)).toContain('class NeoContainer');
  });

  it('a relative project keeps the working directory', () => {
    const cwd = workingDirectory();
    const file = projectIn(cwd, 'app');
    projectIn(cwd, 'other');
    const plugin = pluginOf('bun', { project: 'app/tsconfig.json' });

    plugin.bun?.setup?.({ config: { root: 'other', entrypoints: ['other/main.ts'] } });

    expect(transformed(plugin, file)).toContain('class NeoContainer');
  });

  it('a build with no tsconfig forgets the root of the one before', () => {
    const cwd = workingDirectory();
    const file = projectIn(cwd, 'app');
    write(path.join(cwd, 'bare/main.ts'), '');
    const plugin = pluginOf('bun');

    plugin.bun?.setup?.({ config: { entrypoints: ['app/main.ts'] } });
    plugin.bun?.setup?.({ config: { entrypoints: ['bare/main.ts'] } });

    expect(transformed(plugin, file)).toContain(`Could not find tsconfig.json in ${cwd}`);
  });
});

describe('the other bundlers', () => {
  it.each(['esbuild', 'rollup'] as const)('%s output is unchanged: its lines are not counted', (framework) => {
    const cwd = workingDirectory();
    const file = projectIn(cwd, '.');
    const code = `${SOURCE}interface Named { name: string }\nexport const id = useInterface<\n  Named\n>();\n`
      .replace('{ defineBuilderConfig }', '{ defineBuilderConfig, useInterface }');

    const output = transformed(pluginOf(framework), file, code);

    // On Bun the two lines the call lost would be written back before the `;`.
    expect(output).toMatch(/export const id = "[^"\n]+";/);
    expect(output.split('\n').length).toBeGreaterThan(code.split('\n').length + 20);
  });
});
