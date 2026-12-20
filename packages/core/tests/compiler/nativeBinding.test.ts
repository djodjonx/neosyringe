import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding, type NativeCompiler } from '../../src/bindings/typescript-native';
import type { CompilerBinding, NodeRef, ParsedFile } from '../../src/compiler';
import { aliveNow, exited } from '../compilerSession/open';
import { FIXTURE_ROOT } from './open';
import { observe } from './observe';

// Acceptance line -> test:
// A3 every member answers on native
// A4 both bindings answer alike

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
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-native-binding-')));
  directories.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir.split(path.sep).join('/');
}

/** The compiler modules with the version of the package they came from. */
async function nativeCompilerAt(version: string): Promise<NativeCompiler> {
  return { ...(await nativeCompiler()), version };
}

async function openNative(): Promise<NativeBinding> {
  return createNativeBinding(await nativeCompilerAt('7.1.2'));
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

describe('the native binding', () => {
  it('every member answers on native', async () => {
    const compiler = await nativeCompiler();
    const native = await openNative();
    try {
      expect(native.id).toBe('typescript-native');
      expect(native.version).toBe('7.1.2');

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
});
