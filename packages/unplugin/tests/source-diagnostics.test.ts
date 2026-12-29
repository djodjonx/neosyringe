import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ts from 'typescript';
import * as plugin from '../src/index';
import neoSyringeTransformer from '../src/transformer';

// #592: positions of the rewritten text given back in the source.

/** Every source map read: a `TraceMap` decodes one. */
const maps = vi.hoisted(() => ({ read: 0 }));
vi.mock('@jridgewell/trace-mapping', async (original) => {
  const real = await original<typeof import('@jridgewell/trace-mapping')>();
  class Counted extends real.TraceMap {
    constructor(...args: ConstructorParameters<typeof real.TraceMap>) {
      super(...args);
      maps.read += 1;
    }
  }
  return { ...real, TraceMap: Counted };
});

const here = path.dirname(fileURLToPath(import.meta.url));
const syringeTypes = path.resolve(here, '../../neosyringe/dist/index.d.mts');

const CONTAINER = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export const container = defineBuilderConfig({ injections: [{ token: Db }] });
export const port: number = '3000';
`;

const dirs: string[] = [];
const previousCwd = process.cwd();

afterEach(() => {
  process.chdir(previousCwd);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('source diagnostics', () => {
  it('lazy maps', () => {
    const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'source-diagnostics-')));
    dirs.push(dir);
    writeFileSync(path.join(dir, 'container.ts'), CONTAINER);
    process.chdir(dir);
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      types: [],
      skipLibCheck: true,
      // No DOM: parsing it was most of the cost of the two programs. The generated code needs more than ES5.
      lib: ['lib.es2017.d.ts'],
      baseUrl: dir,
      paths: { '@djodjonx/neosyringe': [syringeTypes] },
    };
    const host = ts.createCompilerHost(options);
    const program = neoSyringeTransformer(ts.createProgram([path.join(dir, 'container.ts')], options, host), host, {}, { ts });
    const before = maps.read;

    const found = program.getSemanticDiagnostics().map((diagnostic) => {
      const at = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
      return `${(at?.line ?? -1) + 1}:${(at?.character ?? -1) + 1} TS${diagnostic.code}`;
    });

    expect(before, 'maps read before the first diagnostic').toBe(0);
    expect(found).toEqual(['4:14 TS2322']);
  });

  it('generated text after a copy', () => {
    const { sourcePositionOf } = plugin as unknown as { sourcePositionOf: (record: object, offset: number) => object };
    expect(typeof sourcePositionOf).toBe('function');
    const code = 'const a = make(value);\n';
    const call = code.indexOf('make');
    const value = code.indexOf('value');
    const text = 'build(value).wrap()';
    const edit = { start: call, end: code.indexOf(';'), text, container: { name: 'App', at: call }, copies: [{ gen: text.indexOf('value'), orig: value, length: 'value'.length }] };
    const edited = plugin.applyMappedEdits(code, [edit], 'a.ts');
    const record = { ...edited, originalText: code };
    const at = (needle: string): object => sourcePositionOf(record, edited.code.indexOf(needle));

    expect(at('lue)')).toEqual({ source: 0, offset: value + 2 });
    expect(at('.wrap')).toEqual({ source: 0, offset: call, container: 'App' });
  });
});
