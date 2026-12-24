import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';

/**
 * A constructor that takes an interface the old container declares would receive a text the old container does not
 * know. The plugin stops the transform of the file.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];

const SOURCE = [
  "import { declareContainerTokens, defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export interface ILog { log(): void }',
  'const legacy = declareContainerTokens<{ ILog: ILog }>({});',
  'export class Audit { constructor(readonly log: ILog) {} }',
  'export const container = defineBuilderConfig({ useContainer: legacy, injections: [{ token: Audit }] });',
  '',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('a declared interface in the plugin', { timeout: 30_000 }, () => {
  it('plugin refuses', () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-declared-plugin-')));
    scratch.push(root);
    const file = path.join(root, 'container.ts');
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
      include: ['container.ts'],
    }));
    const [plugin] = [neoSyringePlugin.vite({ project: path.join(root, 'tsconfig.json') })].flat();
    const transform = plugin?.transform as unknown as (code: string, id: string) => unknown;

    expect(() => transform(SOURCE, file)).toThrow(/NEO_TOKEN_UNSUPPORTED[\s\S]*parameter 'log' of 'Audit' takes 'ILog'/);
  });
});
