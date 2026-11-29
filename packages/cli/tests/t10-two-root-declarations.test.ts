import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { resolveProjectConfig } from '../../core/src/resolveProjectConfig';
import { emitUnderRoot } from '../../core/tests/emitUnderRoot';
import { createFastProgram, warmLibCache } from '../../core/tests/fastProgram';
import { emitTokensManifest } from '../src/tokensManifest';

/**
 * Topic 10, step 4: one source built under two absolute roots gives the same declarations and the same tokens
 * manifest, byte for byte. What a consumer reads from a package does not name the machine that built it.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const neosyringeEntry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');
const scratch: string[] = [];

/** The same producer package, written under a new real directory. */
function producer(): string {
  const root = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t10-two-roots-'))), 'checkout-' + scratch.length);
  scratch.push(root);
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@acme/two-roots', version: '1.0.0' }));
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
  writeFileSync(path.join(root, 'src/user.ts'), 'export interface User { id: string }\n');
  writeFileSync(path.join(root, 'src/token.ts'), `
    import { useInterface } from '@djodjonx/neosyringe';
    import type { User } from './user';
    export const UserToken = useInterface<User>();
  `);
  return root;
}

function build(root: string): { declarations: string; manifest: string } {
  const resolved = resolveProjectConfig(root);
  emitUnderRoot(createFastProgram(resolved.fileNames, resolved.options), root);
  const out = path.join(root, 'dist/tokens-manifest.json');
  emitTokensManifest({ tokensManifest: out, contractVersion: 'tokens-v1', cwd: root });
  return {
    declarations: ['user.d.ts', 'token.d.ts'].map((name) => readFileSync(path.join(root, 'dist', name), 'utf8')).join('\n---\n'),
    manifest: readFileSync(out, 'utf8'),
  };
}

describe('T10 declarations and manifest under two roots', () => {
  beforeAll(() => {
    warmLibCache();
  });

  afterEach(() => {
    for (const dir of scratch.splice(0)) rmSync(path.dirname(dir), { recursive: true, force: true });
  });

  it('T10-M1 declarations and tokens manifest built under two absolute roots are byte for byte equal', () => {
    const first = build(producer());
    const second = build(producer());
    expect(first.manifest).toContain('UserToken');
    expect(first.declarations).toContain('UserToken');
    expect(second.declarations).toBe(first.declarations);
    expect(second.manifest).toBe(first.manifest);
  });
});
