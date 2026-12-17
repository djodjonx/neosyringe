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
 * Issue #278 through the plugin session: a name the file imports (`Map`) is a binding of the file. The text the plugin
 * writes must read the global `Map`, and still resolve the imported class.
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
function transformed(source: string, siblings: Readonly<Record<string, string>>): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'shadowed-globals-')));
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
  for (const [name, text] of Object.entries(siblings)) writeFileSync(path.join(dir, name), text);
  const plugin = neoSyringePlugin.vite({ project, debug: false });
  if (Array.isArray(plugin) || !hasTransform(plugin)) throw new Error('hook transform attendu');
  const result = plugin.transform(source, file);
  if (typeof result !== 'object' || result === null || !('code' in result) || typeof result.code !== 'string') {
    throw new Error("le plugin n'a rien transformé");
  }
  return result.code;
}

/** The module the plugin wrote, run as a CommonJS module; `modules` answers its imports. */
function load(code: string, modules: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const record: { exports: Record<string, unknown> } = { exports: {} };
  new Function('exports', 'require', js)(record.exports, (id: string) => {
    if (!(id in modules)) throw new Error(`unexpected require ${id}`);
    return modules[id];
  });
  return record.exports;
}

const WORLD = `export class Map { tag = 'my-map'; }\n`;

const SOURCE = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Map } from './world';
export const box = defineBuilderConfig({
  name: 'shadowed',
  injections: [{ token: Map }],
});
`;

describe('a name the container file imports from another module', () => {
  it('imported Map resolves', async () => {
    class ImportedMap { tag = 'my-map'; }
    Object.defineProperty(ImportedMap, 'name', { value: 'Map' });
    const exports = load(transformed(SOURCE, { 'world.ts': WORLD }), { './world': { Map: ImportedMap } });
    const box = exports.box;
    let passed = false;
    try {
      const resolve: unknown = typeof box === 'object' && box !== null ? Reflect.get(box, 'resolve') : undefined;
      if (typeof resolve !== 'function') throw new Error('resolve is not a function');
      let outcome: { value: unknown } | { error: string };
      try {
        const answer: unknown = Reflect.apply(resolve, box, [ImportedMap]);
        outcome = { value: typeof answer === 'object' && answer !== null ? Reflect.get(answer, 'tag') : undefined };
      } catch (error) {
        outcome = { error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
      }
      expect(outcome).toEqual({ value: 'my-map' });
      passed = true;
    } finally {
      // A destroy that fails after a failed assertion must not hide that assertion.
      try {
        const destroy: unknown = typeof box === 'object' && box !== null ? Reflect.get(box, 'destroy') : undefined;
        if (typeof destroy === 'function') await Reflect.apply(destroy, box, []);
      } catch (error) {
        if (passed) throw error;
      }
    }
  });
});
