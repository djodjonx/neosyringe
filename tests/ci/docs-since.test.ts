import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPackageVersions } from '../../docs/.vitepress/package-versions.data';
import { checkSince } from '../../scripts/docs/check-since.mjs';

// #186 part 2: a `**Since:**` line has one form, sits only in `docs/api/`, names a package that exists and a version the package has reached.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NEO = '@djodjonx/neosyringe';
const packages = [{ name: NEO, version: '0.4.0' }];
const roots: string[] = [];

/** A docs root holding the given pages, `{ 'api/x.md': text }`. Removed after the test. */
function docs(pages: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'docs-since-'));
  roots.push(dir);
  for (const [file, content] of Object.entries(pages)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const api = (...lines: string[]) => ({ 'api/x.md': `# X\n\n## A\n\n${lines.join('\n')}\n` });

describe('the Since lines of the docs', () => {
  it('the real docs hold only valid Since lines', () => {
    const result = checkSince(path.join(root, 'docs'), loadPackageVersions());
    expect(result.scanned, 'the walk reads the pages').toBeGreaterThan(30);
    expect(result.problems).toEqual([]);
    const dir = docs({
      'a.md': '# A\n',
      'api/b.md': '# B\n',
      'b.txt': 'not a page',
      '.vitepress/dist/c.md': '- **Since:** unreleased\n',
      '.vitepress/cache/d.md': '- **Since:** unreleased\n',
      'node_modules/e/f.md': '- **Since:** unreleased\n',
    });
    expect(checkSince(dir, packages)).toEqual({ scanned: 2, problems: [] });
  });

  it('a Since line of another form is refused as format, with path and line', () => {
    const result = checkSince(docs(api('Text.', '', '**Since:** v0.5')), packages);
    expect(result.problems).toEqual(['api/x.md:7 format']);
    const forms = ['  - **Since:** unreleased', '- **Since:** Unreleased', `- **Since:** \`${NEO}\` 0.4`, `- **Since:** ${NEO} 0.4.0`, `* **Since:** unreleased`];
    for (const form of forms) {
      expect(checkSince(docs(api(form)), packages).problems, form).toEqual(['api/x.md:5 format']);
    }
  });

  it('a package absent from packages is refused as unknown package', () => {
    const result = checkSince(docs(api('- **Since:** `@djodjonx/ghost` 0.1.0')), packages);
    expect(result.problems).toEqual(['api/x.md:5 unknown package']);
  });

  it('versions compare as numbers, equal and lower pass, a patch or minor above fails naming both', () => {
    for (const version of ['0.4.0', '0.3.9', '0.0.1']) {
      expect(checkSince(docs(api(`- **Since:** \`${NEO}\` ${version}`)), packages).problems, version).toEqual([]);
    }
    for (const version of ['0.4.1', '0.10.0', '1.0.0']) {
      const { problems } = checkSince(docs(api(`- **Since:** \`${NEO}\` ${version}`)), packages);
      expect(problems, version).toHaveLength(1);
      const [problem = ''] = problems;
      expect(problem, version).toMatch(/^api\/x\.md:5 version above /);
      expect(problem, version).toContain(`${NEO} 0.4.0`);
      expect(problem, version).toContain(version);
    }
  });

  it('a Since line outside docs/api is refused as marker in guide only', () => {
    const lines = ['- **Since:** unreleased', `- **Since:** \`${NEO}\` 9.9.9`, '**Since:** v0.5'];
    for (const line of lines) {
      const result = checkSince(docs({ 'guide/x.md': `# X\n\n${line}\n` }), packages);
      expect(result.problems, line).toEqual(['guide/x.md:3 marker in guide']);
    }
  });

  it('two Since lines in one entry are refused, two entries pass', () => {
    const unreleased = '- **Since:** unreleased';
    const two = checkSince(docs({ 'api/x.md': `# X\n\n## A\n\n${unreleased}\n\n#### Deep\n\n${unreleased}\n` }), packages);
    expect(two.problems).toEqual(['api/x.md:9 duplicate in entry']);
    const before = checkSince(docs({ 'api/x.md': `${unreleased}\n\n# X\n\n${unreleased}\n\n## A\n\n${unreleased}\n` }), packages);
    expect(before.problems).toEqual(['api/x.md:5 duplicate in entry']);
    const split = checkSince(docs({ 'api/x.md': `# X\n\n## A\n\n${unreleased}\n\n### B\n\n${unreleased}\n\n## C\n\n${unreleased}\n` }), packages);
    expect(split.problems).toEqual([]);
    const pages = checkSince(docs({ 'api/x.md': `## A\n\n${unreleased}\n`, 'api/y.md': `## A\n\n${unreleased}\n` }), packages);
    expect(pages.problems).toEqual([]);
  });

  it('unreleased and a valid line pass, a line in a fence is ignored', () => {
    const valid = checkSince(docs(api('- **Since:** unreleased', '', '### B', '', `- **Since:** \`${NEO}\` 0.4.0`)), packages);
    expect(valid.scanned).toBe(1);
    expect(valid.problems).toEqual([]);
    const fenced = checkSince(docs({
      'api/x.md': '## A\n\n```md\n**Since:** v0.5\n- **Since:** unreleased\n```\n\n~~~md\n**Since:** v0.6\n~~~\n\n- **Since:** unreleased\n',
      'guide/y.md': '# Y\n\n```md\n- **Since:** unreleased\n```\n',
    }), packages);
    expect(fenced.scanned).toBe(2);
    expect(fenced.problems).toEqual([]);
  });
});

describe('the Since policy', () => {
  it('RELEASE.md states the Since policy and no longer names the main only badges', () => {
    const release = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
    const start = release.indexOf('## 3. ');
    const section = release.slice(start, release.indexOf('\n## 4. ', start));
    expect(start, 'section 3 exists').toBeGreaterThan(-1);
    expect(section).toContain('- **Since:** unreleased');
    expect(section).toMatch(/mainteneur[^.]*\bunreleased\b|\bunreleased\b[^.]*mainteneur/);
    expect(release).not.toMatch(/main only/i);
  });
});
