import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// #158: a timed-out e2e build must not leave NODE_ENV=production for the next test.
// vi.stubEnv (undone by `unstubEnvs`) replaces every hand-written set/restore of process.env.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const e2eDir = path.join(root, 'tests/e2e');

interface Source {
  file: string;
  text: string;
}

// `process.env.X = v`, `process.env[k] ||= v`, `delete process.env.X`, `Reflect.deleteProperty(process.env, ...)`.
// `=== 'x'`, `== 'x'` and `!== 'x'` are comparisons, not writes.
const ENV_WRITE = new RegExp([
  String.raw`process\.env(?:\.[A-Za-z_$][\w$]*|\[[^\]]+\])\s*(?:\?\?|\|\||&&)?=(?!=)`,
  String.raw`\bdelete\s+process\.env\b`,
  String.raw`Reflect\.deleteProperty\(\s*process\.env\b`,
].join('|'));

/** `file:line` of every hand-written write to process.env. */
function envWrites(sources: Source[]): string[] {
  const hits: string[] = [];
  for (const { file, text } of sources) {
    text.split('\n').forEach((line, index) => {
      if (ENV_WRITE.test(line)) hits.push(`${file}:${index + 1}`);
    });
  }
  return hits;
}

function sourcesUnder(dir: string): Source[] {
  const found: Source[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__snapshots__') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourcesUnder(full));
    else if (/\.(?:[cm]?[jt]s)$/.test(entry.name)) {
      found.push({ file: path.relative(root, full).replace(/\\/g, '/'), text: readFileSync(full, 'utf8') });
    }
  }
  return found;
}

function read(relative: string): string {
  return readFileSync(path.join(root, relative), 'utf8');
}

/** Text between the opening `it(` of a call and its `=>`: the title and the options. */
function callHeader(text: string, start: number): string {
  return text.slice(start, text.indexOf('=>', start));
}

const TIMEOUT = /\{\s*timeout:\s*30_000\s*\}/;

describe('e2e env isolation', () => {
  it('refuses a hand-written process.env assignment in tests/e2e', () => {
    const hits = envWrites(sourcesUnder(e2eDir));
    expect(hits, `use vi.stubEnv: ${hits.join(', ')}`).toEqual([]);
  });

  it('names the file and line of a planted assignment', () => {
    const planted: Source = { file: 'fixture.ts', text: "process.env.NODE_ENV = 'x';\n" };
    expect(envWrites([planted])).toEqual(['fixture.ts:1']);
    const later: Source = { file: 'later.ts', text: "const a = 1;\n\nprocess.env['NODE_ENV'] = 'x';\n" };
    expect(envWrites([later])).toEqual(['later.ts:3']);
    const removed: Source = { file: 'gone.ts', text: 'delete process.env.NODE_ENV;\n' };
    expect(envWrites([removed])).toEqual(['gone.ts:1']);
  });

  it('does not flag a comparison of process.env', () => {
    const text = [
      "if (process.env.NODE_ENV === 'x') {}",
      "if (process.env.NODE_ENV == 'x') {}",
      "if (process.env.NODE_ENV !== 'x') {}",
      "const define = { 'process.env.NODE_ENV': '\"production\"' };",
      'const childEnv = { ...process.env, NO_COLOR: "1" };',
    ].join('\n');
    expect(envWrites([{ file: 'fixture.ts', text }])).toEqual([]);
  });

  it('declares 30000 ms on the T20-A04 tests and the T25 describe', () => {
    const t20 = read('tests/e2e/t20-docs-examples.test.ts');
    const starts = [...t20.matchAll(/^ {2}it\(\s*'(T20-A04[^']*)'/gm)];
    const bundling = starts.filter((match, index) => {
      const end = starts[index + 1]?.index ?? t20.indexOf('\n  });\n', match.index) + 1;
      return /\bbundle\(/.test(t20.slice(match.index, end));
    });
    expect(bundling.map((match) => match[1])).toHaveLength(3);
    const missing = bundling
      .filter((match) => !TIMEOUT.test(callHeader(t20, match.index)))
      .map((match) => `t20 ${match[1]}`);

    const t25 = read('tests/e2e/t25-config-shapes.test.ts');
    const describeAt = t25.indexOf("describe('T25 config shapes across the four tools'");
    expect(describeAt).toBeGreaterThanOrEqual(0);
    if (!TIMEOUT.test(callHeader(t25, describeAt))) missing.push('t25 describe T25 config shapes');

    expect(missing, `no { timeout: 30_000 }: ${missing.join(' | ')}`).toEqual([]);
  });
});
