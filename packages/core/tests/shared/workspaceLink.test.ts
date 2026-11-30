import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { NeoTokenError } from '../../src/analyzer/errors/NeoTokenError';
import { HashUtils } from '../../src/analyzer/shared/HashUtils';
import { TokenResolverService } from '../../src/analyzer/shared/TokenResolverService';
import { TSContext } from '../../src/TSContext';
import { createFastProgram, warmLibCache } from '../fastProgram';

/**
 * Topic 08, `workspace-consumer`: a package linked into node_modules (`workspace:*`) is read by TypeScript at its real
 * path, outside node_modules, so a host that follows the link reads the producer as local source and its published
 * token key is silently replaced by a local one. A producer read that way is refused with its own boundary reason.
 */

const DESCRIPTOR = 'v1|named|pkg/@acme/unit/dist/user.d.ts|User|';
const USER_DTS = 'export interface User { id: string }\n';
const scratch: string[] = [];
let runtimeKey = '';

function keep(dir: string): string {
  scratch.push(dir);
  return dir;
}

function manifestText(): string {
  return JSON.stringify({
    schemaVersion: 1,
    packageName: '@acme/unit',
    contractVersion: 'tokens-v1',
    tokens: [{
      exportPath: 'dist/token.d.ts',
      exportName: 'UserToken',
      runtimeKey,
      descriptor: DESCRIPTOR,
      typeExport: { exportPath: 'dist/user.d.ts', exportName: 'User' },
    }],
  });
}

/** A workspace: the producer (`packages/unit`), a consumer (`packages/app`) with the producer linked into its node_modules. */
function workspace(producerPackageJson: Record<string, unknown>, nestedEsm = false): { app: string; producer: string } {
  const root = keep(realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-workspace-link-'))));
  const producer = path.join(root, 'packages/unit');
  mkdirSync(path.join(producer, 'dist'), { recursive: true });
  writeFileSync(path.join(producer, 'package.json'), JSON.stringify({ name: '@acme/unit', version: '1.0.0', ...producerPackageJson }));
  writeFileSync(path.join(producer, 'dist/user.d.ts'), USER_DTS);
  if (nestedEsm) {
    // A dual-format producer: the ESM build carries its own marker package.json, with no name and no neosyringe field.
    mkdirSync(path.join(producer, 'dist/esm'), { recursive: true });
    writeFileSync(path.join(producer, 'dist/esm/package.json'), JSON.stringify({ type: 'module' }));
    writeFileSync(path.join(producer, 'dist/esm/user.d.ts'), USER_DTS);
  }
  writeFileSync(path.join(producer, 'dist/tokens-manifest.json'), manifestText());
  const app = path.join(root, 'packages/app');
  mkdirSync(path.join(app, 'node_modules/@acme'), { recursive: true });
  writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: '@acme/app', version: '1.0.0' }));
  symlinkSync(producer, path.join(app, 'node_modules/@acme/unit'), 'junction');
  return { app, producer };
}

const PRODUCER = { neosyringe: { tokensManifest: './dist/tokens-manifest.json' } };

/** The error the resolver raises for the type of `probe` in a consumer file that imports `User` from the linked package. */
function typeId(app: string, options: ts.CompilerOptions, from = '@acme/unit/dist/user'): string | NeoTokenError {
  const file = path.join(app, 'consumer.ts').replace(/\\/g, '/');
  const text = `import type { User } from '${from}';\nexport const probe: User = null!;\n`;
  const compiler: ts.CompilerOptions = {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    ...options,
  };
  const host = ts.createCompilerHost(compiler);
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, onError, create) => (
    fileName === file ? ts.createSourceFile(fileName, text, languageVersion, true) : original(fileName, languageVersion, onError, create)
  );
  const program = createFastProgram([file], compiler, host);
  const source = program.getSourceFile(file);
  const checker = program.getTypeChecker();
  let found: ts.Type | undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'probe' && node.type) {
      found = checker.getTypeFromTypeNode(node.type);
    }
    ts.forEachChild(node, visit);
  };
  if (source) visit(source);
  if (!found) throw new Error('missing type probe');
  try {
    return TSContext.runWithProjectRoot(app, () => new TokenResolverService(checker).getTypeId(found as ts.Type));
  } catch (error) {
    if (error instanceof NeoTokenError) return error;
    throw error;
  }
}

describe('workspace link', () => {
  beforeAll(() => {
    warmLibCache();
    runtimeKey = `User_${HashUtils.hashDescriptor(DESCRIPTOR)}`;
  });

  afterEach(() => {
    TSContext.reset();
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('T10-W1 a producer read as source gives NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link naming the package', () => {
    const { app } = workspace(PRODUCER);
    const result = typeId(app, {});
    expect(result).toBeInstanceOf(NeoTokenError);
    const error = result as NeoTokenError;
    expect(error.code).toBe('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
    expect(error.message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link @acme/unit');
    expect(error.message).toContain('preserveSymlinks');
  });

  it('T10-W2 the same producer read through node_modules keeps the manifest key', () => {
    const { app } = workspace(PRODUCER);
    expect(typeId(app, { preserveSymlinks: true })).toBe(runtimeKey);
  });

  it('T10-W3 a linked package that publishes no manifest stays local source, with no diagnostic', () => {
    const { app } = workspace({});
    const result = typeId(app, {});
    expect(result).not.toBeInstanceOf(NeoTokenError);
    expect(result).toMatch(/^User_[0-9a-f]{8}$/);
  });

  it('T10-W4 a declaration file of the project itself is not a workspace link', () => {
    const { producer } = workspace(PRODUCER);
    // the producer analysing its own declarations: the package.json that owns the file is the project's own
    const result = typeId(producer, {}, './dist/user');
    expect(result).not.toBeInstanceOf(NeoTokenError);
    expect(result).toMatch(/^User_[0-9a-f]{8}$/);
  });

  it('T10-W5 a producer whose declarations sit under a nested dist/esm/package.json is still refused as workspace-link', () => {
    const { app } = workspace(PRODUCER, true);
    const result = typeId(app, {}, '@acme/unit/dist/esm/user');
    expect(result).toBeInstanceOf(NeoTokenError);
    expect((result as NeoTokenError).message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link @acme/unit');
  });

  it('T10-W8 the producer read by a relative import has no link: the remedy names the archive install, not only the link fix', () => {
    const { app } = workspace(PRODUCER);
    const result = typeId(app, {}, '../unit/dist/user');
    expect(result).toBeInstanceOf(NeoTokenError);
    const message = (result as NeoTokenError).message;
    expect(message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link @acme/unit');
    expect(message).toContain('relative import');
    expect(message).toContain('install it from its archive');
    expect(message).not.toContain('a package linked with workspace:*');
  });
});
