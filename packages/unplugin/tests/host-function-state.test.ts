import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import { EXPECTED_DIR, TSCONFIG, entryOf, goldenCases, portable } from '../../../tests/e2e/helpers/golden-corpus';
import { neoSyringePlugin } from '../src/index';
import transformer from '../src/transformer';
import { callHook } from './helpers/session-harness';

// Acceptance line -> test (`describe::test`):
// A5 host function state::a pre-release warns once per instance, so twice over two instances
// A5 host function state::two instances keep their own bundler root
// A5 host function state::two parallel builds on two golden sources equal their golden files
// A8 host function state::the emit callback gives the sink all six arguments unchanged
// A8 host function state::a byte order mark flag reaches the sink
// A8 host function state::an error reported to onError by the sink is an error of the emit
// A8 host function state::with no writeFile the host writeFile is the sink
//
// All of it is seen through the public plugin hooks and the public transformer: no module of the split is imported.
// These rows are green on the base. They guard the move of the per-build flags into one object, and the emit callback.

const typescriptVersion = vi.hoisted(() => ({ current: undefined as string | undefined }));

vi.mock('typescript', async () => {
  const actual = await vi.importActual<typeof import('typescript')>('typescript');
  return {
    ...actual,
    default: (actual as { default?: typeof actual }).default ?? actual,
    get version() {
      return typescriptVersion.current ?? actual.version;
    },
  };
});

// Two real TypeScript programs under coverage: the 5 s default is not enough (CI run 50550996374).
const TEST_TIMEOUT = 30_000;
const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';";
const PRE_RELEASE = '6.1.0-beta';
const roots: string[] = [];
let warned: ReturnType<typeof vi.spyOn> | undefined;

afterEach(() => {
  typescriptVersion.current = undefined;
  warned?.mockRestore();
  warned = undefined;
  TSContext.reset();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function temporary(prefix: string): string {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

function writeFiles(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

function container(token: string): string {
  return `${NEO}\nclass ${token} {}\nexport const c = defineBuilderConfig({ injections: [{ token: ${token} }] });\n`;
}

function projectIn(root: string, token: string): string {
  writeFiles(root, {
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        noLib: true,
        types: [],
        skipLibCheck: true,
      },
      include: ['**/*.ts'],
    }),
    'app.ts': container(token),
  });
  return path.join(root, 'app.ts');
}

function textOf(result: unknown): string {
  if (typeof result === 'string') return result;
  if (typeof result === 'object' && result !== null && 'code' in result && typeof result.code === 'string') return result.code;
  return '';
}

describe('host function state', () => {
  it('a pre-release warns once per instance, so twice over two instances', () => {
    typescriptVersion.current = PRE_RELEASE;
    const first = neoSyringePlugin.vite();
    const second = neoSyringePlugin.vite();
    const warnings: string[] = [];
    const context = { warn: (message: string): void => void warnings.push(message) };
    for (const plugin of [first, second]) {
      callHook(plugin, 'buildStart', context, []);
      callHook(plugin, 'buildStart', context, []);
    }
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain(`typescript ${PRE_RELEASE} is a pre-release`);
    expect(warnings[1]).toBe(warnings[0]);
  });

  it('two instances keep their own bundler root', () => {
    const rootOne = temporary('host-state-root-a-');
    const rootTwo = temporary('host-state-root-b-');
    const appOne = projectIn(rootOne, 'Alpha');
    const appTwo = projectIn(rootTwo, 'Beta');
    const one = neoSyringePlugin.vite();
    const two = neoSyringePlugin.vite();
    const config = (root: string): object => ({ command: 'build', root });
    callHook(one, 'configResolved', {}, [config(rootOne)]);
    callHook(two, 'configResolved', {}, [config(rootTwo)]);
    const outputOne = textOf(callHook(one, 'transform', {}, [readFileSync(appOne, 'utf8'), appOne]));
    const outputTwo = textOf(callHook(two, 'transform', {}, [readFileSync(appTwo, 'utf8'), appTwo]));
    callHook(one, 'closeWatcher', { meta: { watchMode: false } }, []);
    callHook(two, 'closeWatcher', { meta: { watchMode: false } }, []);
    expect(outputOne).toContain('new Alpha(');
    expect(outputOne).not.toContain('Beta');
    expect(outputTwo).toContain('new Beta(');
    expect(outputTwo).not.toContain('Alpha');
  });

  it('two parallel builds on two golden sources equal their golden files', { timeout: TEST_TIMEOUT }, () => {
    const cases = ['getting-started-container', 'new-api-class'].map((name) => {
      const golden = goldenCases().find((candidate) => candidate.name === name);
      if (golden === undefined) throw new Error(`golden case ${name} is missing`);
      return golden;
    });
    const builds = cases.map((golden) => ({
      golden,
      entry: entryOf(golden),
      plugin: neoSyringePlugin.vite({ project: TSCONFIG }),
    }));
    const outputs: string[] = [];
    try {
      for (const build of builds) {
        outputs.push(portable(textOf(callHook(build.plugin, 'transform', {}, [readFileSync(build.entry, 'utf8'), build.entry]))));
      }
      for (const build of builds) callHook(build.plugin, 'buildEnd', {}, []);
    } finally {
      for (const build of builds) callHook(build.plugin, 'closeWatcher', { meta: { watchMode: false } }, []);
    }
    builds.forEach((build, index) => {
      expect(outputs[index]).toBe(readFileSync(path.join(EXPECTED_DIR, build.golden.name, 'plugin.js'), 'utf8'));
    });
    expect(outputs[0]).not.toBe(outputs[1]);
  });
});

interface Written {
  fileName: string;
  text: string;
  writeByteOrderMark: boolean;
  onError: unknown;
  sourceFiles: readonly ts.SourceFile[] | undefined;
  data: ts.WriteFileCallbackData | undefined;
}

/** A program with one container file, transformed by the ts-patch transformer. The emit is the composed one. */
function transformedProgram(options: ts.CompilerOptions, host?: ts.CompilerHost): { program: ts.Program; app: string } {
  const root = temporary('host-state-emit-');
  const app = projectIn(root, 'Gamma').replace(/\\/g, '/');
  const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    types: [],
    skipLibCheck: true,
    // As the tsconfig of the project: these tests read the emit, and parsing the lib was most of their cost.
    noLib: true,
    outDir: path.join(root, 'out'),
    ...options,
  };
  const base = host ?? ts.createCompilerHost(compilerOptions);
  const program = ts.createProgram([app], compilerOptions, base);
  const next = transformer(program, base, { project: path.join(root, 'tsconfig.json') }, { ts });
  return { program: next, app };
}

function emitInto(program: ts.Program): { written: Written[]; result: ts.EmitResult } {
  const written: Written[] = [];
  const result = program.emit(undefined, (fileName, text, writeByteOrderMark, onError, sourceFiles, data) => {
    written.push({ fileName, text, writeByteOrderMark, onError, sourceFiles, data });
  });
  return { written, result };
}

describe('host function state: the emit callback', () => {
  it('the emit callback gives the sink all six arguments unchanged', () => {
    const { program, app } = transformedProgram({ sourceMap: true });
    const { written } = emitInto(program);
    const script = written.find((entry) => entry.fileName.endsWith('app.js'));
    expect(script).toBeDefined();
    expect(script?.text).toContain('new Gamma(');
    expect(script?.writeByteOrderMark).toBe(false);
    expect(typeof script?.onError).toBe('function');
    expect(script?.sourceFiles?.map((file) => file.fileName)).toEqual([app]);
    expect(typeof (script?.data as { sourceMapUrlPos?: number } | undefined)?.sourceMapUrlPos).toBe('number');
  });

  it('a byte order mark flag reaches the sink', () => {
    const { program } = transformedProgram({ emitBOM: true });
    const { written } = emitInto(program);
    expect(written.map((entry) => entry.writeByteOrderMark)).toEqual(written.map(() => true));
    expect(written.length).toBeGreaterThan(0);
  });

  it('an error reported to onError by the sink is an error of the emit', () => {
    const { program } = transformedProgram({});
    const result = program.emit(undefined, (_fileName, _text, _bom, onError) => {
      (onError as (message: string) => void)('disk full');
    });
    const messages = result.diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    expect(messages.some((message) => message.includes('disk full'))).toBe(true);
  });

  it('with no writeFile the host writeFile is the sink', () => {
    const options: ts.CompilerOptions = { outDir: path.join(tmpdir(), 'host-state-never-written') };
    const base = ts.createCompilerHost(options);
    const hostWrites: { fileName: string; text: string; bom: boolean }[] = [];
    base.writeFile = (fileName, text, bom) => {
      hostWrites.push({ fileName, text, bom });
    };
    const { program } = transformedProgram(options, base);
    program.emit();
    const script = hostWrites.find((write) => write.fileName.endsWith('app.js'));
    expect(script?.text).toContain('new Gamma(');
    expect(script?.bom).toBe(false);
  });
});
