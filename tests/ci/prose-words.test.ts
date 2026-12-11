import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(repo, 'scripts/docs/prose-words.mjs');

const FIVE_WORDS = [
  '---',
  'title: one two three four five six',
  '---',
  'Five words in this page.',
  '```ts',
  'const a = one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen',
  '```',
  '<<< @/../examples/a.ts',
  '',
].join('\n');

const TABLE = ['| A | B | C |', '| --- | --- | --- |', '| d | e | f |', ''].join('\n');

let dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

function tempPage(text: string, name = 'page.md'): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'prose-words-'));
  dirs.push(dir);
  const file = path.join(dir, name);
  writeFileSync(file, text);
  return file;
}

function run(...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], { cwd: repo, encoding: 'utf8' });
}

describe('prose-words counter', () => {
  it('proseWords counts the fixture pages', () => {
    expect(proseWords(FIVE_WORDS)).toBe(5);
    expect(proseWords(TABLE)).toBe(6);
    expect(proseWords('|a|b|c|\n|-|-|-|\n|d|e|f|\n')).toBe(6);
    expect(proseWords('')).toBe(0);
    expect(proseWords('~~~\nignored words here\n~~~\nkept\n')).toBe(1);
    expect(proseWords('````md\n```\nignored\n```\n````\ntwo words\n')).toBe(2);
    expect(proseWords('Text <Badge type="tip" text="main only" /> more\n')).toBe(2);
    expect(proseWords('::: tip Read this first\nBody text.\n:::\n')).toBe(5);
  });

  it('CLI exit codes, stderr and --json shape', () => {
    const page = tempPage(FIVE_WORDS);

    const ok = run(page);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toBe(`5\t${page}\n5\ttotal\n`);

    const atMax = run('--max', '5', page);
    expect(atMax.status).toBe(0);

    const over = run('--max', '4', page);
    expect(over.status).toBe(1);
    expect(over.stderr).toContain(page);
    expect(over.stderr).toContain('5\t');

    expect(run('--json', page).stdout).toBe(`${JSON.stringify({ files: [{ path: page, words: 5 }], total: 5 })}\n`);

    expect(run().status).toBe(2);
    expect(run(path.join(path.dirname(page), 'missing.md')).status).toBe(2);
    expect(run('--max').status).toBe(2);
    expect(run('--max', 'many', page).status).toBe(2);
    expect(run('--max', '4.5', page).status).toBe(2);
  });

  it('CLI prints 31 file lines and a total for the real pages', () => {
    const result = run('docs/guide', 'docs/api', 'docs/index.md');
    expect(result.status).toBe(0);
    const lines = result.stdout.trimEnd().split('\n');
    const files = lines.slice(0, -1).map((line) => line.split('\t'));
    expect(files).toHaveLength(31);
    expect(files.every(([count, file]) => /^\d+$/.test(count!) && file!.endsWith('.md'))).toBe(true);
    const total = lines.at(-1)!.split('\t');
    expect(total[1]).toBe('total');
    expect(Number(total[0])).toBe(files.reduce((sum, [count]) => sum + Number(count), 0));
    expect(Number(total[0])).toBeGreaterThan(20000);
  });
});
