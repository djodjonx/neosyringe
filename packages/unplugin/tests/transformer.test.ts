import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import ts from 'typescript';
import { compilerOptions, NEO } from './helpers/session-harness';

// The transformer runs on real programs: files on disk, the real checker, the real analyzer and generator.

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const CONTAINER = `${NEO}\nclass Cats {}\nexport const container = defineBuilderConfig({ name: 'C', injections: [{ token: Cats }] });\n`;

/** A program over `files`, written in a temporary directory. */
function programOf(files: Record<string, string>): { program: ts.Program; file: (name: string) => string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-transformer-'));
  scratch.push(dir);
  const options = ts.convertCompilerOptionsFromJson({ ...compilerOptions({ baseUrl: dir }), noEmit: true }, dir).options;
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  const program = ts.createProgram(Object.keys(files).map((name) => path.join(dir, name)), options);
  return { program, file: (name) => path.join(dir, name) };
}

/** `ts` with `createProgram` counted: the program it builds is the real one. */
function countingTs(): { instance: typeof ts; created: () => number } {
  let count = 0;
  const instance = new Proxy(ts, {
    get(target, prop, receiver) {
      if (prop === 'createProgram') {
        return (...args: Parameters<typeof ts.createProgram>) => {
          count += 1;
          return target.createProgram(...args);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  }) as typeof ts;
  return { instance, created: () => count };
}

async function callTransformer(program: ts.Program, tsInstance: typeof ts = ts) {
  const { default: neoSyringeTransformer } = await import('../src/transformer');
  return neoSyringeTransformer(program, undefined, {}, { ts: tsInstance } as never);
}

describe('neoSyringeTransformer', () => {
  it('returns the same program when no source files contain NeoSyringe APIs', async () => {
    const { program } = programOf({ 'plain.ts': 'export const x = 1;\n' });

    const result = await callTransformer(program);

    // No transformation needed → same program returned
    expect(result).toBe(program);
  });

  it('returns the same program when defineBuilderConfig is imported and never called', async () => {
    const { program, file } = programOf({
      'unused.ts': `${NEO}\nexport const label = 'defineBuilderConfig';\nvoid defineBuilderConfig;\n`,
    });
    const before = program.getSourceFile(file('unused.ts'))?.text;

    const result = await callTransformer(program);

    // The name is in the text but no call is a marker: nothing is generated.
    expect(result).toBe(program);
    expect(result.getSourceFile(file('unused.ts'))?.text).toBe(before);
  });

  it('generates the container of a config with no injection', async () => {
    const { program, file } = programOf({
      'empty.ts': `${NEO}\nexport const container = defineBuilderConfig({ name: 'C', injections: [] });\n`,
    });

    const result = await callTransformer(program);

    // An empty graph is still a container: the real analyzer generates it, where a stubbed analyzer returned no graph.
    expect(result).not.toBe(program);
    expect(result.getSourceFile(file('empty.ts'))?.text).toContain('class NeoContainer');
  });

  it('returns a new program when a container file is transformed', async () => {
    const { program, file } = programOf({ 'container.ts': CONTAINER });

    const result = await callTransformer(program);

    expect(result).not.toBe(program);
    const text = result.getSourceFile(file('container.ts'))?.text ?? '';
    expect(text).not.toContain('defineBuilderConfig({');
    expect(text).toContain('class NeoContainer');
    expect(text).toContain('new Cats()');
    // The original program still holds the marker call: the new one is a rebuilt program, not an edit of the first.
    expect(program.getSourceFile(file('container.ts'))?.text).toContain('defineBuilderConfig({');
  });

  it('rebuilds once when two files hold a container', async () => {
    const { program, file } = programOf({
      'first.ts': CONTAINER,
      'second.ts': CONTAINER.replaceAll('Cats', 'Dogs').replace("name: 'C'", "name: 'D'").replace('const container', 'const second'),
    });
    const counted = countingTs();

    const result = await callTransformer(program, counted.instance);

    expect(counted.created()).toBe(1);
    expect(result.getSourceFile(file('first.ts'))?.text).toContain('new Cats()');
    expect(result.getSourceFile(file('second.ts'))?.text).toContain('new Dogs()');
  });

  it('throws when graph validation fails', async () => {
    const { program } = programOf({
      'broken.ts': `${NEO}\nclass Missing {}\nclass Needs { constructor(readonly dep: Missing) {} }\nexport const container = defineBuilderConfig({ name: 'C', injections: [{ token: Needs }] });\n`,
    });

    const result = await callTransformer(program);
    const text = result.getGlobalDiagnostics().map((item) => (
      typeof item.messageText === 'string' ? item.messageText : ''
    )).join('\n');
    // The failure carries the analysis error: the transformer reports it as a diagnostic with its stable code.
    expect(text).toMatch(/\[NeoSyringe\] NEO_[A-Z_]+: /);
  });
});
