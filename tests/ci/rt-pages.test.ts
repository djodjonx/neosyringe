import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { SUPPORTED_TYPESCRIPT } from '../../packages/core/src/typescriptSupport';
import { proseLines, proseWords } from '../../scripts/docs/prose-words.mjs';

// The setup pages of the two runtimes, docs/guide/setup/{bun,deno}.md, and what links them. What a reader does with a page is
// run by tests/bun and tests/direct. A version is read from the file that sets it.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNTIMES = ['bun', 'deno'] as const;
type Runtime = (typeof RUNTIMES)[number];
const NAMES: Record<Runtime, string> = { bun: 'Bun', deno: 'Deno' };

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

/** The page, or '' while it does not exist, so a missing page fails on the assertion about its content. */
function page(runtime: Runtime): string {
  const file = path.join(root, `docs/guide/setup/${runtime}.md`);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

/** The paragraphs of the prose of a text, each one on one line. */
function paragraphs(markdown: string): string[] {
  return proseLines(markdown)
    .map(({ text }) => text)
    .join('\n')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim());
}

const prose = (runtime: Runtime): string => paragraphs(page(runtime)).join(' ');

/** The text between the H2 `## <name>` and the next H2, '' when the heading is missing. */
function sectionOf(markdown: string, name: string): string {
  const lines = markdown.split('\n');
  const start = lines.indexOf(`## ${name}`);
  if (start === -1) return '';
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  return lines.slice(start + 1, length === -1 ? undefined : start + 1 + length).join('\n');
}

/** The lines of the `bash` blocks of a text. */
function commandsOf(markdown: string): string[] {
  return [...markdown.matchAll(/^```bash\n([\s\S]*?)^```$/gm)].flatMap((match) => (match[1] ?? '').split('\n').filter((line) => line !== ''));
}

/** The opening line of each fenced block of a text. */
function fencesOf(markdown: string): string[] {
  const opened: string[] = [];
  let open = false;
  for (const line of markdown.split('\n')) {
    if (!/^\s*(`{3,}|~{3,})/.test(line)) continue;
    if (!open) opened.push(line);
    open = !open;
  }
  return opened;
}

/** The files the `<<<` lines of a text include, from the root of the repository. */
function includedBy(markdown: string): string[] {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('<<<'))
    .map((line) => path.posix.join('docs', line.slice(3).trim().replace(/^@\//, '')));
}

/** The files of `examples/setup/<runtime>/`, without what a run leaves in it. */
function exampleFiles(runtime: Runtime): string[] {
  const directory = `examples/setup/${runtime}`;
  return readdirSync(path.join(root, directory), { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !file.split('/').some((part) => part === 'node_modules' || part === 'dist'))
    .filter((file) => statSync(path.join(root, directory, file)).isFile())
    .map((file) => `${directory}/${file}`);
}

/** The first group of `pattern` in `file`: a version the page must state. */
function versionIn(file: string, pattern: RegExp): string {
  const found = pattern.exec(read(file))?.[1];
  expect(found, `${file} holds ${String(pattern)}`).toBeDefined();
  return found ?? '';
}

const preloadMinimum = (): string => versionIn('packages/unplugin/src/bunPreload.ts', /needs Bun (\d+\.\d+\.\d+) or newer/);
const buildMinimum = (): string => versionIn('packages/unplugin/src/bunPreload.ts', /Bun\.build works from (\d+\.\d+\.\d+)/);
const denoMinimum = (): string => versionIn('packages/unplugin/src/register.ts', /const DENO_MINIMUM = '([\d.]+)'/);
const watchMinimum = (): string => versionIn('packages/unplugin/README.md', /`deno run --watch` loads the entry from Deno (\d+\.\d+\.\d+)/);

describe('runtime setup pages', () => {
  it('sidebar', async () => {
    const config = (await import('../../docs/.vitepress/config')) as unknown as { sidebar: Record<string, { text: string; items: { text: string; link: string }[] }[]> };
    const group = config.sidebar['/guide/']?.find((one) => one.text === 'Set up by toolchain');

    expect(group?.items).toEqual(expect.arrayContaining(RUNTIMES.map((runtime) => ({ text: NAMES[runtime], link: `/guide/setup/${runtime}` }))));
  });

  it('versions', () => {
    // Bun and Deno take the range without its TypeScript 7 part.
    const range = SUPPORTED_TYPESCRIPT.split(' || ').filter((part) => !part.startsWith('~7.')).join(' || ');

    expect(prose('bun')).toContain(`Bun ${preloadMinimum()} or newer`);
    expect(prose('deno')).toContain(`Deno ${denoMinimum()} or newer`);
    for (const runtime of RUNTIMES) expect(prose(runtime), runtime).toContain(`TypeScript \`${range}\``);
    expect(prose('bun')).toContain(`From Bun ${buildMinimum()} to before ${preloadMinimum()}, only the build works, without \`bunfig.toml\``);
  });

  it('setups', () => {
    const bun = JSON.parse(read('examples/setup/bun/package.json')) as { devDependencies: { typescript: string } };
    const deno = JSON.parse(read('examples/setup/deno/deno.json')) as { imports: { typescript: string } };
    const pins: Record<Runtime, string> = { bun: `"typescript@${bun.devDependencies.typescript}"`, deno: `"${deno.imports.typescript}"` };
    const scripts: Record<Runtime, string> = { bun: 'bun run', deno: 'deno task' };

    for (const runtime of RUNTIMES) {
      const markdown = page(runtime);
      const commands = (section: string): string[] => commandsOf(sectionOf(markdown, section));
      const headings = proseLines(markdown).filter(({ text }) => text.startsWith('## ')).map(({ text }) => text.slice(3));

      expect(headings.slice(0, 5), runtime).toEqual(['Install', 'Container', 'Build', 'Run directly', 'Test']);
      expect(commands('Install').join('\n'), `${runtime}: Install pins TypeScript`).toContain(pins[runtime]);
      expect(includedBy(sectionOf(markdown, 'Container')), `${runtime}: Container`).toContain(`examples/setup/${runtime}/src/container.ts`);
      expect(commands('Build'), `${runtime}: Build`).toEqual([`${scripts[runtime]} build`, `${scripts[runtime]} start`]);
      expect(commands('Run directly'), `${runtime}: Run directly`).toEqual([`${scripts[runtime]} dev`]);
      expect(paragraphs(sectionOf(markdown, 'Run directly')).join(' '), `${runtime}: Run directly`).toContain('for development. In production, use the build.');
      expect(commands('Test'), `${runtime}: Test`).toEqual([`${scripts[runtime]} test`]);
    }
  });

  it('Deno limits', () => {
    expect(prose('deno')).toContain('`deno bundle` takes no plugin: build with esbuild.');
    expect(prose('deno')).toContain(`\`--watch\` needs Deno ${watchMinimum()} or newer.`);
    expect(prose('deno')).toContain('A container file with JSX or decorators does not run directly.');
  });

  it('the Deno example is configured by deno.json alone', () => {
    const config = JSON.parse(read('examples/setup/deno/deno.json')) as { compilerOptions?: unknown; tasks: Record<string, string> };

    expect(exampleFiles('deno')).not.toContain('examples/setup/deno/tsconfig.json');
    expect(config.compilerOptions).toBeUndefined();
    for (const task of ['dev', 'test']) expect(config.tasks[task], task).toMatch(/ --allow-run=deno( |$)/);
  });

  it('the Deno page takes its compiler options from deno.json', () => {
    expect(includedBy(page('deno'))).not.toContain('examples/setup/deno/tsconfig.json');
    expect(prose('deno')).toContain('The plugin reads your compiler options from `deno.json`.');
    expect(prose('deno')).toContain('`--allow-run=deno` lets the plugin read your imports with `deno info`.');
  });

  it('the build of an npm package needs nodeModulesDir', () => {
    expect(prose('deno')).toContain('To bundle an npm package, set `"nodeModulesDir": "auto"` in `deno.json` and run `deno install` again, or `deno task build` fails with `Could not resolve`.');
  });

  it('the Deno page says what a linked deno needs', () => {
    expect(paragraphs(sectionOf(page('deno'), 'Limits')).join(' ')).toContain('When `deno` is a link, put the path that the error gives in `--allow-run=`.');
  });

  it('watch limit', () => {
    expect(prose('bun')).toContain('Under `--watch` and `--hot`, a change in a file that holds a container does not reload: restart by hand.');
    expect(prose('bun')).toContain('A change in another file does.');
    expect(prose('bun')).toContain('`bun build` takes no plugin');
  });

  it('PRODUCT', () => {
    const product = read('PRODUCT.md');
    const toolchains = product.split('\n').find((line) => line.startsWith('- Supported toolchains:')) ?? '';

    for (const runtime of RUNTIMES) expect(toolchains).toMatch(new RegExp(`\\b${NAMES[runtime]}\\b`));
    expect(product).not.toContain('separate future project');
  });

  it('size and includes', () => {
    for (const runtime of RUNTIMES) {
      const markdown = page(runtime);
      const firstCode = markdown.split('\n').findIndex((line) => line.startsWith('```') || line.startsWith('<<<')) + 1;

      expect(includedBy(markdown).sort(), `${runtime}: includes`).toEqual(exampleFiles(runtime).sort());
      expect(proseWords(markdown), `${runtime}: prose words`).toBeLessThanOrEqual(300);
      expect(firstCode, `${runtime}: a code block`).toBeGreaterThan(0);
      expect(firstCode, `${runtime}: first code block`).toBeLessThanOrEqual(12);
      expect(fencesOf(markdown).filter((fence) => fence !== '```bash'), `${runtime}: shell fences only`).toEqual([]);
    }
  });

  it('links', () => {
    const installation = read('docs/guide/installation.md');
    const compatibility = read('docs/api/compatibility.md');

    for (const runtime of RUNTIMES) {
      const link = `](/guide/setup/${runtime})`;
      expect(installation, `installation.md links ${runtime}`).toContain(link);
      expect(PUBLIC_URLS).toContain(`/guide/setup/${runtime}`);
      expect(compatibility.split(link).length - 1, `compatibility.md links ${runtime} once`).toBe(1);
      const row = compatibility.split('\n').find((line) => line.startsWith(`| ${NAMES[runtime]} |`)) ?? '';
      expect(row.split(/(?<!\\)\|/)[3], `the ${NAMES[runtime]} row`).toContain(link);
    }
    expect(proseWords(compatibility), 'compatibility.md prose words').toBeLessThanOrEqual(300);
  });
});
