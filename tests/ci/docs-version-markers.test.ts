import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// neosyringe: dossier-test
// B10 (topic 08): the stable guide and API pages say which parts describe an API that is on main and not in the npm
// versions. A line that names one is covered by a Badge on its own line (a bullet, a table row, a sentence), on the line just
// before the code block it sits in, or on a heading above it. The terms are the spellings of those APIs (a stable word such as
// `dispose`, or "observation" in plain prose, is not one). The Badge is also earned: a Badge on a heading needs a heading that
// names a main-only API, and a Badge on a line needs a line that names one, so a section that describes the published API is
// never badged because one of its lines names a new one. Two kinds of heading are listed apart, from the published docs
// (`git show neosyringe-plugin-v0.6.1:<page>`, commit 3f56936, the latest tag of every package): the pages that do not exist
// there, and the sections of the other pages that do not exist there under that title and describe only new behaviour.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BADGE = '<Badge type="tip" text="main only" />';
const PAGES = ['docs/guide', 'docs/api', 'docs/tools', 'docs/recipes'];
/** The upgrading guide is about the change itself: it names every new API next to the old behaviour. */
const EXEMPT = ['docs/guide/upgrading.md'];

/** The pages that are not in the published docs (checked with `git cat-file -e 3f56936:<page>`): their headings carry the Badge whatever the title. */
const NEW_PAGES = [
  'docs/guide/aliases.md',
  'docs/guide/observability.md',
  'docs/guide/profiles.md',
  // #182: Scopes, Container lifecycle and Testing took the main-only text of states-and-ownership.md and async-factories.md.
  'docs/guide/scopes.md',
  'docs/guide/container-states.md',
  'docs/guide/testing.md',
  // #184: the Recipes pages describe what the examples run on main.
  'docs/recipes/node-http.md',
  'docs/recipes/nestjs.md',
  'docs/recipes/nuxt.md',
];

/** Headings of pages that exist in the published docs, absent from them under this title, whose section describes only new behaviour. */
const NEW_SECTIONS: Record<string, readonly string[]> = {
  // #182: the sections of async-factories.md and states-and-ownership.md that moved to the API pages keep their Badge.
  'docs/api/configuration.md': [
    'runtime',
    'initialization',
    'dependencies',
    'Starting async services at the same time',
    'When a concurrent initialization fails',
  ],
  // Part 2 of the API reference (#185): the `Plugin options` section of configuration.md is the page plugin-options.md; its Badge sits on the one option that is on main only.
  'docs/api/plugin-options.md': ['`observation`'],
  // Part 3 of the API reference (#185): one H2 per code. The Badge sits on the entries that match MAIN_ONLY, and on `Other limits` and `Failures with no code of their own`.
  'docs/api/errors.md': [
    'Other limits',
    'Failures with no code of their own',
    'NEO_CONFIG_UNSUPPORTED',
    'NEO_CONTAINER_BUSY',
    'NEO_CONTAINER_FAILED',
    'NEO_DUPLICATE_PROVIDER',
    'NEO_INIT_OPTIONS_CONFLICT',
    'NEO_OVERRIDE_ALIAS_UNSUPPORTED',
    'NEO_OVERRIDE_DUPLICATE',
    'NEO_OVERRIDE_INVALID',
    'NEO_OVERRIDE_MULTI_UNSUPPORTED',
    'NEO_SCOPE_INPUTS_INVALID',
    'NEO_SCOPE_INPUTS_UNBOUND',
    'NEO_SCOPE_INPUT_DUPLICATE',
    'NEO_SCOPE_INPUT_MISSING',
    'NEO_SCOPE_INPUT_UNKNOWN',
    'NEO_SCOPE_PARENT_DESTROYED',
    'NEO_TEST_API_DISABLED',
    'NEO_TOKEN_UNSUPPORTED',
    'NEO_TYPESCRIPT_UNSUPPORTED',
    'NEO_UNDECLARED_FACTORY_DEP',
    'NEO_UNKNOWN_CONTAINER',
  ],
  'docs/api/types.md': ['Alias', 'Observation events and the state snapshot', 'What the build checks in a factory'],
  // The sections of the container types moved from types.md to container.md and keep their Badge.
  'docs/api/container.md': ['Cancelling an initialization', 'What happens', 'A deadline is yours', 'Sync containers', 'Standard protocols', 'The test API'],
  'docs/tools/cli.md': ['`doctor` — check the environment'],
  'docs/guide/disposable.md': ['`await using`'],
  'docs/guide/how-it-works.md': ['Scope inputs'],
  'docs/guide/factories.md': ['Factory with Dependencies'],
  'docs/guide/resolving.md': ['Where the build checks `resolve`'],
};

/** The legend of the Badge: one section of one page reachable from the sidebar. Its Badge shows the marker and names no API. */
const LEGEND = { file: 'docs/recipes/production.md', heading: 'Version markers' } as const;

const MAIN_ONLY: readonly RegExp[] = [
  /\bresolveMany\b/,
  /\boverrideMany\b/,
  /\bscopeInputs\b/,
  /createScope\(\s*\{\s*values/,
  /\buseExisting\b/,
  /\binitialize\(\s*\{/,
  /\bobservation\s*:/,
  /\bobserve\(/,
  /\bstateSnapshot\b/,
  /\bobservationChannel\b/,
  /concurrency\s*:\s*\w/,
  /\basyncDispose\b/,
  /neosyringe-check doctor/,
  /neosyringe-ui\/serialize/,
  /\bBoundContainer\b|\bContainerTemplate\b/,
  /\bAbortSignalLike\b/,
];

function names(text: string): boolean {
  return MAIN_ONLY.some((term) => term.test(text));
}

/**
 * The sections that hold a line naming a main-only API with no Badge to cover it, as `line <heading line>: <title>`.
 * Covered: a Badge on a heading above, on the line itself, or, inside a code block, on the line before the block or on
 * the block's opening line.
 */
function unbadged(markdown: string): string[] {
  const missing: string[] = [];
  const open: { level: number; badged: boolean }[] = [];
  let section = { line: 1, title: '' };
  let flagged = false;
  let fence: { covered: boolean } | undefined;
  let previous = '';
  markdown.split('\n').forEach((line, index) => {
    const opens = line.startsWith('```');
    if (opens && fence === undefined) {
      fence = { covered: line.includes(BADGE) || previous.includes(BADGE) };
    } else if (opens) {
      fence = undefined;
    }
    const heading = fence !== undefined || opens ? null : /^(#{1,6}) (.*)$/.exec(line);
    if (heading) {
      const level = (heading[1] ?? '').length;
      while (open.length > 0 && (open[open.length - 1]?.level ?? 0) >= level) open.pop();
      open.push({ level, badged: (heading[2] ?? '').includes(BADGE) });
      section = { line: index + 1, title: heading[2] ?? '' };
      flagged = false;
    } else if (!flagged && names(line)) {
      const covered = open.some((entry) => entry.badged) || line.includes(BADGE) || fence?.covered === true;
      if (!covered) {
        flagged = true;
        missing.push(`line ${section.line}: ${section.title === '' ? '(before the first heading)' : section.title}`);
      }
    }
    if (line.trim() !== '') previous = line;
  });
  return missing;
}

/** The Badges of a page that sit on a heading or a line that names no main-only API, and are not on a listed new page or section. */
function unearned(file: string, markdown: string): string[] {
  const problems: string[] = [];
  let fenced = false;
  let title = '';
  markdown.split('\n').forEach((line, index) => {
    if (line.startsWith('```')) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6} (.*)$/.exec(line);
    if (heading) title = (heading[1] ?? '').trim();
    if (fenced || !line.includes(BADGE)) return;
    if (!heading && file === LEGEND.file && title === LEGEND.heading) return;
    const bare = line.replace(BADGE, '').trim();
    if (heading) {
      const bareTitle = (heading[1] ?? '').replace(BADGE, '').trim();
      if (names(bareTitle) || NEW_PAGES.includes(file) || (NEW_SECTIONS[file] ?? []).includes(bareTitle)) return;
      problems.push(`${file}:${index + 1} heading "${bareTitle}" names no main-only API`);
    } else if (!names(bare)) {
      problems.push(`${file}:${index + 1} the line names no main-only API`);
    }
  });
  return problems;
}

function pageFiles(): string[] {
  return PAGES.flatMap((dir) =>
    readdirSync(path.join(root, dir))
      .filter((name) => name.endsWith('.md'))
      .map((name) => `${dir}/${name}`))
    .filter((file) => !EXEMPT.includes(file))
    .sort();
}

describe('B10 version markers in the stable docs', () => {
  it('B10 every section naming a main-only API carries a Badge', () => {
    const files = pageFiles();
    expect(files.length).toBeGreaterThan(20);
    const problems: string[] = [];
    for (const file of files) {
      for (const missing of unbadged(readFileSync(path.join(root, file), 'utf8'))) problems.push(`${file} ${missing}`);
    }
    expect(problems).toEqual([]);
  });

  it('B10 a line is flagged when it names a main-only API and nothing covers it', () => {
    const page = [
      '# Page',
      'Plain text about observation as a word, `dispose()` and `resolve(token)`.',
      '## Stable',
      'Nothing new here.',
      '## New <Badge type="tip" text="main only" />',
      'Call `container.resolveMany([A, B])`.',
      '### Deeper',
      'Also `overrideMany`.',
      '## Not marked',
      'Use `useExisting` here.',
      '```ts',
      '## not a heading',
      '```',
    ].join('\n');
    expect(unbadged(page)).toEqual(['line 9: Not marked']);
    expect(unbadged('Call `resolveMany`.\n# Title')).toEqual(['line 1: (before the first heading)']);
    expect(unbadged(page.replace('## Not marked', `## Not marked ${BADGE}`))).toEqual([]);
  });

  it('B10 a Badge on the line covers that line, and on the line before a code block covers the block, and nothing else', () => {
    const covered = [
      '# Page',
      `A row naming \`useExisting\` ${BADGE}`,
      `| \`resolveMany\` | ${BADGE} |`,
      `Then this block ${BADGE}:`,
      '```ts',
      'container.resolveMany([A]);',
      '```',
    ].join('\n');
    expect(unbadged(covered)).toEqual([]);
    const other = ['# Page', `A sentence ${BADGE}`, 'A second line naming `useExisting`.'].join('\n');
    expect(unbadged(other)).toEqual(['line 1: Page']);
    const block = ['# Page', 'A stable sentence.', '```ts', 'container.resolveMany([A]);', '```'].join('\n');
    expect(unbadged(block)).toEqual(['line 1: Page']);
    // The published `Container` section keeps its heading unbadged: only its main-only subsection carries the Badge.
    const split = ['## Container', 'Resolves services.', `### Methods on main, with \`resolveMany\` ${BADGE}`, 'Call `resolveMany`.'].join('\n');
    expect(unbadged(split)).toEqual([]);
    expect(unbadged(split.replace(` ${BADGE}`, ''))).toEqual(['line 3: Methods on main, with `resolveMany`']);
  });

  it('B10 a Badge on a heading or a line that names no main-only API is refused, a listed new page or section is not', () => {
    const page = [
      '# Page',
      `## Overview ${BADGE}`,
      `## Methods with \`resolveMany\` ${BADGE}`,
      `A stable sentence ${BADGE}`,
      `A line with \`useExisting\` ${BADGE}`,
    ].join('\n');
    expect(unearned('docs/guide/x.md', page)).toEqual([
      'docs/guide/x.md:2 heading "Overview" names no main-only API',
      'docs/guide/x.md:4 the line names no main-only API',
    ]);
    expect(unearned('docs/guide/aliases.md', page)).toEqual(['docs/guide/aliases.md:4 the line names no main-only API']);
    expect(unearned('docs/tools/cli.md', `## \`doctor\` — check the environment ${BADGE}`)).toEqual([]);
    expect(unearned('docs/tools/cli.md', `## Another heading ${BADGE}`)).toEqual(['docs/tools/cli.md:1 heading "Another heading" names no main-only API']);
    expect(unearned('docs/guide/x.md', ['```ts', `// ${BADGE}`, '```'].join('\n'))).toEqual([]);
    // The legend section is exempt, and only that section of that page.
    const legend = [`## ${LEGEND.heading}`, `${BADGE} marks a part that is on main only.`, '## Next', `A stable sentence ${BADGE}`].join('\n');
    expect(unearned(LEGEND.file, legend)).toEqual([`${LEGEND.file}:4 the line names no main-only API`]);
    expect(unearned('docs/guide/x.md', legend)).toEqual([
      'docs/guide/x.md:2 the line names no main-only API',
      'docs/guide/x.md:4 the line names no main-only API',
    ]);
  });

  it('B10 every Badge of the stable docs sits on a heading or a line that names a main-only API, or on a listed new page or section', () => {
    const problems: string[] = [];
    for (const file of pageFiles()) problems.push(...unearned(file, readFileSync(path.join(root, file), 'utf8')));
    expect(problems).toEqual([]);
  });

  it('B10 the listed new pages and sections exist and carry the Badge', () => {
    const files = pageFiles();
    for (const page of NEW_PAGES) expect(files, page).toContain(page);
    for (const [file, titles] of Object.entries(NEW_SECTIONS)) {
      const lines = readFileSync(path.join(root, file), 'utf8').split('\n');
      for (const title of titles) {
        expect(lines.some((line) => new RegExp(`^#{1,6} ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ${BADGE}$`).test(line)), `${file}: ${title}`).toBe(true);
      }
    }
  });

  it('B10 the receiver section of resolving is listed and carries the Badge', () => {
    const title = 'Where the build checks `resolve`';
    const lines = readFileSync(path.join(root, 'docs/guide/resolving.md'), 'utf8').split('\n');

    expect(NEW_SECTIONS['docs/guide/resolving.md']).toContain(title);
    expect(lines).toContain(`## ${title} ${BADGE}`);
  });

  it('B10 the terms name the main-only spellings and leave the stable words alone', () => {
    const flagged = [
      'container.resolveMany([A])', 'await c.overrideMany([])', 'scopeInputs: [A]', 'createScope({ values: [] })',
      '{ token: A, useExisting: B }', 'await c.initialize({ signal })', 'observation: true', 'container.observe(sink)',
      'stateSnapshot()', 'initialization: { concurrency: 4 }', '[Symbol.asyncDispose]()', 'neosyringe-check doctor',
      "from '@djodjonx/neosyringe-ui/serialize'",
    ];
    const stable = [
      'observation as a plain word', 'dispose() is called once', 'container.resolve(A)', 'concurrency of requests',
      'initialize() waits for async services', 'createScope()', 'serializeGraph() strips AST references',
    ];
    for (const text of flagged) expect(unbadged(`# T\n${text}\n`), text).toHaveLength(1);
    for (const text of stable) expect(unbadged(`# T\n${text}\n`), text).toHaveLength(0);
  });

  it('B10 the badge has one spelling in the docs', () => {
    const problems: string[] = [];
    for (const file of pageFiles()) {
      readFileSync(path.join(root, file), 'utf8').split('\n').forEach((line, index) => {
        for (const found of line.matchAll(/<Badge\b[^>]*>/g)) {
          if (found[0] !== BADGE) problems.push(`${file}:${index + 1} ${found[0]}`);
        }
      });
    }
    expect(problems).toEqual([]);
  });

  it('#107 the badge legend is on one sidebar page and the production support page is in the sidebar', () => {
    const sidebar = readFileSync(path.join(root, 'docs/.vitepress/config.ts'), 'utf8');
    const legends = pageFiles().filter((file) => {
      const text = readFileSync(path.join(root, file), 'utf8');
      const start = text.indexOf(`\n## ${LEGEND.heading}\n`);
      if (start === -1) return false;
      const section = text.slice(start + 1).split(/\n#{1,2} /)[0] ?? '';
      return section.includes(BADGE);
    });

    expect(legends).toEqual([LEGEND.file]);
    expect(sidebar).toContain(`link: '/${LEGEND.file.replace(/^docs\//, '').replace(/\.md$/, '')}'`);
    expect(sidebar).toContain("link: '/recipes/production'");
  });

  it('B10 the pages that cite a Badge are inside the docs tree that the site builds', () => {
    expect(existsSync(path.join(root, 'docs/.vitepress/config.ts'))).toBe(true);
    expect(pageFiles()).toContain('docs/guide/aliases.md');
    expect(pageFiles()).not.toContain('docs/guide/upgrading.md');
    expect(existsSync(path.join(root, 'docs/guide/upgrading.md'))).toBe(true);
    expect(existsSync(path.join(root, 'docs/guide/migration.md'))).toBe(false);
  });
});
