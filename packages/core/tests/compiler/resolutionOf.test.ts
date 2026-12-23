import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { unresolvedMarkerCall } from '../../src/analyzer/index';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding, type NativeProgram } from '../../src/bindings/typescript-native';
import { CompilerViewClosedError, programOf, type NodeRef, type ProgramView } from '../../src/compiler';
import { walk } from './observe';

// Acceptance line -> test:
// A6 the classic view says how a specifier resolved
// A6 the native view says how a specifier resolved
// A8 the classic view says how a specifier resolved

/** The operation read as one the view adds, so the test runs on a base that has none. */
interface Resolving {
  resolutionOf(specifier: NodeRef): string | undefined;
}

const resolutionOf = (view: ProgramView, specifier: NodeRef): string | undefined =>
  (view as ProgramView & Resolving).resolutionOf(specifier);

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A project of one file that exists, one import that finds it, and one import and one export that find nothing. */
function project(): string {
  // `.native` expands the 8.3 short names of a Windows runner: the compiler names files by their long path.
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neo-resolution-')));
  directories.push(dir);
  const files = {
    'tsconfig.json': JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'bundler', strict: true, types: [] }, include: ['src'] }),
    'src/mk.ts': 'export function defineBuilderConfig(config: object): object { return config; }\n',
    'src/found.ts': "import './mk';\n",
    'src/missing.ts': "import './gone';\n",
    'src/reexport.ts': "export * from './gone';\n",
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir.split(path.sep).join('/');
}

/** The module specifier of the one import or export of a file. */
function specifierOf(view: ProgramView, fileName: string): NodeRef {
  const file = view.sourceFile(fileName);
  if (file === undefined) throw new Error(`the view has no file ${fileName}`);
  const found = walk(view, view.rootOf(file)).find((node) => view.syntax.is(node, 'StringLiteral'));
  if (found === undefined) throw new Error(`${fileName} has no specifier`);
  return found;
}

/** A found file, a missing one, and the missing one of an export. */
function answers(view: ProgramView, dir: string): unknown[] {
  return ['found', 'missing', 'reexport'].map((name) => resolutionOf(view, specifierOf(view, `${dir}/src/${name}.ts`)));
}

async function openNative(): Promise<NativeBinding> {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  const { version } = createRequire(import.meta.url)('typescript-native/package.json') as { version: string };
  return createNativeBinding({ sync, ast, is, fs, version });
}

/** An `.mts` file of a NodeNext project imports `./mk`: as an `import` the extension is required, without a mode it is not. */
function assertModeOfTheImport(): void {
  const dir = project();
  writeFileSync(`${dir}/src/app.mts`, "import { defineBuilderConfig } from './mk';\nexport const app = defineBuilderConfig({});\n");
  const options: ts.CompilerOptions = { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, noLib: true };
  const program = ts.createProgram([`${dir}/src/app.mts`], options);
  const source = program.getSourceFile(`${dir}/src/app.mts`);
  if (source === undefined) throw new Error('the program holds app.mts');
  const marker = (getModeForUsageLocation: unknown): string | undefined => {
    const bare = { getCompilerOptions: () => options, getModeForUsageLocation } as unknown as ts.Program;
    return unresolvedMarkerCall(program.getTypeChecker(), source, bare)?.marker;
  };
  expect(marker(program.getModeForUsageLocation), 'the disk is read with the mode of the import').toBe('defineBuilderConfig');
  expect(marker(() => undefined), 'without a mode the same specifier finds mk.ts').toBeUndefined();
}

describe('ProgramView.resolutionOf', () => {
  it('the classic view says how a specifier resolved', () => {
    const dir = project();
    const classic = createClassicBinding(ts);
    const view = classic.openView(classic.resolveProject({ cwd: dir }));
    expect(typeof Reflect.get(view, 'resolutionOf')).toBe('function');
    expect(answers(view, dir)).toEqual(['resolved', 'unresolved', 'unresolved']);

    // A program object with no `getResolvedModule` recorded nothing.
    const program = programOf<ts.Program>(view);
    const bare = classic.viewOf({ ...program, getResolvedModule: undefined } as unknown as ts.Program);
    expect(answers(bare, dir)).toEqual([undefined, undefined, undefined]);

    const specifier = specifierOf(view, `${dir}/src/found.ts`);
    view.close();
    expect(() => resolutionOf(view, specifier)).toThrow(CompilerViewClosedError);
    bare.close();

    assertModeOfTheImport();
  });

  it('the native view says how a specifier resolved', async () => {
    const dir = project();
    const native = await openNative();
    try {
      const view = native.openView(native.resolveProject({ cwd: dir }));
      try {
        expect(typeof Reflect.get(view, 'resolutionOf')).toBe('function');
        expect(answers(view, dir)).toEqual(['resolved', 'unresolved', 'unresolved']);

        // A program with no `getResolvedModuleFromModuleSpecifier` recorded nothing.
        const program = programOf<NativeProgram>(view);
        const bare = native.viewOf({
          getProject: () => program.getProject(),
          getSourceFile: (fileName) => program.getSourceFile(fileName),
          getSourceFileNames: () => program.getSourceFileNames(),
          isSourceFileDefaultLibrary: (file) => program.isSourceFileDefaultLibrary(file),
        });
        expect(answers(bare, dir)).toEqual([undefined, undefined, undefined]);
        bare.close();

        const specifier = specifierOf(view, `${dir}/src/found.ts`);
        view.close();
        expect(() => resolutionOf(view, specifier)).toThrow(CompilerViewClosedError);
      } finally {
        view.close();
      }
    } finally {
      native.close();
    }
  });
});
