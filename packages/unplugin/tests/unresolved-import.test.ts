import type { SpawnSyncReturns } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';
import { neoSyringePlugin } from '../src/index';
import neoSyringeTransformer from '../src/transformer';
import {
  containerFile,
  didYouMean,
  LOGGER,
  needsExtension,
  noSuchModule,
  removeProjects,
  unresolvedAt,
  unresolvedNameAt,
  writeProject,
} from '../../core/tests/helpers/unresolvedProject';
import { IMPORT_MARKER, VueProject } from './helpers/vue-project';

// Acceptance line -> test: A11 plugin message, A12 Deno factory body. Of the token calls: A7 transformer, A10 other refusals,
// A12 component.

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

/** The parsed program of the project at `root`. */
function programOfProject(root: string): ts.Program {
  const parsed = ts.getParsedCommandLineOfConfigFile(`${root}/tsconfig.json`, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  if (parsed === undefined) throw new Error('the tsconfig did not parse');
  return ts.createProgram(parsed.fileNames, parsed.options);
}

/** The text of the error a Vite build of the plugin stops the transform of `src/<name>` with, `''` when it does not. */
function transformFailure(root: string, name: string): string {
  const plugin = neoSyringePlugin.vite({ project: `${root}/tsconfig.json` });
  const context = { meta: { watchMode: true }, addWatchFile: () => {} };
  const hook = (hookName: string, args: unknown[]): unknown => {
    const found: unknown = Reflect.get(plugin, hookName);
    return typeof found === 'function' ? Reflect.apply(found, context, args) : undefined;
  };
  const file = `${root}/src/${name}`;
  try {
    // The build error names its files from the root of the Vite project.
    hook('configResolved', [{ command: 'build', root }]);
    hook('buildStart', [{}]);
    hook('transform', [readFileSync(file, 'utf8'), file]);
    return '';
  } catch (error) {
    return (error as Error).message;
  } finally {
    hook('closeWatcher', []);
  }
}

describe('a token call over a broken import in the plugin', () => {
  it('transformer', () => {
    const app = [
      "import { useInterface } from '@djodjonx/neosyringe';",
      "import type { ILogg } from './k.js';",
      'export const T = useInterface<ILogg>();',
      '',
    ].join('\n');
    const root = writeProject({ 'src/k.ts': 'export interface ILog {}\n', 'src/app.ts': app });
    const previous = process.cwd();
    let found: unknown[] = [];
    try {
      process.chdir(root);
      const next = neoSyringeTransformer(programOfProject(root), undefined, {}, { ts });
      found = next.getGlobalDiagnostics().filter((diagnostic) => String(diagnostic.messageText).startsWith('[NeoSyringe]'))
        .map((diagnostic) => [diagnostic.messageText, diagnostic.start]);
    } finally {
      process.chdir(previous);
    }

    const message = unresolvedNameAt('src/app.ts', app, 'ILogg', app.indexOf('ILogg'), didYouMean('./k.js', 'ILogg', 'ILog'));
    expect(found).toEqual([[`[NeoSyringe] ${message}`, app.indexOf('ILogg')]]);
  }, 60_000);

  it('other refusals', () => {
    const anyType = "import { useInterface } from '@djodjonx/neosyringe';\nexport const v = useInterface<any>();\n";
    const anyValue = [
      "import { useProperty } from '@djodjonx/neosyringe';",
      'const anyValue: any = 1;',
      "export const p = useProperty(anyValue, 'x');",
      '',
    ].join('\n');
    const root = writeProject({ 'src/type.ts': anyType, 'src/value.ts': anyValue });

    // The check keeps its rule: neither call is read by a registration or a resolve.
    expect(new Analyzer(programOfProject(root), { root, validation: 'strict' }).extractAllErrors()).toEqual([]);
    expect(transformFailure(root, 'type.ts')).toMatch(/^src\/type\.ts:2:18 error NEO_TOKEN_UNSUPPORTED\n.+\nFix: /);
    expect(transformFailure(root, 'value.ts')).toMatch(/^src\/value\.ts:3:18 error NEO_TOKEN_UNSUPPORTED\n.+\nFix: /);
  }, 60_000);

  it('component', async () => {
    const project = new VueProject();
    try {
      const vite = await project.vite('serve');
      const source = [
        '<script setup lang="ts">',
        IMPORT_MARKER,
        "import type { IGreeterr } from './types';",
        'const token = useInterface<IGreeterr>();',
        '</script>',
        '',
      ].join('\n');

      expect(() => project.transform(vite, source)).toThrow(/unresolved-import "IGreeterr" at App\.vue:3:15\. /);
    } finally {
      await project.release();
    }
  }, 60_000);
});
