import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { NeoTokenError } from '../../src/analyzer/errors/NeoTokenError';
import { HashUtils } from '../../src/analyzer/shared/HashUtils';
import { TokenResolverService } from '../../src/analyzer/index';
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

/** True where one folder answers to two spellings of its name: the default of Windows and of macOS. */
const IGNORES_CASE = existsSync(tmpdir().toUpperCase()) && existsSync(tmpdir().toLowerCase());

/**
 * The folder under another spelling than the disk's, as `RUNNER~1` is one of `runneradmin` on a Windows runner: the link and the
 * consumer are written with it, and the compiler answers the followed file with the spelling of the disk.
 */
function respelled(folder: string): string {
  return path.join(path.dirname(folder), path.basename(folder).toUpperCase());
}

/** A workspace: the producer (`packages/unit`), a consumer (`packages/app`) with the producer linked into its node_modules. */
function workspace(producerPackageJson: Record<string, unknown>, nestedEsm = false, spell = (folder: string) => folder): { app: string; producer: string } {
  const made = keep(realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-workspace-link-'))));
  const root = spell(made);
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
    return new TokenResolverService(checker, app).getTypeId(found as ts.Type);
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

  it('T10-W9 a linked producer that publishes no manifest is refused as manifest-absent, as it is through node_modules', () => {
    const { app } = workspace({ dependencies: { '@djodjonx/neosyringe': '*' } });
    const linked = typeId(app, {});
    expect(linked).toBeInstanceOf(NeoTokenError);
    expect((linked as NeoTokenError).message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: manifest-absent @acme/unit User');
    expect((typeId(app, { preserveSymlinks: true }) as NeoTokenError).message).toBe((linked as NeoTokenError).message);
  });

  it('T10-W10 the declarations of a producer no node_modules links are local source', () => {
    const { app } = workspace({ dependencies: { '@djodjonx/neosyringe': '*' } });
    rmSync(path.join(app, 'node_modules'), { recursive: true });
    expect(typeId(app, {}, '../unit/dist/user')).toMatch(/^User_[0-9a-f]{8}$/);
  });

  it('T10-W11 a class the manifest does not list is not sent back to the manifest, which lists no class', () => {
    const { app, producer } = workspace(PRODUCER);
    writeFileSync(path.join(producer, 'dist/service.d.ts'), 'export declare class User { id: string }\n');
    const { message } = typeId(app, { preserveSymlinks: true }, '@acme/unit/dist/service') as NeoTokenError;
    expect(message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: token-not-listed @acme/unit User. a tokens manifest lists no class');
    expect(message).not.toContain('--tokens-manifest');
  });

  it('T10-W12 the TypeScript source of a linked package has one id, whether the compiler keeps the link or follows it', () => {
    const { app, producer } = workspace({ dependencies: { '@djodjonx/neosyringe': '*' } });
    mkdirSync(path.join(producer, 'src'));
    writeFileSync(path.join(producer, 'src/user.ts'), USER_DTS);
    const followed = typeId(app, {}, '@acme/unit/src/user');
    expect(followed).toMatch(/^User_[0-9a-f]{8}$/);
    expect(typeId(app, { preserveSymlinks: true }, '@acme/unit/src/user')).toBe(followed);
  });

  it.runIf(IGNORES_CASE)('T10-W13 a root and a link spelled unlike the disk still refuse a linked producer with no manifest', () => {
    const { app } = workspace({ dependencies: { '@djodjonx/neosyringe': '*' } }, false, respelled);
    const linked = typeId(app, {});
    expect(linked).toBeInstanceOf(NeoTokenError);
    expect((linked as NeoTokenError).message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: manifest-absent @acme/unit User');
  });

  it.runIf(IGNORES_CASE)('T10-W14 a root and a link spelled unlike the disk give linked source the one id', () => {
    const { app, producer } = workspace({ dependencies: { '@djodjonx/neosyringe': '*' } }, false, respelled);
    mkdirSync(path.join(producer, 'src'));
    writeFileSync(path.join(producer, 'src/user.ts'), USER_DTS);
    const followed = typeId(app, {}, '@acme/unit/src/user');
    expect(followed).toMatch(/^User_[0-9a-f]{8}$/);
    expect(typeId(app, { preserveSymlinks: true }, '@acme/unit/src/user')).toBe(followed);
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

/**
 * Topic 86: one type name at the same path in two installed copies of a package.
 * Two versions are refused. Two copies of one version share one id. The descriptor text stays.
 */
describe('T86 package version', () => {
  const scratch: string[] = [];
  const CLIENT_ID = 'Client_3ff4cb3f';
  const V1_DTS = 'export interface Client { query(sql: string): number }\nexport declare class Pool implements Client { constructor(); query(sql: string): number }\n';
  const V2_DTS = 'export interface Client { queryV2(sql: string, params: unknown[]): Promise<number> }\n';
  const TWO = [
    "import type { Client } from 'fakelib';",
    "import type { NestedClient } from '@scope/otherlib';",
    'export const top: Client = null!;',
    'export const nested: NestedClient = null!;',
    '',
  ].join('\n');

  beforeAll(() => {
    warmLibCache();
  });

  afterEach(() => {
    TSContext.reset();
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function write(file: string, text: string): void {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }

  function installFakelib(dir: string, version: string, peers: boolean, dts: string): void {
    const pkg: Record<string, unknown> = { name: 'fakelib', version, main: 'index.js', types: 'index.d.ts' };
    if (peers) pkg.peerDependencies = { peerlib: '*' };
    write(path.join(dir, 'package.json'), JSON.stringify(pkg));
    write(path.join(dir, 'index.d.ts'), dts);
    write(path.join(dir, 'index.js'), version === '1.0.0' ? 'export class Pool { query() { return 1; } }\n' : 'export {};\n');
  }

  /** Spec tree under realpath(mkdtemp). `nestedVersion` absent: the top copy only. */
  function tree(probe: string, nestedVersion?: string, peers = false): string {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t86-')));
    scratch.push(root);
    installFakelib(path.join(root, 'node_modules/fakelib'), '1.0.0', peers, V1_DTS);
    if (peers) {
      write(path.join(root, 'node_modules/peerlib/package.json'), JSON.stringify({ name: 'peerlib', version: '1.0.0' }));
    }
    if (nestedVersion !== undefined) {
      const other = path.join(root, 'node_modules/@scope/otherlib');
      write(path.join(other, 'package.json'), JSON.stringify({
        name: '@scope/otherlib', version: '1.0.0', main: 'index.js', types: 'index.d.ts',
      }));
      write(path.join(other, 'index.d.ts'), "export type { Client as NestedClient } from 'fakelib';\n");
      write(path.join(other, 'index.js'), 'export {};\n');
      installFakelib(
        path.join(other, 'node_modules/fakelib'),
        nestedVersion,
        peers,
        nestedVersion === '1.0.0' ? V1_DTS : V2_DTS,
      );
      if (peers) {
        write(path.join(other, 'node_modules/peerlib/package.json'), JSON.stringify({ name: 'peerlib', version: '2.0.0' }));
      }
    }
    write(path.join(root, 'probe.ts'), probe);
    return root;
  }

  function open(root: string): { checker: ts.TypeChecker; typeOf: (name: string) => ts.Type } {
    const file = path.join(root, 'probe.ts').replace(/\\/g, '/');
    const built = createFastProgram([file], {
      strict: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    });
    const source = built.getSourceFile(file);
    if (!source) throw new Error('missing probe');
    const checker = built.getTypeChecker();
    const types = new Map<string, ts.Type>();
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.type) {
        types.set(node.name.text, checker.getTypeFromTypeNode(node.type));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return {
      checker,
      typeOf(name: string): ts.Type {
        const found = types.get(name);
        if (!found) throw new Error(`missing type ${name}`);
        return found;
      },
    };
  }

  function declarationFile(checker: ts.TypeChecker, type: ts.Type): string {
    const symbol = type.getSymbol() ?? type.aliasSymbol;
    if (!symbol) return '';
    const resolved = (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
    return (resolved.declarations?.[0]?.getSourceFile().fileName ?? '').replace(/\\/g, '/');
  }

  it('T86-P1 the same type from two versions gives NEO_TOKEN_BOUNDARY_UNSUPPORTED: package-version naming the package and both versions', () => {
    const root = tree(TWO, '2.0.0');
    const { checker, typeOf } = open(root);
    let caught: unknown;
    const service = new TokenResolverService(checker, root);
    service.getTypeId(typeOf('top'));
    try {
      service.getTypeId(typeOf('nested'));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(NeoTokenError);
    const error = caught as NeoTokenError;
    expect(error.code).toBe('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
    expect(error.message).toContain('package-version fakelib Client 1.0.0 <> 2.0.0');
  });

  it('T86-P2 a nested copy as a type argument is refused and names the type', () => {
    const probe = [
      "import type { Client } from 'fakelib';",
      "import type { NestedClient } from '@scope/otherlib';",
      'export interface Repo<T> { value: T }',
      'export const top: Client = null!;',
      'export const boxed: Repo<NestedClient> = null!;',
      '',
    ].join('\n');
    const root = tree(probe, '2.0.0');
    const { checker, typeOf } = open(root);
    let caught: unknown;
    const service = new TokenResolverService(checker, root);
    service.getTypeId(typeOf('top'));
    try {
      service.getTypeId(typeOf('boxed'));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(NeoTokenError);
    const error = caught as NeoTokenError;
    expect(error.message).toContain('package-version fakelib Client 1.0.0 <> 2.0.0');
  });

  it('T86-P3 two copies of one version share one id', () => {
    const root = tree(TWO, '1.0.0', true);
    const { checker, typeOf } = open(root);
    const top = typeOf('top');
    const nested = typeOf('nested');
    expect(declarationFile(checker, top)).not.toBe(declarationFile(checker, nested));
    const service = new TokenResolverService(checker, root);
    const ids = [service.getTypeId(top), service.getTypeId(nested)];
    expect(ids[0]).toBe(CLIENT_ID);
    expect(ids[1]).toBe(CLIENT_ID);
  });

  it('T86-P3c a copy with no version next to 1.0.0 keeps one id', () => {
    const root = tree(TWO, '1.0.0', true);
    const nestedPkg = path.join(root, 'node_modules/@scope/otherlib/node_modules/fakelib/package.json');
    const parsed = JSON.parse(readFileSync(nestedPkg, 'utf8')) as { version?: string };
    delete parsed.version;
    write(nestedPkg, JSON.stringify(parsed));
    const { checker, typeOf } = open(root);
    const top = typeOf('top');
    const nested = typeOf('nested');
    expect(declarationFile(checker, top)).not.toBe(declarationFile(checker, nested));
    const service = new TokenResolverService(checker, root);
    const ids = [service.getTypeId(top), service.getTypeId(nested)];
    expect(ids[0]).toBe(CLIENT_ID);
    expect(ids[1]).toBe(CLIENT_ID);
  });

  it('T86-P3b two resolver instances keep separate registries', () => {
    const root = tree(TWO, '2.0.0');
    const { checker, typeOf } = open(root);
    new TokenResolverService(checker, root).getTypeId(typeOf('top'));
    const id = new TokenResolverService(checker, root).getTypeId(typeOf('nested'));
    expect(id).toBe(CLIENT_ID);
  });

  it('T86-P4 one copy keeps its id', () => {
    const probe = [
      "import type { Client } from 'fakelib';",
      'export interface Local {}',
      'export const top: Client = null!;',
      'export const local: Local = null!;',
      '',
    ].join('\n');
    const root = tree(probe);
    const { checker, typeOf } = open(root);
    const service = new TokenResolverService(checker, root);
    const ids = [service.getTypeId(typeOf('top')), service.getTypeId(typeOf('local'))];
    expect(ids[0]).toBe(CLIENT_ID);
    expect(ids[1]).toMatch(/^Local_[0-9a-f]{8}$/);
  });
});
