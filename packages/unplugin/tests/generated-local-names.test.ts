import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));

import * as ts from 'typescript';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import { neoSyringePlugin } from '../src/index';

/**
 * Issue #277 through the plugin session: the pool of the file is seeded with the names declared in the scopes around each
 * container, and the container written inside a function must not capture the `userFactory` that function declares.
 */

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const dirs: string[] = [];
let cwdToRestore: string | undefined;

afterEach(() => {
  if (cwdToRestore !== undefined) {
    process.chdir(cwdToRestore);
    cwdToRestore = undefined;
  }
  TSContext.reset();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Hooks = { transform: (code: string, id: string) => unknown };

function hasTransform(plugin: object): plugin is Hooks {
  return 'transform' in plugin && typeof plugin.transform === 'function';
}

/** The text the plugin writes for `source`, a strict project of one file on disk. */
function transformed(source: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'generated-local-names-')));
  dirs.push(dir);
  if (cwdToRestore === undefined) cwdToRestore = process.cwd();
  process.chdir(dir);
  const project = path.join(dir, 'tsconfig.json');
  writeFileSync(project, JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      lib: ['ES2022'],
      types: [],
      baseUrl: REPO,
      paths: { '@djodjonx/neosyringe': ['packages/neosyringe/src/index.ts'] },
    },
  }));
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'app.ts');
  writeFileSync(file, source);
  const plugin = neoSyringePlugin.vite({ project, debug: false });
  if (Array.isArray(plugin) || !hasTransform(plugin)) throw new Error('hook transform attendu');
  const result = plugin.transform(source, file);
  if (typeof result !== 'object' || result === null || !('code' in result) || typeof result.code !== 'string') {
    throw new Error("le plugin n'a rien transformé");
  }
  return result.code;
}

/** The module the plugin wrote, run as a CommonJS module. */
function load(code: string): Record<string, unknown> {
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const record: { exports: Record<string, unknown> } = { exports: {} };
  new Function('exports', 'require', js)(record.exports, () => ({}));
  return record.exports;
}

const SOURCE = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface IUser { n: string }
export const tUser = useInterface<IUser>();
export function build() {
  const userFactory = (): IUser => ({ n: 'u' });
  const inner = defineBuilderConfig({
    name: 'inner',
    injections: [{ token: tUser, useFactory: true, dependencies: [], provider: userFactory }],
  });
  return inner;
}
`;

describe('generated locals in a container written inside a function', () => {
  it('a container in a function with a local userFactory resolves', async () => {
    const exports = load(transformed(SOURCE));
    const make = exports.build;
    if (typeof make !== 'function') throw new Error('build is not exported');
    const box: unknown = Reflect.apply(make, undefined, []);
    try {
      const resolve: unknown = typeof box === 'object' && box !== null ? Reflect.get(box, 'resolve') : undefined;
      if (typeof resolve !== 'function') throw new Error('resolve is not a function');
      let outcome: { value: unknown } | { error: string };
      try {
        const answer: unknown = Reflect.apply(resolve, box, [exports.tUser]);
        outcome = { value: typeof answer === 'object' && answer !== null ? Reflect.get(answer, 'n') : undefined };
      } catch (error) {
        outcome = { error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
      }
      expect(outcome).toEqual({ value: 'u' });
    } finally {
      const destroy: unknown = typeof box === 'object' && box !== null ? Reflect.get(box, 'destroy') : undefined;
      if (typeof destroy === 'function') await Reflect.apply(destroy, box, []);
    }
  });
});
