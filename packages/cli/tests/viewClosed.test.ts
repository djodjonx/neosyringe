import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProgramView } from '../../core/src/compiler';
import { resolveProjectConfig } from '../../core/src/resolveProjectConfig';
import { TSContext } from '../../core/src/TSContext';
import { emitUnderRoot } from '../../core/tests/emitUnderRoot';
import { createFastProgram, warmLibCache } from '../../core/tests/fastProgram';
import * as entry from '../src/index';
import { emitTokensManifest as emitOnBase } from '../src/tokensManifest';

// The base has no hook and does not export `run`: these loose types stand in until the commit of the change, which gives
// the real signatures and the compile proof.
interface Hooks {
  viewOpened(view: ProgramView): void;
}
const run = (entry as unknown as { run: (argv: string[], hooks?: Hooks) => number | Promise<number> }).run;
const emitTokensManifest = emitOnBase as unknown as (
  request: { tokensManifest: string; contractVersion: string; cwd: string; program?: ProgramView },
  hooks?: Hooks,
) => string;

// Acceptance line -> test (`describe::test`):
// A6 view closed once::the check closes its view once when the analysis succeeds
// A6 view closed once::the check closes its view once when the hook throws
// A6 emitTokensManifest closes its view::once on success and once when the hook throws
// A6 emitTokensManifest closes its view::a view that is given is not opened and not closed

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const neosyringeEntry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');
const scratch: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function projectWith(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-view-closed-')));
  scratch.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@acme/closed', version: '1.0.0' }));
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, rootDir: 'src', outDir: 'dist',
      declaration: true, skipLibCheck: true, lib: ['ES5'], types: [], paths: { '@djodjonx/neosyringe': [neosyringeEntry] },
    },
    include: ['src'],
  }));
  mkdirSync(path.join(root, 'src'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, 'src', name), text);
  return root;
}

const TOKEN = {
  'user.ts': 'export interface User { id: string }\n',
  'token.ts': "import { useInterface } from '@djodjonx/neosyringe';\nimport type { User } from './user';\nexport const UserToken = useInterface<User>();\n",
};

/** A hook that counts the real `close` of each view it sees, and throws `failure` after wrapping it when given. */
function counting(failure?: Error): { hooks: { viewOpened(view: ProgramView): void }; opened: ProgramView[]; closed: () => number } {
  const opened: ProgramView[] = [];
  let closed = 0;
  return {
    opened,
    closed: () => closed,
    hooks: {
      viewOpened(view) {
        opened.push(view);
        const close = view.close.bind(view);
        view.close = () => {
          closed += 1;
          close();
        };
        if (failure) throw failure;
      },
    },
  };
}

describe('view closed once', () => {
  it('the check closes its view once when the analysis succeeds', async () => {
    const root = projectWith({ 'a.ts': 'export const a = 1;\n' });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const probe = counting();
    expect(await run(['--project', path.join(root, 'tsconfig.json'), '--allow-empty'], probe.hooks)).toBe(0);
    expect(probe.opened).toHaveLength(1);
    expect(probe.closed()).toBe(1);
  });

  it('the check closes its view once when the hook throws', async () => {
    const root = projectWith({ 'a.ts': 'export const a = 1;\n' });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const probe = counting(new Error('hook failed'));
    expect(await run(['--project', path.join(root, 'tsconfig.json'), '--allow-empty'], probe.hooks)).toBe(1);
    expect(errors.mock.calls.flat().join('\n')).toContain('hook failed');
    expect(probe.closed()).toBe(1);
  });
});

describe('emitTokensManifest closes its view', () => {
  beforeAll(() => {
    warmLibCache();
  });

  it('once on success and once when the hook throws', () => {
    const root = projectWith(TOKEN);
    const resolved = resolveProjectConfig(root);
    emitUnderRoot(createFastProgram(resolved.fileNames, resolved.options), root);
    const out = path.join(root, 'dist/tokens-manifest.json');
    const request = { tokensManifest: out, contractVersion: 'tokens-v1', cwd: root };

    const success = counting();
    emitTokensManifest(request, success.hooks);
    expect(success.opened).toHaveLength(1);
    expect(success.closed()).toBe(1);

    const failing = counting(new Error('hook failed'));
    expect(() => emitTokensManifest(request, failing.hooks)).toThrow('hook failed');
    expect(failing.closed()).toBe(1);
  });

  it('a view that is given is not opened and not closed', () => {
    const root = projectWith(TOKEN);
    const resolved = resolveProjectConfig(root);
    const program = createFastProgram(resolved.fileNames, resolved.options);
    emitUnderRoot(program, root);
    const view = TSContext.view(program);
    let closed = 0;
    const close = view.close.bind(view);
    view.close = () => {
      closed += 1;
      close();
    };
    const probe = counting();
    emitTokensManifest({ tokensManifest: path.join(root, 'dist/tokens-manifest.json'), contractVersion: 'tokens-v1', cwd: root, program: view }, probe.hooks);
    expect(probe.opened).toEqual([]);
    expect(closed).toBe(0);
  });
});
