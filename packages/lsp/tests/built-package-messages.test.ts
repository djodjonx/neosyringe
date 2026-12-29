import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HashUtils } from '@djodjonx/neosyringe-core/testing';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import init from '../src/index';

/** What the editor says of a built package. Needs `pnpm build` (core and neosyringe). */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const scratch: string[] = [];
const TIMEOUT = 60_000;
const BUILT = 'built packages share no partial: register its classes in the application, or export TypeScript source in a workspace';

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

/** A built `@acme/unit`: declarations only, and a tokens manifest. */
function unit(folder: string, contractVersion = 'v1'): Record<string, string> {
  const descriptor = 'v1|named|pkg/@acme/unit/dist/index.d.ts|User|';
  return {
    [`${folder}/package.json`]: JSON.stringify({
      name: '@acme/unit', version: '1.0.0', type: 'module', types: './dist/index.d.ts',
      neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    }),
    [`${folder}/dist/index.d.ts`]: `import type { InterfaceToken } from '@djodjonx/neosyringe';
export interface User { id: string }
export declare const UserToken: InterfaceToken<User>;
export declare const infraPartial: { injections: never[] };
`,
    [`${folder}/dist/tokens-manifest.json`]: JSON.stringify({
      schemaVersion: 1,
      packageName: '@acme/unit',
      contractVersion,
      tokens: [{
        exportPath: 'dist/index.d.ts',
        exportName: 'UserToken',
        runtimeKey: `User_${HashUtils.hashDescriptor(descriptor)}`,
        descriptor,
        typeExport: { exportPath: 'dist/index.d.ts', exportName: 'User' },
      }],
    }),
  };
}

/** A second copy with another contract. It names no version: TypeScript would answer one file for two copies of one version. */
function secondCopy(folder: string): Record<string, string> {
  return {
    ...unit(folder, 'v2'),
    [`${folder}/package.json`]: JSON.stringify({ name: '@acme/unit', types: './dist/index.d.ts', neosyringe: { tokensManifest: './dist/tokens-manifest.json' } }),
  };
}

/** What the plugin publishes on `app/main.ts`: each message, then its related information. */
function published(main: string, files: Record<string, string> = {}): string[] {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-built-lsp-')));
  scratch.push(root);
  const app = path.join(root, 'app');
  write(root, {
    'app/package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', type: 'module' }),
    'app/main.ts': main,
    ...unit('app/node_modules/@acme/unit'),
    ...files,
  });
  mkdirSync(path.join(root, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(repoRoot, 'packages/neosyringe'), path.join(root, 'node_modules/@djodjonx/neosyringe'), 'junction');
  const file = path.join(app, 'main.ts').replace(/\\/g, '/');
  const program = ts.createProgram([file], {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    types: [],
  });
  const proxy = init({ typescript: ts }).create({
    languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
    project: { getCurrentDirectory: () => app, projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
  } as never);
  const text = (item: ts.Diagnostic | ts.DiagnosticRelatedInformation): string =>
    typeof item.messageText === 'string' ? item.messageText : item.messageText.messageText;
  return proxy.getSemanticDiagnostics(file).flatMap((item) => [text(item), ...(item.relatedInformation ?? []).map(text)]);
}

describe('the editor on a built package', { timeout: TIMEOUT }, () => {
  it('A1 editor', () => {
    const messages = published(`import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { infraPartial } from '@acme/unit';
export const container = defineBuilderConfig({ extends: [infraPartial] });
`);
    expect(messages).toContainEqual(expect.stringContaining(BUILT));
  });

  it('A3 editor', () => {
    const messages = published(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { UserToken, type User } from '@acme/unit';
interface Account { id: string }
export const container = defineBuilderConfig({ injections: [
  { token: UserToken, useValue: { id: 'u' } },
  { token: useInterface<Account>(), useExisting: UserToken },
] });
export const read: User[] = [container.resolve(UserToken), container.resolve(useInterface<User>())];
`);
    expect(messages).toEqual([]);
  });

  it('A5 editor', () => {
    const linked = published(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { User } from '../unit/dist/index';
export const container = defineBuilderConfig({ injections: [{ token: useInterface<User>(), useValue: { id: 'u' } }] });
`, unit('unit'));
    expect(linked).toContainEqual(expect.stringContaining('NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link'));
    expect(linked).toContainEqual(expect.stringMatching(/^Fix: Install the package from its archive.*"preserveSymlinks": true/));

    const twice = published(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { User } from '@acme/unit';
import type { User as Other } from './node_modules/other/node_modules/@acme/unit/dist/index';
export const first = defineBuilderConfig({ injections: [{ token: useInterface<User>(), useValue: { id: 'u' } }] });
export const second = defineBuilderConfig({ injections: [{ token: useInterface<Other>(), useValue: { id: 'u' } }] });
`, secondCopy('app/node_modules/other/node_modules/@acme/unit'));
    expect(twice).toContainEqual(expect.stringContaining('NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version'));
    expect(twice).toContainEqual(expect.stringMatching(/^Fix: Keep one installed version of the package/));
  });
});
