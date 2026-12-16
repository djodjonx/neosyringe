import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));

import { TSContext } from '@djodjonx/neosyringe-core/context';
import { isResolutionUsageError } from '../src/buildEndUsages';
import { neoSyringePlugin } from '../src/index';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../package.json'));
const tspc = require.resolve('ts-patch/bin/tspc.js');
const transformer = path.resolve(here, '../dist/transformer.cjs');
const syringeTypes = path.resolve(here, '../../neosyringe/dist/index.d.mts');
const syringeSource = path.resolve(here, '../../neosyringe/src/index.ts');

const TYPES = `export interface ILogger { log(m: string): string }
export class ConsoleLogger implements ILogger { log(m: string) { return 'log:' + m; } }
`;

/** `Logger` is read by destructuring: an interface token the build cannot follow to its useInterface call. */
const HEAD = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, type ILogger } from './types';
const TOKENS = { Logger: useInterface<ILogger>() } as const;
const { Logger } = TOKENS;
`;

const REGISTRATION = `${HEAD}export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Logger, provider: ConsoleLogger }] });
`;

const USE_SITE = `${HEAD}export const container = defineBuilderConfig({ name: 'A', injections: [] });
export const found = container.resolve(Logger);
`;

/** A token that is a literal: an old reason, reported at the registration, not at the token. */
const OLD_REASON = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: 'config', provider: Object }] });
`;

const dirs: string[] = [];

afterEach(() => {
  TSContext.reset();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'token-object-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  const compilerOptions = {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    strict: true,
    skipLibCheck: true,
    outDir: 'out',
  };
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { ...compilerOptions, paths: { '@djodjonx/neosyringe': [syringeTypes] }, plugins: [{ transform: transformer, transformProgram: true }] },
    include: ['*.ts'],
  }));
  // The bundler plugin reads its own tsconfig, which maps the package to the source the tests mock.
  writeFileSync(path.join(dir, 'tsconfig.plugin.json'), JSON.stringify({
    compilerOptions: { ...compilerOptions, baseUrl: '/', paths: { '@djodjonx/neosyringe': [syringeSource] } },
    include: ['*.ts'],
  }));
  return dir;
}

/** `file(line,column)` of the first NeoSyringe line the transformer prints, as the editor reads it: 1-based. */
function transformerPosition(dir: string, file: string): { code: string; line: number; column: number } | undefined {
  const ran = spawnSync(process.execPath, [tspc, '-p', 'tsconfig.json', '--pretty', 'false'], { cwd: dir, encoding: 'utf8' });
  const match = new RegExp(`^${file.replace('.', '\\.')}\\((\\d+),(\\d+)\\): error TS\\d+: \\[NeoSyringe\\] (NEO_[A-Z_]+)`, 'm').exec(ran.stdout);
  if (!match) return undefined;
  return { code: match[3] as string, line: Number(match[1]), column: Number(match[2]) };
}

interface PluginFailure {
  code: string | undefined;
  line: number;
  /** 1-based, like the transformer. */
  column: number;
  usage: boolean;
}

/** What the bundler plugin throws for the file: at the transform for a registration, at the end of the build for a use site. */
function pluginFailure(dir: string, file: string, source: string): PluginFailure | undefined {
  const previous = process.cwd();
  process.chdir(dir);
  try {
    const plugin = neoSyringePlugin.vite({ project: 'tsconfig.plugin.json' });
    if (Array.isArray(plugin) || typeof plugin.transform !== 'function' || typeof plugin.buildEnd !== 'function') {
      throw new Error('hooks transform et buildEnd attendus');
    }
    const attempt = (run: () => unknown): PluginFailure | undefined => {
      try {
        run();
        return undefined;
      } catch (error) {
        // The error of the transform and the error of the end of the build both carry the analysis errors, nodes included.
        const carried = error as { analysisErrors?: Array<Parameters<typeof isResolutionUsageError>[0]> };
        const first = carried.analysisErrors?.[0];
        if (!first) throw error;
        const at = first.sourceFile.getLineAndCharacterOfPosition(first.node.getStart(first.sourceFile));
        return { code: first.code, line: at.line + 1, column: at.character + 1, usage: isResolutionUsageError(first) };
      }
    };
    const transform = plugin.transform as (code: string, id: string) => unknown;
    const buildEnd = plugin.buildEnd as () => void;
    return attempt(() => transform(source, path.join(dir, file))) ?? attempt(() => buildEnd());
  } finally {
    process.chdir(previous);
  }
}

function site(text: string, needle: string): { line: number; column: number } {
  const at = text.indexOf(needle);
  return { line: text.slice(0, at).split('\n').length, column: at - text.lastIndexOf('\n', at) };
}

describe('An interface token the build cannot follow, on every surface', () => {
  it('plugin and transformer give one code and position', () => {
    const registration = project({ 'types.ts': TYPES, 'reg.ts': REGISTRATION });
    const useSite = project({ 'types.ts': TYPES, 'use.ts': USE_SITE });

    const fromPlugin = pluginFailure(registration, 'reg.ts', REGISTRATION);
    const fromTransformer = transformerPosition(registration, 'reg.ts');
    const expected = site(REGISTRATION, 'Logger, provider');
    expect(fromPlugin?.code).toBe('NEO_TOKEN_UNSUPPORTED');
    expect(fromTransformer?.code).toBe('NEO_TOKEN_UNSUPPORTED');
    expect({ line: fromPlugin?.line, column: fromPlugin?.column }).toEqual(expected);
    expect({ line: fromTransformer?.line, column: fromTransformer?.column }).toEqual(expected);
    // A registration read stops the transform of its own file: it is not a usage error.
    expect(fromPlugin?.usage).toBe(false);

    const usePlugin = pluginFailure(useSite, 'use.ts', USE_SITE);
    const useTransformer = transformerPosition(useSite, 'use.ts');
    const useExpected = site(USE_SITE, 'Logger);');
    expect(usePlugin?.code).toBe('NEO_TOKEN_UNSUPPORTED');
    expect(useTransformer?.code).toBe('NEO_TOKEN_UNSUPPORTED');
    expect({ line: usePlugin?.line, column: usePlugin?.column }).toEqual(useExpected);
    expect({ line: useTransformer?.line, column: useTransformer?.column }).toEqual(useExpected);
    // Only the use site of the new reason is reported with the other resolve checks, once every file is known.
    expect(usePlugin?.usage).toBe(true);
  }, 120_000);

  it('a registration reason keeps its old position', () => {
    const dir = project({ 'old.ts': OLD_REASON });

    const fromPlugin = pluginFailure(dir, 'old.ts', OLD_REASON);
    const fromTransformer = transformerPosition(dir, 'old.ts');
    // The registration object `{ token: 'config', ... }`, not the token: the position of every reason before this change.
    const expected = site(OLD_REASON, "{ token: 'config'");
    expect(fromPlugin?.code).toBe('NEO_TOKEN_UNSUPPORTED');
    expect({ line: fromPlugin?.line, column: fromPlugin?.column }).toEqual(expected);
    expect(fromTransformer?.code).toBe('NEO_TOKEN_UNSUPPORTED');
    expect({ line: fromTransformer?.line, column: fromTransformer?.column }).toEqual(expected);
    // Another NEO_TOKEN_UNSUPPORTED reason stays a registration error.
    expect(fromPlugin?.usage).toBe(false);
  }, 120_000);
});
