import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepLines } from '../src/bunLines';

/**
 * The line rule of the Bun output, with the transpiler of Bun answered by the test: what it is given and what is done with its
 * print. The real transpiler runs in `tests/bun`.
 */

afterEach(() => vi.unstubAllGlobals());

/** A `Bun.Transpiler` that prints what `print` answers, and keeps the texts it was given. */
function bunPrinting(print: (code: string) => string): string[] {
  const given: string[] = [];
  vi.stubGlobal('Bun', {
    Transpiler: class {
      transformSync(code: string): string {
        given.push(code);
        return print(code);
      }
    },
  });
  return given;
}

/** The text after the edit that replaces `replaced` by `text`, between `before` and `after`. */
function edited(replaced: string, text: string, after = ';\n', fileName = 'main.ts'): string {
  const code = `${replaced}${after}`;
  const [edit] = keepLines(code, [{ start: 0, end: replaced.length, text }], fileName);
  return `${edit?.text ?? ''}${after}`;
}

describe('the lines of an edit on Bun', () => {
  it('pads a text with fewer line breaks, and does not print it', () => {
    const given = bunPrinting(() => 'printed');

    expect(edited('use<\n  A\r\n>()', '"A"')).toBe('"A"\n\n;\n');
    expect(given).toEqual([]);
  });

  it('leaves a text with as many line breaks as it replaces', () => {
    expect(edited('a(\n)', 'b(\n)')).toBe('b(\n);\n');
  });

  it('prints a text with more line breaks on one line and pads it, without the `;` of the print', () => {
    bunPrinting((code) => `${code.slice(0, code.indexOf(';') + 1)}const c=new C;`);

    expect(edited('const c = define(\n)', 'class C {}\n\nconst c = new C()', ', d = 1;\n')).toBe('const c=new C\n, d = 1;\n');
  });

  it('keeps the `;` of an inserted block', () => {
    bunPrinting((code) => `${code.slice(0, code.indexOf(';') + 1)}var x=1;`);

    const [edit] = keepLines('f();\n', [{ start: 0, end: 0, text: 'var x = 1;\n' }], 'main.ts');

    expect(edit?.text).toBe('var x=1;');
  });

  it('carries the PURE comment through the print and drops the declarations the transpiler writes', () => {
    const given = bunPrinting((code) => `var __dirname="",__filename="input.ts";${code.replaceAll('\n', '')};`);

    const output = edited('define(\n)', '\n\n/* @__PURE__ */ new C()');

    expect(given[0]).toContain('"@__NEO_PURE__"+new C()');
    expect(output).toBe('/* @__PURE__ */ new C()\n;\n');
  });

  it('hides `process` and computed keys from the transpiler, and writes them back', () => {
    const given = bunPrinting((code) => `${code.replaceAll('\n', '').replace("(__neoKey,('A'))", '__neoKey,"A"')};`);

    const output = edited('define()', "const a =\n process.env?.B ?? process['A']");

    expect(given[0]).toContain("__neoProcess.env?.B ?? __neoProcess[(__neoKey,('A'))]");
    expect(output).toContain('const a = process.env?.B ?? process["A"];\n');
  });

  it('gives the transpiler legal comments as plain ones, and leaves strings and regular expressions', () => {
    const given = bunPrinting((code) => `${code.slice(0, code.indexOf(';') + 1)}const a=1;`);

    const output = edited('define()', "//! one\n/*! two */\nconst a = ['//!', /[/*!]/, `/*!${b}//!`];");

    expect(given[0]).toContain("//  one\n/*  two */\nconst a = ['//!', /[/*!]/, `/*!${b}//!`];");
    expect(output).toBe('const a=1;;\n');
  });

  it('writes a line break of a template as its escape, and drops a line continuation', () => {
    bunPrinting((code) => `${code.slice(0, code.indexOf(';') + 1)}const s=\`a\nb\\\nc d \`;`);

    expect(edited('define()', 'const s =\n 1')).toBe('const s=`a\\nbc\\u2028d\\u2029`;\n');
  });

  it.each([
    ['needs a runtime helper', 'import{__using}from"bun:wrap";'],
    ['lowered JSX', 'const a=__neoJsx("p");'],
  ])('leaves a text whose print %s', (_case, printed) => {
    bunPrinting((code) => `${code.slice(0, code.indexOf(';') + 1)}${printed}`);

    expect(edited('define()', 'const a =\n 1')).toBe('const a =\n 1;\n');
  });

  it('leaves a text whose print lost the declaration added in front of it', () => {
    bunPrinting(() => 'const a=1;');

    expect(edited('define()', 'const a =\n 1')).toBe('const a =\n 1;\n');
  });

  it('leaves a text the transpiler cannot parse, one with a tagged template over two lines, and any text outside Bun', () => {
    bunPrinting(() => {
      throw new Error('Parse error');
    });
    expect(edited('define()', 'yield\n 1')).toBe('yield\n 1;\n');

    const given = bunPrinting(() => 'printed');
    expect(edited('define()', 'const s = String.raw`a\nb`', ';\n', 'main.tsx')).toBe('const s = String.raw`a\nb`;\n');
    expect(given).toEqual([]);

    vi.unstubAllGlobals();
    expect(edited('define()', 'const a =\n 1')).toBe('const a =\n 1;\n');
  });

  it('puts the breaks inside parentheses when `as` follows on the same line', () => {
    expect(edited('use<\n  A\n>()', '"A"', ' as string;\n')).toBe('("A"\n\n) as string;\n');
  });
});
