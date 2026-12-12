import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// #187 part 2: docs/index.md is a clean home page: a hero action on a real page, one code-group, 3 features
// without icon, no inline style, no emoji, no link to a redirect key.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EXAMPLE_FILES = ['services/logger.ts', 'services/user.service.ts', 'container.ts', 'main.ts'] as const;
const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Presentation}/u;

interface Page {
  frontmatter: { hero?: { actions?: { theme?: string; text?: string; link?: string }[] }; features?: { icon?: unknown; title?: string; details?: string }[] };
  body: string;
}

function page(): Page {
  const full = path.join(root, 'docs/index.md');
  const text = existsSync(full) ? readFileSync(full, 'utf8') : '';
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  return { frontmatter: match ? (parse(match[1] ?? '') ?? {}) : {}, body: match?.[2] ?? text };
}

/** The lines of a Markdown body outside fenced code blocks. */
function proseOnly(markdown: string): string[] {
  const kept: string[] = [];
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) fenced = !fenced;
    else if (!fenced) kept.push(line);
  }
  return kept;
}

/** The site path of an internal link target: no hash, no query, no `.html`, no trailing slash; `undefined` for an absolute URL. */
function sitePath(target: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return undefined;
  let value = target.split('#')[0]?.split('?')[0] ?? '';
  if (!value.startsWith('/')) value = `/${value.replace(/^\.\//, '')}`;
  value = value.replace(/\.html$/, '');
  return value.length > 1 ? value.replace(/\/$/, '') : value;
}

describe('home page (#187)', () => {
  it('the Get started action links /guide/quick-start', () => {
    const actions = page().frontmatter.hero?.actions ?? [];
    const brand = actions.find((action) => action.theme === 'brand');
    expect(brand?.text).toBe('Get started');
    expect(brand?.link).toBe('/guide/quick-start');
    const alt = actions.find((action) => action.theme === 'alt');
    expect(alt?.link).toBe('https://github.com/djodjonx/neosyringe');
  });

  it('the first-run files sit in one code-group of 4 fences', () => {
    const { body } = page();
    const groups = [...body.matchAll(/^::: code-group\n([\s\S]*?)^:::\s*$/gm)];
    expect(groups.length).toBe(1);
    const fences = [...(groups[0]?.[1] ?? '').matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map((match) => match[1] ?? '');
    expect(fences.map((fence) => fence.split('\n')[0])).toEqual(EXAMPLE_FILES.map((file) => `// ${file}`));
  });

  it('3 features without icon', () => {
    const features = page().frontmatter.features ?? [];
    expect(features.length).toBe(3);
    expect(features.filter((feature) => 'icon' in feature)).toEqual([]);
    expect(features.some((feature) => feature.details?.includes('same analysis as the build'))).toBe(true);
  });

  it('no style tag and no style attribute', () => {
    const text = readFileSync(path.join(root, 'docs/index.md'), 'utf8');
    expect(text.match(/<style[\s>]/gi) ?? []).toEqual([]);
    expect(text.match(/\sstyle\s*=/gi) ?? []).toEqual([]);
  });

  it('no emoji in headings, features or list items', () => {
    const { frontmatter, body } = page();
    const features = (frontmatter.features ?? []).flatMap((feature) => [String(feature.icon ?? ''), feature.title ?? '', feature.details ?? '']);
    const lines = proseOnly(body).filter((line) => /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s)/.test(line));
    expect([...features, ...lines].filter((text) => EMOJI.test(text))).toEqual([]);
  });

  it('no link to a REDIRECTS key', () => {
    const { frontmatter, body } = page();
    const targets = [
      ...(frontmatter.hero?.actions ?? []).map((action) => action.link ?? ''),
      ...proseOnly(body).flatMap((line) => [...line.matchAll(/\]\(([^)\s]+)/g)].map((match) => match[1] ?? '')),
      ...proseOnly(body).flatMap((line) => [...line.matchAll(/href="([^"]+)"/g)].map((match) => match[1] ?? '')),
    ];
    const keys = new Set(Object.keys(REDIRECTS));
    expect(targets.filter((target) => { const site = sitePath(target); return site !== undefined && keys.has(site); })).toEqual([]);
  });

  // A guard, green on the base: the page was 128 words there.
  it('docs/index.md holds at most 150 prose words', () => {
    expect(proseWords(readFileSync(path.join(root, 'docs/index.md'), 'utf8'))).toBeLessThanOrEqual(150);
  });
});
