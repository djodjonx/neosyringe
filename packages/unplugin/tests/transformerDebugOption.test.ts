import { describe, it, expect, afterEach } from 'vitest';
import * as ts from 'typescript';
import * as path from 'node:path';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { PluginConfig } from 'ts-patch';
import neoSyringeTransformer from '../src/transformer';

/**
 * Real (unmocked) integration test for the ts-patch transformer path — proves
 * the `debug` option (read from the plugin's own tsconfig.json entry) behaves
 * identically to the bundler plugin (see debugOption.test.ts), since both
 * share the same resolveDebugFlag from @djodjonx/neosyringe-core.
 *
 * Uses a real file on disk (not an in-memory host): the transformer creates
 * its own per-file sub-program internally via a *default* compiler host
 * (`tsInstance.createProgram([fileName], compilerOptions)`, with no host
 * override), which reads from the real filesystem — exactly what happens in
 * real ts-patch usage against a real project.
 */
describe('neoSyringeTransformer — debug option (real, unmocked)', () => {
  const FILE = path.join(__dirname, '__fixtures__', 'debug-option', 'container.ts');

  function transformedText(config: PluginConfig): string {
    const program = ts.createProgram([FILE], {});
    const result = neoSyringeTransformer(program, undefined, config, { ts });
    return result.getSourceFile(FILE)!.text;
  }

  const originalNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  // Each test below builds a real ts.Program against the real filesystem with
  // no host override and no lib-resolution mocking, so TypeScript parses the
  // full default lib (lib.es5.d.ts, lib.dom.d.ts, ...) from disk on every
  // call. That's real, deliberate I/O (see the file-level doc comment) whose
  // cost depends on the OS file-cache being warm — the default 5s vitest
  // timeout isn't enough headroom for a cold cache on a loaded CI runner.
  const REAL_FS_PROGRAM_TIMEOUT = 20000;

  it(
    'strips the data by default outside production (opt-in, not opt-out)',
    () => {
      process.env.NODE_ENV = 'test';
      const text = transformedText({ transform: '@djodjonx/neosyringe-plugin/transformer' });
      expect(text).toContain('public get _graph() { return []; }');
      expect(text).not.toContain('"dependencies"');
    },
    REAL_FS_PROGRAM_TIMEOUT,
  );

  it(
    '{ debug: false } in tsconfig.json strips the data outside production (same as the default)',
    () => {
      process.env.NODE_ENV = 'test';
      const text = transformedText({ transform: '@djodjonx/neosyringe-plugin/transformer', debug: false });
      expect(text).toContain('public get _graph() { return []; }');
      expect(text).not.toContain('"dependencies"');
    },
    REAL_FS_PROGRAM_TIMEOUT,
  );

  it(
    '{ debug: true } in tsconfig.json embeds real debug data outside production',
    () => {
      process.env.NODE_ENV = 'test';
      const text = transformedText({ transform: '@djodjonx/neosyringe-plugin/transformer', debug: true });
      expect(text).toContain('"dependencies"');
    },
    REAL_FS_PROGRAM_TIMEOUT,
  );

  it(
    'NODE_ENV=production forces stripping even with { debug: true }',
    () => {
      process.env.NODE_ENV = 'production';
      const text = transformedText({ transform: '@djodjonx/neosyringe-plugin/transformer', debug: true });
      expect(text).toContain('public get _graph() { return []; }');
      expect(text).not.toContain('"dependencies"');
    },
    REAL_FS_PROGRAM_TIMEOUT,
  );
});

const PACKAGE_ENTRY = path.resolve(__dirname, '..', '..', '..', 'packages/neosyringe/src/index.ts');
const patchDirs: string[] = [];

function patchProject(files: Record<string, string>): { program: ts.Program; configFilePath: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'ts-patch-unresolved-'));
  patchDirs.push(dir);
  mkdirSync(path.join(dir, 'src'));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const configPath = path.join(dir, 'tsconfig.json');
  writeFileSync(configPath, JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      noLib: true,
      types: [],
      skipLibCheck: true,
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [PACKAGE_ENTRY] },
    },
    include: ['src'],
  }));
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dir, undefined, configPath);
  const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
  const label = program.getCompilerOptions().configFilePath;
  if (typeof label !== 'string' || label.length === 0) {
    throw new Error('program has no configFilePath');
  }
  return { program, configFilePath: label };
}

function sourceNamed(program: ts.Program, suffix: string): ts.SourceFile {
  const sourceFile = program.getSourceFiles().find((file) => file.fileName.endsWith(suffix) && !file.isDeclarationFile);
  if (!sourceFile) throw new Error(`missing ${suffix}`);
  return sourceFile;
}

function unresolvedText(sourceFile: ts.SourceFile, specifier: string, marker: string, tsconfig: string): string {
  const at = sourceFile.text.indexOf(`'${specifier}'`);
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(at);
  return (
    `NEO_CONFIG_UNSUPPORTED: cannot resolve '${specifier}' imported at ` +
    `${sourceFile.fileName}:${line + 1}:${character + 1} with ${tsconfig}; ` +
    `${marker}() would be left untransformed. ` +
    'Declare the alias in that tsconfig "paths", or pass the plugin option project.'
  );
}

function thrownBy(program: ts.Program): unknown {
  try {
    neoSyringeTransformer(program, undefined, {}, { ts });
    return undefined;
  } catch (error) {
    return error;
  }
}

function neoText(program: ts.Program): string {
  const returned = neoSyringeTransformer(program, undefined, {}, { ts });
  return returned.getGlobalDiagnostics()
    .filter((item) => item.code >= 9994 && item.code <= 9999)
    .map((item) => (typeof item.messageText === 'string' ? item.messageText : ''))
    .join('\n');
}

describe('neoSyringeTransformer — untransformed calls', () => {
  afterEach(() => {
    for (const dir of patchDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('fails a marker imported from a module the program cannot resolve', () => {
    const { program, configFilePath } = patchProject({
      'src/container.ts': "import { defineBuilderConfig } from '@/di';\nexport const container = defineBuilderConfig({ injections: [] });\n",
    });
    const sourceFile = sourceNamed(program, '/src/container.ts');
    expect(neoText(program)).toBe(`[NeoSyringe] ${unresolvedText(sourceFile, '@/di', 'defineBuilderConfig', configFilePath)}`);
  });

  it('fails two containers in one variable statement', () => {
    const { program } = patchProject({
      'src/container.ts': [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        'class Db {}',
        'export const a = defineBuilderConfig({ injections: [{ token: Db }] }),',
        '  b = defineBuilderConfig({ injections: [{ token: Db }] });',
        '',
      ].join('\n'),
    });
    const sourceFile = sourceNamed(program, '/src/container.ts');
    const returned = neoSyringeTransformer(program, undefined, {}, { ts });
    const diagnostic = returned.getGlobalDiagnostics().find((item) => item.code >= 9994 && item.code <= 9999);
    const first = sourceFile.text.indexOf('defineBuilderConfig({');
    const second = sourceFile.text.indexOf('defineBuilderConfig({', first + 1);
    expect(diagnostic?.code).toBe(9994);
    expect(diagnostic?.file?.fileName).toBe(sourceFile.fileName);
    expect(diagnostic?.start).toBe(second);
    expect(typeof diagnostic?.messageText === 'string' ? diagnostic.messageText : '').toBe(
      '[NeoSyringe] defineBuilderConfig() calls must each have their own variable statement.',
    );
  });

  it('fails a namespace marker imported from a module the program cannot resolve', () => {
    const { program, configFilePath } = patchProject({
      'src/container.ts': "import * as neo from '@/di';\nexport const container = neo.defineBuilderConfig({ injections: [] });\n",
    });
    const sourceFile = sourceNamed(program, '/src/container.ts');
    expect(neoText(program)).toBe(`[NeoSyringe] ${unresolvedText(sourceFile, '@/di', 'defineBuilderConfig', configFilePath)}`);
  });

  it('leaves a type-only import of a marker untransformed', () => {
    const { program } = patchProject({
      'src/container.ts': "import type { defineBuilderConfig } from '@/di';\nexport const local = defineBuilderConfig({ ok: 1 });\n",
    });
    expect(thrownBy(program)).toBeUndefined();
  });
});
