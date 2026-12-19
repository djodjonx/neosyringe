import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as analyzerEntry from '../../src/analyzer';
import type { TokenManifestEntry } from '../../src/model/tokensManifest';
import { resolveProjectConfig } from '../../src/resolveProjectConfig';
import { emitUnderRoot } from '../emitUnderRoot';
import { createFastProgram, warmLibCache } from '../fastProgram';

// The collection half of the tokens manifest sits on the analyzer side: it reads the program and answers the entries as
// plain data. The generator only writes them.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const neosyringeEntry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');
const scratch: string[] = [];

type Collect = (program: unknown, packageRoot: string, root: string) => TokenManifestEntry[];

function producer(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-entries-'));
  scratch.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@acme/unit' }));
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      rootDir: 'src',
      outDir: 'dist',
      declaration: true,
      skipLibCheck: true,
      lib: ['ES5'],
      types: [],
      paths: { '@djodjonx/neosyringe': [neosyringeEntry] },
    },
    include: ['src'],
  }));
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'src/user.ts'), 'export interface User { id: string }\n');
  writeFileSync(path.join(root, 'src/token.ts'), [
    "import { useInterface } from '@djodjonx/neosyringe';",
    "import type { User } from './user';",
    'export const UserToken = useInterface<User>();',
    '',
  ].join('\n'));
  return root;
}

describe('the tokens manifest entries', () => {
  beforeAll(() => {
    warmLibCache();
  });

  afterAll(() => {
    for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  });

  it('collects the entries', () => {
    const collect = (analyzerEntry as Record<string, unknown>).collectTokenEntries;
    expect(typeof collect).toBe('function');
    const root = producer();
    const resolved = resolveProjectConfig(root);
    const program = createFastProgram(resolved.fileNames, resolved.options);
    emitUnderRoot(program, root);
    const entries = (collect as Collect)(program, root, root);
    expect(entries).toEqual([
      {
        exportPath: 'dist/token.d.ts',
        exportName: 'UserToken',
        runtimeKey: 'User_5e9e902e',
        descriptor: 'v1|named|src/user.ts|User|',
        typeExport: { exportPath: 'dist/user.d.ts', exportName: 'User' },
      },
    ]);
  });
});
