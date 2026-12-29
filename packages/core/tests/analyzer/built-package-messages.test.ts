import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { Analyzer, type AnalysisError } from '../../src/analyzer/index';
import { HashUtils } from '../../src/analyzer/shared/HashUtils';
import { TSContext } from '../../src/TSContext';

/** A token constant of a built package (a `.d.ts` and a tokens manifest) registered in an application. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const scratch: string[] = [];
const TIMEOUT = 60_000;

afterEach(() => {
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function keyOf(name: string): string {
  return `${name}_${HashUtils.hashDescriptor(`v1|named|pkg/@acme/unit/dist/index.d.ts|${name}|`)}`;
}

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

const DECLARATIONS = `import type { InterfaceToken } from '@djodjonx/neosyringe';
export interface User { id: string }
export interface Admin { level: number }
export declare const UserToken: InterfaceToken<User>;
export declare const AdminToken: InterfaceToken<Admin>;
export declare const UnlistedToken: InterfaceToken<User>;
`;

function manifest(): string {
  const entry = (type: string) => ({
    exportPath: 'dist/index.d.ts',
    exportName: `${type}Token`,
    runtimeKey: keyOf(type),
    descriptor: `v1|named|pkg/@acme/unit/dist/index.d.ts|${type}|`,
    typeExport: { exportPath: 'dist/index.d.ts', exportName: type },
  });
  return JSON.stringify({ schemaVersion: 1, packageName: '@acme/unit', contractVersion: 'v1', tokens: [entry('User'), entry('Admin')] });
}

/** The errors and the registered ids of `main.ts`, in an application that installed `@acme/unit` and `@acme/bare`. */
function analyze(source: string): { errors: AnalysisError[]; built: AnalysisError[]; ids: string[] } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-built-token-')));
  scratch.push(root);
  write(root, {
    'package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', type: 'module' }),
    'main.ts': source,
    'node_modules/@acme/unit/package.json': JSON.stringify({
      name: '@acme/unit', version: '1.0.0', type: 'module', types: './dist/index.d.ts',
      neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    }),
    'node_modules/@acme/unit/dist/index.d.ts': DECLARATIONS,
    'node_modules/@acme/unit/dist/tokens-manifest.json': manifest(),
    'node_modules/@acme/bare/package.json': JSON.stringify({ name: '@acme/bare', version: '1.0.0', type: 'module', types: './index.d.ts' }),
    'node_modules/@acme/bare/index.d.ts': `import type { InterfaceToken } from '@djodjonx/neosyringe';
export interface Port { n: number }
export declare const PortToken: InterfaceToken<Port>;
`,
  });
  mkdirSync(path.join(root, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(repoRoot, 'packages/neosyringe'), path.join(root, 'node_modules/@djodjonx/neosyringe'), 'junction');
  const program = ts.createProgram([path.join(root, 'main.ts')], {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    types: [],
  });
  const analyzer = new Analyzer(program, { root, validation: 'strict' });
  const errors = analyzer.extractAllErrors();
  const graph = analyzer.extract();
  const ids = errors.length === 0 ? [...graph.nodes.keys()].sort() : [];
  return { errors, built: graph.errors ?? [], ids };
}

const HEAD = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { AdminToken, UnlistedToken, UserToken, type Admin, type User } from '@acme/unit';
import { PortToken } from '@acme/bare';
`;

function said(errors: AnalysisError[]): string[] {
  return errors.map((error) => `${error.code ?? error.type}: ${error.message}`).sort();
}

describe('a token constant of a built package', { timeout: TIMEOUT }, () => {
  it('A3 same key', () => {
    const { errors, ids } = analyze(`${HEAD}
interface Account { id: string }
class Impl implements User { id = 'u'; }
export const container = defineBuilderConfig({ injections: [
  { token: UserToken, provider: Impl },
  { token: AdminToken, useValue: { level: 1 } },
  { token: useInterface<Account>(), useExisting: UserToken },
] });
export const read = [container.resolve(UserToken), container.resolve(useInterface<User>())];
`);
    expect(said(errors)).toEqual([]);
    expect(ids).toEqual(expect.arrayContaining([keyOf('User'), keyOf('Admin')]));
    expect(ids).toHaveLength(3);
  });

  it('A3 misfit', () => {
    const source = (user: string, admin: string) => `${HEAD}
class Wrong { other = 1; }
class Right implements Admin { level = 1; }
export const provided = defineBuilderConfig({ injections: [{ token: ${user}, provider: Wrong }] });
export const factory = defineBuilderConfig({ injections: [{ token: ${user}, useFactory: true, dependencies: [], provider: () => new Wrong() }] });
export const aliased = defineBuilderConfig({ injections: [{ token: ${admin}, provider: Right }, { token: ${user}, useExisting: ${admin} }] });
`;
    const written = analyze(source('useInterface<User>()', 'useInterface<Admin>()'));
    const constant = analyze(source('UserToken', 'AdminToken'));
    expect(said(written.errors)).toHaveLength(3);
    expect(said(constant.errors)).toEqual(said(written.errors));
    // The graph the build generates from. Its duplicate messages quote the token as written, so only the refusals are compared.
    const refusals = (errors: AnalysisError[]) => said(errors).filter((line) => line.startsWith('type-mismatch'));
    expect(refusals(written.built)).toHaveLength(1);
    expect(refusals(constant.built)).toEqual(refusals(written.built));
  });

  it('A4 unlisted', () => {
    const { errors } = analyze(`${HEAD}
export const unlisted = defineBuilderConfig({ injections: [{ token: UnlistedToken, useValue: { id: 'u' } }] });
export const absent = defineBuilderConfig({ injections: [{ token: PortToken, useValue: { n: 1 } }] });
`);
    const refused = errors.map((error) => `${error.code} ${error.message.split('. ')[0]}`).sort();
    expect(refused).toEqual([
      'NEO_TOKEN_BOUNDARY_UNSUPPORTED NEO_TOKEN_BOUNDARY_UNSUPPORTED: manifest-absent @acme/bare PortToken',
      'NEO_TOKEN_BOUNDARY_UNSUPPORTED NEO_TOKEN_BOUNDARY_UNSUPPORTED: token-not-listed @acme/unit UnlistedToken',
    ]);
  });
});
