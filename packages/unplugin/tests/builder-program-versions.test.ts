import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import neoSyringeTransformer from '../src/transformer';

// The route ts-patch and the Nest CLI take: an incremental compiler host, the transformed program, then a builder
// program that reads the buildinfo of the previous build. A builder refuses a source file that has no `version`.

const here = path.dirname(fileURLToPath(import.meta.url));
const syringeTypes = path.resolve(here, '../../neosyringe/dist/index.d.mts');

const SERVICES = `export class Dep { id = 1 }
export class Service { constructor() {} }
`;
const SERVICES_WITH_DEP = `export class Dep { id = 1 }
export class Service { constructor(readonly dep: Dep) {} }
`;
const CONTAINER = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Dep, Service } from './services';
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Dep }, { token: Service }] });
`;
const CONTAINER_WITH_EXTRA = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Dep, Service } from './services';
class ExtraToken { extra = 'extra' }
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Dep }, { token: Service }, { token: ExtraToken }] });
`;
const NO_CONTAINER = `export const answer: number = 42;
`;

/** TypeScript hands out file names with `/` on every platform, so every name the test compares or keys on does the same. */
const slashes = (name: string): string => name.replace(/\\/g, '/');

interface Built {
  failure: string | undefined;
  /** Hash a version must equal: the one of the host, which is the one TypeScript uses. */
  hash: (text: string) => string;
  /** File the builder wrote, buildinfo excluded: what a build emitted. */
  written: string[];
  /** Text of the program the builder holds, by file name. */
  texts: Map<string, string>;
  /** `version` of the source file the builder holds, by file name. */
  versions: Map<string, string | undefined>;
}

describe('transformed program given to a builder program', () => {
  const dirs: string[] = [];
  const previousCwd = process.cwd();

  afterEach(() => {
    process.chdir(previousCwd);
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A tmp project: outDir and buildinfo inside it, cwd set to it (the transformer reads process.cwd()). */
  function project(files: Record<string, string>): { dir: string; options: ts.CompilerOptions } {
    // `native` expands the 8.3 short names of a Windows temp folder (RUNNER~1) into the name TypeScript will see.
    const dir = slashes(realpathSync.native(mkdtempSync(path.join(tmpdir(), 'builder-versions-'))));
    dirs.push(dir);
    mkdirSync(`${dir}/info`);
    for (const [name, text] of Object.entries(files)) writeFileSync(`${dir}/${name}`, text);
    process.chdir(dir);
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noLib: true,
      types: [],
      skipLibCheck: true,
      baseUrl: dir,
      paths: { '@djodjonx/neosyringe': [syringeTypes] },
      outDir: `${dir}/out`,
      incremental: true,
      tsBuildInfoFile: `${dir}/info/tsconfig.tsbuildinfo`,
    };
    return { dir, options };
  }

  /** One build in a new host, a new program and a new builder, fully emitted (the buildinfo is written at the end). */
  function build(dir: string, options: ts.CompilerOptions, names: readonly string[]): Built {
    const host = ts.createIncrementalCompilerHost(options);
    const hash = (text: string): string => {
      if (host.createHash === undefined) throw new Error('the incremental host has no createHash');
      return host.createHash(text);
    };
    const program = ts.createProgram(names.map((name) => `${dir}/${name}`), options, host);
    const result = neoSyringeTransformer(program, host, {}, { ts });
    const written: string[] = [];
    const texts = new Map<string, string>();
    const versions = new Map<string, string | undefined>();
    let failure: string | undefined;
    try {
      const builder = ts.createEmitAndSemanticDiagnosticsBuilderProgram(result, host, ts.readBuilderProgram(options, host));
      for (const sourceFile of builder.getSourceFiles()) {
        if (sourceFile.isDeclarationFile) continue;
        texts.set(slashes(sourceFile.fileName), sourceFile.text);
        versions.set(slashes(sourceFile.fileName), (sourceFile as ts.SourceFile & { version?: string }).version);
      }
      builder.emit(undefined, (fileName, text, writeByteOrderMark) => {
        if (slashes(fileName) !== options.tsBuildInfoFile) written.push(slashes(fileName));
        host.writeFile(fileName, text, writeByteOrderMark);
      });
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
    }
    return { failure, hash, written, texts, versions };
  }

  const at = (dir: string, name: string): string => `${dir}/${name}`;
  const emitted = (dir: string, name: string): string => readFileSync(path.join(dir, 'out', name), 'utf8');

  it('builder program emits the generated container with versions of the transformed text', () => {
    const { dir, options } = project({ 'services.ts': SERVICES, 'container.ts': CONTAINER });
    const first = build(dir, options, ['container.ts']);
    expect(first.failure).toBeUndefined();
    const text = first.texts.get(at(dir, 'container.ts'));
    expect(text).toContain('class NeoContainer');
    expect(text).not.toBe(CONTAINER);
    expect(first.versions.get(at(dir, 'container.ts'))).toBe(first.hash(text ?? ''));
    expect(emitted(dir, 'container.js')).toContain('class NeoContainer');
  });

  it('second build without change keeps versions and emits nothing', () => {
    const { dir, options } = project({ 'services.ts': SERVICES, 'container.ts': CONTAINER });
    const first = build(dir, options, ['container.ts']);
    expect(first.failure).toBeUndefined();
    expect(first.written.length).toBeGreaterThan(0);
    const second = build(dir, options, ['container.ts']);
    expect(second.failure).toBeUndefined();
    expect(second.versions.get(at(dir, 'container.ts'))).toBe(first.versions.get(at(dir, 'container.ts')));
    expect(second.versions.get(at(dir, 'services.ts'))).toBe(first.versions.get(at(dir, 'services.ts')));
    expect(second.written).toEqual([]);
  });

  it('second build after an edit of the container changes the version and emits the new container', () => {
    const { dir, options } = project({ 'services.ts': SERVICES, 'container.ts': CONTAINER });
    const first = build(dir, options, ['container.ts']);
    expect(first.failure).toBeUndefined();
    expect(emitted(dir, 'container.js')).not.toContain('ExtraToken');
    writeFileSync(at(dir, 'container.ts'), CONTAINER_WITH_EXTRA);
    const second = build(dir, options, ['container.ts']);
    expect(second.failure).toBeUndefined();
    const text = second.texts.get(at(dir, 'container.ts'));
    expect(second.versions.get(at(dir, 'container.ts'))).toBe(second.hash(text ?? ''));
    expect(second.versions.get(at(dir, 'container.ts'))).not.toBe(first.versions.get(at(dir, 'container.ts')));
    expect(second.written).toContain(`${dir}/out/container.js`);
    expect(emitted(dir, 'container.js')).toContain('ExtraToken');
  });

  it('edit of an imported service changes the container version and emits the new container', () => {
    const { dir, options } = project({ 'services.ts': SERVICES, 'container.ts': CONTAINER });
    const first = build(dir, options, ['container.ts']);
    expect(first.failure).toBeUndefined();
    const before = emitted(dir, 'container.js');
    writeFileSync(at(dir, 'services.ts'), SERVICES_WITH_DEP);
    expect(readFileSync(at(dir, 'container.ts'), 'utf8')).toBe(CONTAINER);
    const second = build(dir, options, ['container.ts']);
    expect(second.failure).toBeUndefined();
    const text = second.texts.get(at(dir, 'container.ts'));
    expect(second.versions.get(at(dir, 'container.ts'))).toBe(second.hash(text ?? ''));
    expect(second.versions.get(at(dir, 'container.ts'))).not.toBe(first.versions.get(at(dir, 'container.ts')));
    expect(second.written).toContain(`${dir}/out/container.js`);
    expect(emitted(dir, 'container.js')).not.toBe(before);
  });

  it('two programs in one process on one path keep the versions of their own text', () => {
    const { dir, options } = project({ 'app.ts': CONTAINER, 'services.ts': SERVICES });
    const withContainer = build(dir, options, ['app.ts']);
    writeFileSync(at(dir, 'app.ts'), NO_CONTAINER);
    const withoutContainer = build(dir, options, ['app.ts']);
    expect(withContainer.failure).toBeUndefined();
    const containerText = withContainer.texts.get(at(dir, 'app.ts'));
    const plainText = withoutContainer.texts.get(at(dir, 'app.ts'));
    expect(containerText).toContain('class NeoContainer');
    expect(plainText).toBe(NO_CONTAINER);
    const containerVersion = withContainer.versions.get(at(dir, 'app.ts'));
    const plainVersion = withoutContainer.versions.get(at(dir, 'app.ts'));
    expect(containerVersion).toBe(withContainer.hash(containerText ?? ''));
    expect(plainVersion).toBe(withoutContainer.hash(plainText ?? ''));
    expect(plainVersion).not.toBe(containerVersion);
    // A program with no container is built on its own.
    expect(withoutContainer.failure).toBeUndefined();
  });
});

describe('the transformer on a compiler with no sys', () => {
  // The `typescript` package of 7.1 exports a version and no `sys`: nothing may read it before the version is refused.
  it('refuses 7.1.2 by name', () => {
    const extras = { ts: { version: '7.1.2' } } as unknown as Parameters<typeof neoSyringeTransformer>[3];
    expect(() => neoSyringeTransformer({} as ts.Program, undefined, {}, extras)).toThrow(
      'NEO_TYPESCRIPT_UNSUPPORTED: typescript 7.1.2 runs through the NeoSyringe bundler plugin or `neosyringe-check build` only',
    );
  });
});
