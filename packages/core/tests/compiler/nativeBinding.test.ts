import type { ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { unresolvedMarkerText } from '../../src/analyzer/shared/markerProvenance';
import { collectTokenEntries } from '../../src/analyzer/index';
import { declarationEmitPath } from '../../src/analyzer/tokensManifestEntries';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding, type NativeCompiler } from '../../src/bindings/typescript-native';
import { programOf, type CompilerBinding, type NodeRef, type ParsedFile } from '../../src/compiler';
import { aliveNow, exited } from '../compilerSession/open';
import { FIXTURE_ROOT } from './open';
import { observe } from './observe';

// Acceptance line -> test:
// A3 every member answers on native
// A4 both bindings answer alike
// A8 a native view gives the tokens manifest its project options
// A8 a native session lists the token manifest of a package among its dependencies
// A8 a native session view names a marker import that no file resolves
// C4 `ended()` resolves once every closed compiler process has exited (#394)

/** The 7.1 modules come from the `typescript-native` alias: the root `typescript` of this package is 5.9. */
async function nativeCompiler(): Promise<NativeCompiler> {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  return { sync, ast, is, fs };
}

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A directory of files; the key is the relative name, the value the text. */
function project(files: Record<string, string>): string {
  // `.native` expands the 8.3 short names of a Windows runner (`C:\Users\RUNNER~1`): the compiler names files by their long path.
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neo-native-binding-')));
  directories.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir.split(path.sep).join('/');
}

/** The version of the `typescript-native` package as installed: the job of the newest patch installs another one. */
const installedVersion = (): string => (createRequire(import.meta.url)('typescript-native/package.json') as { version: string }).version;

/** The compiler modules with the version of the package they came from. */
async function nativeCompilerAt(version: string): Promise<NativeCompiler> {
  return { ...(await nativeCompiler()), version };
}

async function openNative(): Promise<NativeBinding> {
  return createNativeBinding(await nativeCompilerAt(installedVersion()));
}

/** Kinds of every node of a parsed file, in `forEachChild` order. */
function kindsOf(parsed: ParsedFile): string[] {
  const kinds: string[] = [];
  const visit = (node: NodeRef): void => {
    kinds.push(parsed.syntax.kindOf(node));
    parsed.syntax.forEachChild(node, visit);
  };
  visit(parsed.root);
  return kinds;
}

interface Tree {
  readonly kind: string;
  readonly text: string;
  readonly children: readonly Tree[];
}

/** The nesting of a parsed file, with the kind and the text of each node. */
function treeOf(parsed: ParsedFile): Tree {
  const visit = (node: NodeRef): Tree => {
    const children: Tree[] = [];
    parsed.syntax.forEachChild(node, (child) => {
      children.push(visit(child));
    });
    return { kind: parsed.syntax.kindOf(node), text: parsed.syntax.textOf(node), children };
  };
  return visit(parsed.root);
}

/** The tree of `text` under each script extension, or what a refusal says: the assertion then shows it in its diff. */
function treesOf(binding: Pick<CompilerBinding, 'parseFile'>, text: string): Record<string, Tree | string> {
  return Object.fromEntries(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'].map((extension) => {
    try {
      return [extension, treeOf(binding.parseFile(`box${extension}`, text))];
    } catch (error) {
      return [extension, error instanceof Error ? error.message : String(error)];
    }
  }));
}

/** The ids of the processes started while `body` runs: `readProject` names none. */
function startedBy(body: () => void): number[] {
  // The 7.1 client takes `spawn` from the built-in module at each start: the object `require` gives.
  const childProcess = createRequire(import.meta.url)('node:child_process') as { spawn: typeof spawn };
  const spy = vi.spyOn(childProcess, 'spawn');
  try {
    body();
    return spy.mock.results.flatMap((result) => (result.value as ChildProcess).pid ?? []);
  } finally {
    spy.mockRestore();
  }
}

/** `ended` read as a capability the binding adds, so the test runs on a base that has none. */
interface Ending {
  ended?(): Promise<void>;
}

describe('the native binding', () => {
  it('reads package.json and no source text', async () => {
    const root = project({
      'main.ts': "import { a } from 'pkg';\nexport const b = a;\n",
      'node_modules/pkg/package.json': JSON.stringify({ name: 'pkg', type: 'module', exports: { '.': './index.ts' } }),
      'node_modules/pkg/index.ts': "export * from './more';\n",
      'node_modules/pkg/more.ts': 'export const a = 1;\n',
    });
    const native = await openNative();
    const reads: string[] = [];
    const files = {
      read: (file: string) => {
        reads.push(file);
        return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
      },
      exists: (file: string) => existsSync(file) && statSync(file).isFile(),
    };
    try {
      const resolved = native.resolveProject({ cwd: root, fallback: true });
      const found = native.resolveModule('pkg', `${root}/main.ts`, resolved, files);
      expect({
        found,
        manifest: reads.includes(`${root}/node_modules/pkg/package.json`),
        others: reads.filter((file) => !file.endsWith('/package.json')),
      }).toEqual({
        found: createClassicBinding(ts).resolveModule('pkg', `${root}/main.ts`, { options: createClassicBinding(ts).defaultOptions() }, files),
        manifest: true,
        others: [],
      });
    } finally {
      native.close();
    }
  });

  it('every member answers on native', async () => {
    const compiler = await nativeCompiler();
    const native = await openNative();
    try {
      expect(native.id).toBe('typescript-native');
      expect(native.version).toBe(installedVersion());

      expect(native.findProject(`${FIXTURE_ROOT}/src`)).toBe(`${FIXTURE_ROOT}/tsconfig.json`);
      expect(native.defaultOptions()).toMatchObject({
        module: Reflect.get(Reflect.get(compiler.sync, 'ModuleKind'), 'ESNext') as number,
        moduleResolution: Reflect.get(Reflect.get(compiler.sync, 'ModuleResolutionKind'), 'Bundler') as number,
        target: Reflect.get(Reflect.get(compiler.sync, 'ScriptTarget'), 'ES2020') as number,
      });

      const resolved = native.resolveProject({ cwd: `${FIXTURE_ROOT}/src` });
      expect(resolved.configPath).toBe(`${FIXTURE_ROOT}/tsconfig.json`);
      expect(resolved.root).toBe(FIXTURE_ROOT);
      expect(resolved.fileNames).toContain(`${FIXTURE_ROOT}/src/main.ts`);
      expect(resolved.parseErrors).toEqual([]);
      expect(resolved.references).toEqual([]);

      const parsed = native.parseFile('a.ts', 'export const a = 1;\n');
      expect(parsed.syntax.kindOf(parsed.root)).toBe('SourceFile');

      expect(native.resolveModule('./lib', `${FIXTURE_ROOT}/src/main.ts`, resolved)).toBe(`${FIXTURE_ROOT}/src/lib.ts`);
      expect(native.resolveModule('./nowhere', `${FIXTURE_ROOT}/src/main.ts`, resolved)).toBeUndefined();

      // `configChain` gives platform paths, as the classic binding does (`path.resolve`); `resolveProject` gives `/`.
      expect(native.configChain(resolved.configPath).map((read) => read.file.replaceAll('\\', '/'))).toEqual([resolved.configPath]);

      const view = native.openView(resolved);
      try {
        expect(view.sourceFile(`${FIXTURE_ROOT}/src/main.ts`)?.fileName).toBe(`${FIXTURE_ROOT}/src/main.ts`);
      } finally {
        view.close();
      }

      const session = native.openSession(resolved);
      try {
        expect(session.view().sourceFiles().length).toBeGreaterThan(0);
      } finally {
        session.close();
      }

      const pid = native.pid;
      expect(typeof pid).toBe('number');
      expect(aliveNow(pid as number), 'the process lives while the binding is open').toBe(true);
      native.close();
      expect(await exited(pid as number), 'the process is gone after close()').toBe(true);
      expect(native.pid, 'a closed binding names no process').toBeUndefined();
      native.close();
      // A later read starts a new process.
      expect(native.parseFile('b.ts', 'export const b = 2;\n').syntax.kindOf(native.parseFile('b.ts', '').root)).toBe('SourceFile');
      expect(native.pid).not.toBe(pid);
    } finally {
      native.close();
    }
  });

  it('both bindings answer alike', async () => {
    const classic = createClassicBinding(ts);
    const native = await openNative();
    try {
      for (const member of ['resolveProject', 'parseFile', 'resolveModule', 'openView', 'findProject', 'configChain']) {
        expect(typeof Reflect.get(native, member), `the native binding has ${member}`).toBe('function');
      }
      // resolveProject: the fixture, found from a subdirectory, and the two refusals.
      const summary = (resolved: ReturnType<CompilerBinding['resolveProject']>): unknown => ({
        configPath: resolved.configPath,
        root: resolved.root,
        fileNames: [...resolved.fileNames].sort(),
        parseErrors: resolved.parseErrors,
        references: resolved.references,
      });
      const input = { cwd: `${FIXTURE_ROOT}/src` };
      expect(summary(native.resolveProject(input))).toEqual(summary(classic.resolveProject(input)));

      const bare = project({ 'a.ts': 'export const a = 1;\n' });
      const missing = { cwd: bare, hint: 'Pass project.' };
      expect(() => native.resolveProject(missing)).toThrow(/^\[NeoSyringe\] Could not find tsconfig\.json in .* Pass project\.$/);
      let expected = '';
      try {
        classic.resolveProject(missing);
      } catch (error) {
        expected = error instanceof Error ? error.message : String(error);
      }
      expect(() => native.resolveProject(missing)).toThrow(expected);
      expect(summary(native.resolveProject({ cwd: bare, fallback: true }))).toEqual(summary(classic.resolveProject({ cwd: bare, fallback: true })));

      // references: absolute paths of the referenced tsconfig.
      const referencing = project({
        'tsconfig.json': JSON.stringify({ files: [], references: [{ path: './sub' }, { path: './other/tsconfig.app.json' }] }),
        'sub/tsconfig.json': '{}',
        'other/tsconfig.app.json': '{}',
      });
      expect(summary(native.resolveProject({ cwd: referencing }))).toEqual(summary(classic.resolveProject({ cwd: referencing })));

      // findProject, configChain.
      expect(native.findProject(`${FIXTURE_ROOT}/src`)).toBe(classic.findProject(`${FIXTURE_ROOT}/src`));
      expect(native.findProject(bare)).toBe(classic.findProject(bare));
      const chained = project({
        'base.json': JSON.stringify({ compilerOptions: { strict: true } }),
        'tsconfig.json': JSON.stringify({ extends: './base.json', compilerOptions: { target: 'es2022' } }),
        'src/a.ts': 'export const a = 1;\n',
      });
      expect(native.configChain(`${chained}/tsconfig.json`)).toEqual(classic.configChain(`${chained}/tsconfig.json`));

      // parseFile: the same tree.
      const text = "import { a } from './a';\nexport class Box<T> { readonly item?: T; get a(): number { return a; } }\n";
      expect(kindsOf(native.parseFile('box.ts', text))).toEqual(kindsOf(classic.parseFile('box.ts', text)));

      // resolveModule: a file, a directory index, a package that is not there, and a text the port serves instead of the disk.
      const resolved = classic.resolveProject({ cwd: FIXTURE_ROOT });
      const nativeResolved = native.resolveProject({ cwd: FIXTURE_ROOT });
      const from = `${FIXTURE_ROOT}/src/main.ts`;
      for (const specifier of ['./lib', './reexport', './absent', 'no-such-package']) {
        expect(native.resolveModule(specifier, from, nativeResolved), specifier).toBe(classic.resolveModule(specifier, from, resolved));
      }
      const served = { read: (file: string): string | undefined => (file === `${FIXTURE_ROOT}/src/virtual.ts` ? 'export const v = 1;\n' : undefined), exists: (file: string): boolean => file === `${FIXTURE_ROOT}/src/virtual.ts` };
      expect(native.resolveModule('./virtual', from, nativeResolved, served)).toBe(`${FIXTURE_ROOT}/src/virtual.ts`);
      expect(native.resolveModule('./virtual', from, nativeResolved)).toBeUndefined();
      expect(classic.resolveModule('./virtual', from, resolved, served)).toBe(`${FIXTURE_ROOT}/src/virtual.ts`);

      // openView: the contract answers of the fixture, from each binding's own project read.
      const classicView = classic.openView(resolved);
      const nativeView = native.openView(nativeResolved);
      try {
        expect(observe(nativeView, FIXTURE_ROOT)).toEqual(observe(classicView, FIXTURE_ROOT));
      } finally {
        nativeView.close();
        classicView.close();
      }
    } finally {
      native.close();
    }
  });

  it('a native view gives the tokens manifest its project options', async () => {
    const native = await openNative();
    try {
      const dir = project({
        'tsconfig.json': JSON.stringify({ compilerOptions: { rootDir: 'src', outDir: 'dist', declaration: true, strict: true }, include: ['src'] }),
        'src/token.ts': 'export interface Audit { n: number }\n',
      });
      const view = native.openView(native.resolveProject({ cwd: dir }));
      try {
        const program = programOf<{ getCompilerOptions?: () => Record<string, unknown> }>(view);
        const options = typeof program.getCompilerOptions === 'function' ? program.getCompilerOptions() : undefined;
        // The options of the project, as the tokens manifest reads them to name the declaration file tsc emits.
        expect(options).toMatchObject({ rootDir: `${dir}/src`, outDir: `${dir}/dist` });
        // The same function the manifest uses, on the folders of the program the view records.
        const { rootDir, outDir } = options as { rootDir: string; outDir: string };
        expect(declarationEmitPath({ rootDir, outDir, declarationDir: undefined }, `${dir}/src/token.ts`, dir)).toBe('dist/token.d.ts');
      } finally {
        view.close();
      }
    } finally {
      native.close();
    }
  });

  it('a scoped native session view reads the tokens manifest of a project with no token', async () => {
    const native = await openNative();
    try {
      const dir = project({
        'package.json': JSON.stringify({ name: '@acme/scoped', version: '1.0.0' }),
        'tsconfig.json': JSON.stringify({ compilerOptions: { rootDir: 'src', outDir: 'dist', declaration: true, strict: true, types: [] }, include: ['src'] }),
        'src/token.ts': 'export interface Audit { n: number }\n',
      });
      const session = native.openSession(native.resolveProject({ cwd: dir }));
      try {
        // A scoped view shows its own program object: the emit folders are read from it too.
        const view = session.view({ entry: `${dir}/src/token.ts` });
        expect(typeof programOf<{ getCompilerOptions?: unknown }>(view).getCompilerOptions).toBe('function');
        expect(collectTokenEntries(view, dir, dir, native.parseFile)).toEqual([]);
      } finally {
        session.close();
      }
    } finally {
      native.close();
    }
  });

  it('a native session lists the token manifest of a package among its dependencies', async () => {
    const native = await openNative();
    try {
      const dir = project({
        'tsconfig.json': JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [] }, include: ['container.ts'] }),
        'container.ts': "import type { Marker } from '@acme/tokens';\nexport type Kept = Marker;\n",
        'node_modules/@acme/tokens/package.json': JSON.stringify({ name: '@acme/tokens', types: 'index.d.ts', neosyringe: { tokensManifest: './tokens.json' } }),
        'node_modules/@acme/tokens/tokens.json': '{"schemaVersion":1}',
        'node_modules/@acme/tokens/index.d.ts': 'export interface Marker { readonly id: string }\n',
      });
      const session = native.openSession(native.resolveProject({ cwd: dir }));
      try {
        session.view();
        // The analysis reads the manifest with the file system, outside the program: the bundler must watch it, as for the classic session.
        const dependencies = session.dependenciesOf(`${dir}/container.ts`);
        expect(dependencies).toContain(`${dir}/node_modules/@acme/tokens/package.json`);
        expect(dependencies).toContain(`${dir}/node_modules/@acme/tokens/tokens.json`);
        expect(session.revalidate(`${dir}/container.ts`)).toBe(false);
        writeFileSync(`${dir}/node_modules/@acme/tokens/tokens.json`, '{"schemaVersion":1,"tokens":[]}');
        expect(session.revalidate(`${dir}/container.ts`), 'an edit of the manifest is seen').toBe(true);
      } finally {
        session.close();
      }
    } finally {
      native.close();
    }
  });

  it('gives the same tree for one text under the eight script extensions', async () => {
    const native = await openNative();
    try {
      // Plain JavaScript, with no JSDoc type: the parser of TypeScript 7 adds type nodes for those in a JavaScript file.
      const text = "import { a } from './a';\nexport class Box { get a() { return a; } }\nexport const box = new Box();\n";
      expect(treesOf(native, text)).toEqual(treesOf(createClassicBinding(ts), text));
    } finally {
      native.close();
    }
  });

  it('gives the same tree for an empty file under the eight script extensions', async () => {
    const native = await openNative();
    try {
      expect(treesOf(native, '')).toEqual(treesOf(createClassicBinding(ts), ''));
    } finally {
      native.close();
    }
  });

  it('resolves the import of a file of each JavaScript extension', async () => {
    const dir = project({ 'lib.ts': 'export const a = 1;\n' });
    const native = await openNative();
    try {
      // The options of a lone file: `moduleResolution` is `bundler`, which reads './lib' without its extension.
      const options = native.defaultOptions();
      const resolved = Object.fromEntries(['.js', '.jsx', '.mjs', '.cjs'].map((extension) => [extension, native.resolveModule('./lib', `${dir}/main${extension}`, { options })]));

      expect(resolved).toEqual({ '.js': `${dir}/lib.ts`, '.jsx': `${dir}/lib.ts`, '.mjs': `${dir}/lib.ts`, '.cjs': `${dir}/lib.ts` });
    } finally {
      native.close();
    }
  });

  it('a native session emits js and maps from overlays to a sink', async () => {
    // The sink is the only writer: the session writes nothing itself. Read as a capability the session adds, so the test runs on a base
    // that has none (the assertion on the files fails, not a call on `undefined`).
    interface Sink {
      writeFile(fileName: string, text: string, sourceFiles?: readonly { fileName: string }[]): void;
    }
    interface Emitting {
      emit?(sink: Sink): { emitSkipped: boolean; diagnostics: readonly unknown[] };
    }
    const native = await openNative();
    try {
      const dir = project({
        'tsconfig.json': JSON.stringify({
          compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, sourceMap: true, rootDir: 'src', outDir: 'dist', types: [] },
          include: ['src'],
        }),
        'src/a.ts': 'export const fromDisk = 1;\n',
      });
      const session = native.openSession(native.resolveProject({ cwd: dir }));
      try {
        session.update(`${dir}/src/a.ts`, 'export const fromOverlay = 2;\nexport const second = fromOverlay + 1;\n');
        const written = new Map<string, { text: string; sources: string[] | undefined }>();
        const outcome = (session as unknown as Emitting).emit?.({
          writeFile: (fileName, text, sourceFiles) => {
            written.set(fileName, { text, sources: sourceFiles?.map((file) => file.fileName) });
          },
        });
        expect([...written.keys()].sort(), 'the files handed to the sink').toEqual([`${dir}/dist/a.js`, `${dir}/dist/a.js.map`]);
        expect(outcome, 'the outcome').toEqual({ emitSkipped: false, diagnostics: [] });
        const js = written.get(`${dir}/dist/a.js`);
        expect(js?.text, 'the js holds the overlay, not the disk').toContain('fromOverlay');
        expect(js?.text).not.toContain('fromDisk');
        const map = JSON.parse(written.get(`${dir}/dist/a.js.map`)?.text ?? '{}') as { sources?: string[] };
        expect(map.sources, 'the map names the original path').toEqual(['../src/a.ts']);
        expect(js?.sources, 'the js is bound to its source').toEqual([`${dir}/src/a.ts`]);
        expect(written.get(`${dir}/dist/a.js.map`)?.sources, 'the map is bound to its source').toEqual([`${dir}/src/a.ts`]);
        expect(existsSync(`${dir}/dist`), 'the session writes nothing to the disk').toBe(false);
      } finally {
        session.close();
      }
    } finally {
      native.close();
    }
  });

  it('a native session view names a marker import that no file resolves', async () => {
    const native = await openNative();
    try {
      const dir = project({
        'tsconfig.json': JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }),
        'alias.ts': "import { defineBuilderConfig } from '@/di';\nexport const container = defineBuilderConfig({ name: 'A', injections: [] });\n",
        'local.ts': "import { defineBuilderConfig } from './di';\nexport const container = defineBuilderConfig({ name: 'B', injections: [] });\n",
        'di.ts': 'export function defineBuilderConfig<T>(config: T): T { return config; }\n',
      });
      const session = native.openSession(native.resolveProject({ cwd: dir }));
      try {
        const view = session.view();
        const alias = view.sourceFile(`${dir}/alias.ts`);
        const local = view.sourceFile(`${dir}/local.ts`);
        if (alias === undefined || local === undefined) throw new Error('the files are not in the program');
        // The import only a bundler alias resolves: the build must say so, not leave the marker untransformed.
        expect(unresolvedMarkerText(view, alias, 'tsconfig.json')).toContain("NEO_CONFIG_UNSUPPORTED: cannot resolve '@/di' imported at");
        // An import that resolves to a file is not a hit.
        expect(unresolvedMarkerText(view, local, 'tsconfig.json')).toBeUndefined();
      } finally {
        session.close();
      }
    } finally {
      native.close();
    }
  });

  it('ended resolves once every closed compiler process has exited', async () => {
    const dir = project({ 'tsconfig.json': JSON.stringify({ compilerOptions: { types: [] }, include: ['a.ts'] }), 'a.ts': 'export const a = 1;\n' });
    // One binding for each kind of process: a wait for another one must not cover it.
    const kinds: [string, (native: NativeBinding) => void][] = [
      ['shared', (native) => {
        native.parseFile('a.ts', 'export const a = 1;\n');
        native.close();
      }],
      ['session', (native) => native.openSession({ options: native.defaultOptions(), fileNames: [`${dir}/a.ts`], root: dir }).close()],
      ['readProject', (native) => {
        native.readProject(`${dir}/tsconfig.json`);
      }],
    ];
    for (const [kind, startAndClose] of kinds) {
      const native = await openNative();
      try {
        // Nothing was started: it resolves.
        await (native as Ending).ended?.();
        const pids = startedBy(() => startAndClose(native));
        expect(pids, `${kind}: one process`).toHaveLength(1);
        await (native as Ending).ended?.();
        expect(pids.filter(aliveNow), `${kind}: the closed process has exited when ended() resolves`).toEqual([]);
        // A second call resolves too.
        await (native as Ending).ended?.();
      } finally {
        native.close();
      }
    }

    // The exit was seen before the first call: it resolves too.
    const late = await openNative();
    const [pid] = startedBy(() => {
      late.readProject(`${dir}/tsconfig.json`);
    });
    expect(await exited(pid as number), 'the process is gone').toBe(true);
    await (late as Ending).ended?.();

    // A process that died before its close: there is no `exit` left to wait for.
    const died = await openNative();
    try {
      died.parseFile('a.ts', 'export const a = 1;\n');
      const dead = died.pid as number;
      process.kill(dead, 'SIGKILL');
      expect(await exited(dead), 'the killed process is gone').toBe(true);
      died.close();
      await (died as Ending).ended?.();
    } finally {
      died.close();
    }
  });
});
