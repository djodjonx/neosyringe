import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';

/** #581: the plugin stops the build of a factory that resolves from a container of another file. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];

const KERNEL = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "export class Db { q = 'row' }",
  "export const kernel = defineBuilderConfig({ name: 'Kernel', injections: [{ token: Db }] });",
  '',
].join('\n');
const SOURCE = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { Db, kernel } from './k';",
  'class S { constructor(readonly q: string) {} }',
  'export const app = defineBuilderConfig({ injections: [{ token: S, useFactory: true, dependencies: [], provider: () => new S(kernel.resolve(Db).q) }] });',
  '',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('an imported container in the plugin', { timeout: 30_000 }, () => {
  it('the build fails on a resolve from an imported container', () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-imported-container-plugin-')));
    scratch.push(root);
    const file = path.join(root, 'container.ts');
    writeFileSync(path.join(root, 'k.ts'), KERNEL);
    writeFileSync(file, SOURCE);
    writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        skipLibCheck: true,
        types: [],
        paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
      },
      include: ['*.ts'],
    }));
    const [plugin] = [neoSyringePlugin.vite({ project: path.join(root, 'tsconfig.json') })].flat();
    const transform = plugin?.transform as unknown as (code: string, id: string) => unknown;

    expect(() => transform(SOURCE, file)).toThrow(/NEO_UNDECLARED_FACTORY_DEP: factory 'S' resolves a captured container instead of its context\./);
  });
});
