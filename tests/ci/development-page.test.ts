import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { proseLines, proseWords } from '../../scripts/docs/prose-words.mjs';

// docs/guide/setup/development.md: which tool runs a container in development, and what links the page. What a reader does
// with it is run by tests/direct/example.test.ts and tests/examples/development-tools.test.ts.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PAGE = 'docs/guide/setup/development.md';
const LINK = '](/guide/setup/development)';

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

/** The page, or '' while it does not exist, so a missing page fails on the assertion about its content. */
const page = (): string => (existsSync(path.join(root, PAGE)) ? read(PAGE) : '');

/** The prose of a text on one line: no fenced block, no include. */
const prose = (markdown: string): string => proseLines(markdown).map(({ text }) => text).join(' ').replace(/\s+/g, ' ');

/** The text between the H2 `## <name>` and the next H2, '' when the heading is missing. */
function sectionOf(markdown: string, name: string): string {
  const lines = markdown.split('\n');
  const start = lines.indexOf(`## ${name}`);
  if (start === -1) return '';
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  return lines.slice(start + 1, length === -1 ? undefined : start + 1 + length).join('\n');
}

const commandsOf = (markdown: string): string[] =>
  [...markdown.matchAll(/^```bash\n([\s\S]*?)^```$/gm)].flatMap((match) => (match[1] ?? '').split('\n').filter((line) => line !== ''));

const includesOf = (markdown: string): string[] => [...markdown.matchAll(/^<<< @\/\.\.\/(\S+)$/gm)].map((match) => match[1] ?? '');

/** The rows of the tables of a text, without the header and separator lines, link targets and backticks removed. */
function rowsOf(markdown: string): string[][] {
  const lines = proseLines(markdown).map(({ text }) => text.trim()).filter((text) => text.startsWith('|'));
  return lines
    .filter((line, index) => index > 0 && !/^\|[\s:|-]+\|$/.test(line))
    .map((line) => line.slice(1, -1).split('|').map((cell) => cell.replace(/\]\([^)]*\)/g, '').replace(/[[`]/g, '').trim()));
}

describe('the development tools page', () => {
  it('the sidebar, the public URLs, Installation and Compatibility link the page', async () => {
    const config = (await import('../../docs/.vitepress/config')) as unknown as { sidebar: Record<string, { text: string; items: { text: string; link: string }[] }[]> };
    const items = config.sidebar['/guide/']?.find((group) => group.text === 'Set up by toolchain')?.items ?? [];

    expect(items.slice(-2), 'the last two items of Set up by toolchain').toEqual([
      { text: 'Deno', link: '/guide/setup/deno' },
      { text: 'Development tools', link: '/guide/setup/development' },
    ]);
    expect(PUBLIC_URLS).toContain('/guide/setup/development');
    expect(read('docs/guide/installation.md'), 'installation.md').toContain(LINK);
    const row = read('docs/api/compatibility.md').split('\n').find((line) => line.startsWith('| Node.js without a build |')) ?? '';
    expect(row, 'the row Node.js without a build').toContain(LINK);
  });

  it('the table gives six tools and each unsupported one names a supported row', () => {
    const markdown = page();
    const opening = markdown.split(/^## /m)[0] ?? '';
    const rows = rowsOf(opening);

    expect(rows.map(([tool, supported]) => `${tool}: ${supported}`), 'the table above the first H2').toEqual([
      'Node without a build: yes',
      'tsup: yes',
      'Next.js with webpack: yes',
      'Next.js with Turbopack: no',
      'tsx: no',
      'ts-node: no',
    ]);
    expect(rowsOf(markdown), 'one table in the page').toEqual(rows);
    expect(rows.find(([tool]) => tool === 'Next.js with webpack')?.[2]).toContain('next dev --webpack');
    const supported = rows.filter(([, answer]) => answer === 'yes').map(([tool]) => tool ?? '');
    for (const [tool, , use] of rows.filter(([, answer]) => answer === 'no')) expect(supported, `what to use for ${tool}`).toContain(use);
  });

  it('the page quotes the missing plugin error within 400 words', () => {
    const thrown = /'(NeoSyringe: useInterface<T>\(\) called at runtime\.[^']*)'/.exec(read('packages/neosyringe/src/types.ts'))?.[1] ?? '';
    expect(thrown, 'types.ts holds the message').not.toBe('');
    const markdown = page();

    expect(markdown, 'the quoted error').toContain(`\n\`\`\`text\n${thrown}\n\`\`\`\n`);
    const section = prose(sectionOf(markdown, 'The build plugin is missing'));
    for (const tool of ['tsx', 'ts-node', 'Turbopack']) expect(section, tool).toContain(tool);
    expect(proseWords(markdown)).toBeLessThanOrEqual(400);
  });

  it('the Node section states the minimum, the commands and the limits', () => {
    const section = sectionOf(page(), 'Node without a build');
    const minimum = /needs Node (\d+\.\d+\.\d+)/.exec(read('packages/unplugin/README.md'))?.[1] ?? '22.18.0';

    expect(commandsOf(section)).toEqual([
      'node --import @djodjonx/neosyringe-plugin/register src/main.ts',
      'node --watch --import @djodjonx/neosyringe-plugin/register src/main.ts',
    ]);
    const said = prose(section);
    expect(said).toContain(`Node ${minimum} or newer`);
    expect(said, 'the extension limit').toContain('`Cannot find module`');
    expect(said, 'the alias limit').toContain('`Cannot find package`');
    expect(said, 'the syntax limit').toContain('`constructor(private x: X)`');
    expect(said).toContain('`allowImportingTsExtensions`');
    expect(includesOf(section)).toEqual(
      ['services/logger.ts', 'services/user.service.ts', 'container.ts', 'main.ts'].map((file) => `examples/setup/deno/src/${file}`),
    );
  });

  it('the tsup and Next sections include their configs and commands', () => {
    const markdown = page();
    const tsup = sectionOf(markdown, 'tsup');
    const next = sectionOf(markdown, 'Next.js with webpack');

    expect(includesOf(tsup)).toEqual(['examples/setup/tsup/tsup.config.ts']);
    expect(includesOf(next)).toEqual(['examples/setup/next/next.config.ts', 'examples/setup/next/postcss.config.mjs']);
    for (const file of [...includesOf(tsup), ...includesOf(next)]) expect(existsSync(path.join(root, file)), file).toBe(true);
    expect(markdown, 'a config is included, never copied').not.toContain('neoSyringePlugin.');
    expect(commandsOf(tsup)).toEqual(['npx tsup', 'node dist/main.js']);
    expect(commandsOf(next)).toEqual(['npm install -D @tailwindcss/postcss', 'npx next build --webpack', 'npx next dev --webpack']);
    expect(prose(next)).toContain('Turbopack is the default');
    expect(prose(next)).toContain('`tsconfig.json`');
  });

  it('the Next section installs the Tailwind PostCSS package of the starter', () => {
    const next = sectionOf(page(), 'Next.js with webpack');

    expect(commandsOf(next), 'the install command').toContain('npm install -D @tailwindcss/postcss');
    expect(includesOf(next), 'the PostCSS config').toContain('examples/setup/next/postcss.config.mjs');
    expect(read('examples/setup/next/postcss.config.mjs')).toBe('export default { plugins: { "@tailwindcss/postcss": {} } };\n');
    // Why, and for which project: the starter with Tailwind, not every project.
    expect(prose(next), 'the reason').toMatch(/starter with Tailwind [^.]*through Turbopack only/);
  });
});
