import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { TSContext } from '../../src/TSContext';

/**
 * A published token and a local token that share one runtime key are a diagnostic
 * on the injection element. A parse that still throws is rethrown by extract().
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];

const APP = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { User as Foreign } from '@acme/a';
export interface User { id: string }
const local = useInterface<User>();
const foreign = useInterface<Foreign>();
export const c = defineBuilderConfig({ name: 'T07Collision', injections: [
  { token: local, useFactory: true, dependencies: [], provider: () => ({ id: 'a' }) },
  { token: foreign, useFactory: true, dependencies: [], provider: () => ({ id: 'b' }) },
] });
`;

const BARE_INTERFACE = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export class A {}
export const container = defineBuilderConfig({ injections: [{ token: useInterface(), provider: A }] });
`;

afterEach(() => {
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t07-collision-')));
  scratch.push(root);
  write(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      types: [],
      noEmit: true,
      paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
    },
    include: ['app.ts'],
  }));
  for (const [name, text] of Object.entries(files)) write(path.join(root, name), text);
  return root;
}

function programOf(root: string): ts.Program {
  const configPath = path.join(root, 'tsconfig.json');
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  if (read.error) throw new Error('tsconfig unreadable');
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, root);
  return ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
}

function appFile(program: ts.Program): ts.SourceFile {
  const source = program.getSourceFiles().find((file) => file.fileName.endsWith(`${path.sep}app.ts`));
  if (!source) throw new Error('app.ts missing');
  return source;
}

describe('token collision and a stored parse failure', () => {
  it('NEO_TOKEN_COLLISION at the injection element, and extract() does not throw', () => {
    const root = project({
      'app.ts': APP,
      'node_modules/@acme/a/package.json': JSON.stringify({
        name: '@acme/a',
        version: '1.0.0',
        types: 'index.d.ts',
        peerDependencies: { '@djodjonx/neosyringe': '*' },
        neosyringe: { tokensManifest: './tokens-manifest.json' },
      }),
      'node_modules/@acme/a/index.d.ts': 'export interface User { id: string }\n',
      'node_modules/@acme/a/tokens-manifest.json': JSON.stringify({
        schemaVersion: 1,
        packageName: '@acme/a',
        contractVersion: 'tokens-v1',
        tokens: [{
          exportPath: 'index.d.ts',
          exportName: 'User',
          runtimeKey: 'User_4157d09e',
          descriptor: 'v1|named|app.ts|User|',
          typeExport: { exportPath: 'index.d.ts', exportName: 'User' },
        }],
      }),
    });
    const program = programOf(root);
    const source = appFile(program);
    const analyzer = new Analyzer(program);
    const result = TSContext.runWithProjectRoot(root, () => analyzer.extractForFile(source.fileName));
    const collisions = result.errors.filter((error) => error.code === 'NEO_TOKEN_COLLISION');
    expect(collisions).toHaveLength(1);
    const error = collisions[0];
    if (error === undefined) throw new Error('diagnostic missing');
    expect(error.type).toBe('unsupported');
    expect(error.node.getStart()).toBe(source.text.indexOf('{ token: foreign'));
    expect(() => TSContext.runWithProjectRoot(root, () => {
      analyzer.extract();
    })).not.toThrow();
  });

  it('extract() rethrows the stored useInterface error', () => {
    const root = project({ 'app.ts': BARE_INTERFACE });
    const program = programOf(root);
    const analyzer = new Analyzer(program);
    let caught: unknown;
    try {
      TSContext.runWithProjectRoot(root, () => {
        analyzer.extract();
      });
    } catch (error) {
      caught = error;
    }
    const message = caught instanceof Error ? caught.message : String(caught);
    expect(message).toContain('useInterface() must have a type argument');
    expect(message).not.toContain('must be assigned');
  });
});
