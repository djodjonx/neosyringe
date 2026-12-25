import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { runDoctor } from '../../packages/cli/src/doctor';
import { typescriptGuard } from '../../packages/unplugin/src/tscGuard';
import { proseLines, proseWords } from '../../scripts/docs/prose-words.mjs';

// #392: facts an adopter looks for, each one compared with the code that makes it true.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

/** The text under the heading line `heading`, up to the next heading of level 2; '' when the heading is missing. */
function section(markdown: string, heading: string): string {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start === -1) return '';
  const rest = markdown.slice(start + heading.length + 2);
  const next = rest.indexOf('\n## ');
  return next === -1 ? rest : rest.slice(0, next);
}

/** The text under the heading line `heading` of level 3, up to the next heading of level 2 or 3; '' when it is missing. */
function subsection(markdown: string, heading: string): string {
  const text = section(markdown, heading);
  const next = text.indexOf('\n### ');
  return next === -1 ? text : text.slice(0, next);
}

/** The cells of the table rows of `markdown`; an escaped pipe stays in its cell. */
function tableRows(markdown: string): string[][] {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim()));
}

let scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  scratch = [];
});

describe('reader facts (#392)', () => {
  it('README and quick start state the Node version of the plugin and the tsconfig', () => {
    const plugin = JSON.parse(read('packages/unplugin/package.json')) as { engines: { node: string } };
    const floor = /^>=(\d+\.\d+)\.0$/.exec(plugin.engines.node)?.[1];
    expect(floor, plugin.engines.node).toBeDefined();
    const quickStart = read('docs/guide/quick-start.md');

    const pages = {
      'README.md, Installation': section(read('README.md'), '## 📦 Installation'),
      'quick start, before step 1': quickStart.slice(0, quickStart.indexOf('\n## ')),
    };

    for (const [page, text] of Object.entries(pages)) {
      expect(text, page).toContain(`Node.js ${floor} or later`);
      expect(text, page).toContain('A `tsconfig.json` is required');
    }
  });

  it('the CLI README names each command and the build probe', () => {
    const readme = read('packages/cli/README.md');
    const reference = read('docs/api/cli.md');
    const commands = [...reference.matchAll(/^## `neosyringe-check (\w+)`$/gm)].map((match) => match[1] ?? '');
    expect(commands).toEqual(['build', 'doctor']);
    for (const command of commands) expect(readme, command).toContain(`neosyringe-check ${command}`);

    const sentence = /^- (`--probe-build` is opt-in[^.]*\.)/m.exec(reference)?.[1];
    expect(sentence, 'the CLI reference has the --probe-build sentence').toBeDefined();
    expect(section(readme, '## Doctor')).toContain(sentence);
  });

  it('the CLI reference documents the tsc guard and its exit codes', () => {
    const entry = section(read('docs/api/cli.md'), '## `neosyringe-tsc-guard`');
    expect(entry, 'the CLI reference has a neosyringe-tsc-guard entry').not.toBe('');
    expect(entry).toContain('`@djodjonx/neosyringe-plugin`');
    const example = JSON.parse(read('examples/setup/tsc/package.json')) as { scripts: { build: string } };
    expect(entry).toContain(`"build": "${example.scripts.build}"`);

    // Each version named in a row of the table, with the exit code of that row.
    const documented = tableRows(entry).flatMap(([versions = '', code = '', says = '']) =>
      [...versions.matchAll(/`(\d+\.\d+\.\d+(?:-[\w.]+)?)`/g)].map((match) => ({ version: match[1] ?? '', code, says })));
    expect(documented.map((row) => row.version)).toEqual(expect.arrayContaining(
      ['5.9.3', '6.0.3', '6.1.0-beta', '7.1.0-beta', '7.1.2', '7.2.0-dev.20261217.1'],
    ));
    expect(documented.map((row) => `${row.version} ${row.code}`))
      .toEqual(documented.map((row) => `${row.version} ${typescriptGuard(row.version).exitCode}`));

    // What each row says of stderr.
    const saysOf = (version: string): string => documented.find((row) => row.version === version)?.says ?? '';
    expect(typescriptGuard('5.9.3').stderr).toBe('');
    expect(saysOf('5.9.3')).toBe('Nothing');
    expect(typescriptGuard('6.1.0-beta').stderr).toContain('pre-release');
    expect(saysOf('6.1.0-beta')).toContain('warning on stderr');
    for (const named of ['bundler plugin', '`neosyringe-check build`']) {
      expect(typescriptGuard('7.1.2').stderr).toContain(named);
      expect(saysOf('7.1.2')).toContain(named);
    }
    expect(typescriptGuard('7.1.0-beta').stderr).toContain('NEO_TYPESCRIPT_UNSUPPORTED');
    expect(saysOf('7.1.0-beta')).toContain('`NEO_TYPESCRIPT_UNSUPPORTED`');
  });

  it('guard pages name the patch check', () => {
    const readme = read('README.md');
    const tsc = readme.slice(readme.indexOf('<summary><strong>TypeScript compiler (ts-patch)'));
    const pages = {
      'docs/api/cli.md, neosyringe-tsc-guard': section(read('docs/api/cli.md'), '## `neosyringe-tsc-guard`'),
      'README.md, TypeScript compiler': tsc.slice(0, tsc.indexOf('</details>')),
      'examples/nestjs/README.md': read('examples/nestjs/README.md'),
    };
    for (const [page, text] of Object.entries(pages)) {
      // One line names the guard and what it stops.
      expect(text, page).toMatch(/neosyringe-tsc-guard[^\n]*(?:not patched|unpatched)|(?:not patched|unpatched)[^\n]*neosyringe-tsc-guard/);
    }
  });

  it('README names no NestJS builder', () => {
    expect(read('README.md')).not.toMatch(/default builder/i);
  });

  it('the README links for Rspack and NestJS lead to pages that name them', () => {
    const block = /<details>\n<summary><strong>Rspack<\/strong>[\s\S]*?<\/details>/.exec(read('README.md'))?.[0] ?? '';
    const links = [...block.matchAll(/\]\(https:\/\/djodjonx\.github\.io\/neosyringe\/([^)]+)\)/g)].map((match) => match[1] ?? '');
    const targets = { 'guide/setup/webpack#rspack': 'Rspack', 'recipes/nestjs': 'NestJS' };
    expect(links).toEqual(expect.arrayContaining(Object.keys(targets)));

    for (const [link, name] of Object.entries(targets)) {
      const [page = '', anchor] = link.split('#');
      const markdown = read(`docs/${page}.md`);
      // A heading of one word: its anchor is that word in lower case.
      const heading = markdown.split('\n').find((line) => line.startsWith('## ') && line.slice(3).toLowerCase() === anchor);
      const target = anchor === undefined ? markdown : section(markdown, heading ?? `## ${anchor}`);
      expect(target, link).toContain(name);
    }
  });

  it('the CLI reference counts and lists the checks of doctor', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'reader-facts-'));
    scratch.push(dir);
    const ids = runDoctor({ cwd: dir }).checks.map((check) => check.id);
    const doctor = section(read('docs/api/cli.md'), '## `neosyringe-check doctor`');

    const rows = tableRows(doctor).map(([first = '']) => /^`([\w-]+)`$/.exec(first)?.[1]).filter((id) => id !== undefined);
    expect(rows).toEqual(ids);
    const counts = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
    const ordinals = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'];
    expect(doctor).toContain(`It runs ${counts[ids.length]} checks`);
    expect(doctor).toContain(`adds a ${ordinals[ids.length + 1]} check`);
    const example = /```text\n([\s\S]*?)```/.exec(doctor)?.[1] ?? '';
    expect([...example.matchAll(/^\S+ +([\w-]+): /gm)].map((match) => match[1])).toEqual(ids);
  });

  it('the editor page documents the verbose variable of the language server', () => {
    const [, variable, value] = /process\.env\['(\w+)'\] === '(\w+)'/.exec(read('packages/lsp/src/logger.ts')) ?? [];
    expect(variable).toBeDefined();
    const page = read('docs/tools/editor.md');
    const prose = proseLines(page).map((line: { text: string }) => line.text).join('\n');

    expect(prose).toContain(`\`${variable}=${value}\``);
    expect(prose).toContain('enables the VERBOSE level');
    expect(prose).toContain('writes no message at that level');
    expect(prose).toContain('TypeScript server log');
    expect(prose).toContain('only when server logging is on');
    expect(proseWords(page)).toBeLessThanOrEqual(500);

    // "No message at that level" holds while nothing outside the logger calls it.
    const sources = path.join(root, 'packages/lsp/src');
    const callers = readdirSync(sources, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && file !== 'logger.ts')
      .filter((file) => /\.(?:lazyVerbose|verbose)\s*\(/.test(readFileSync(path.join(sources, file), 'utf8')));
    expect(callers).toEqual([]);
  });

  it('the error reference names no internal class and no open point', () => {
    const page = read('docs/api/errors.md').toLowerCase();
    const internal = [
      'GraphValidator', 'CycleValidator', '_syncInit', 'reference emitter', 'optimized emitter',
      'Open point', 'no test asserts', 'corpus',
    ];

    expect(internal.filter((word) => page.includes(word.toLowerCase()))).toEqual([]);
  });

  /** The text the package throws when a source runs without the build plugin. */
  function missingPluginText(): string {
    const text = /throw new Error\('(NeoSyringe: useInterface<T>\(\) called at runtime[^']*)'\)/.exec(read('packages/neosyringe/src/types.ts'))?.[1];
    expect(text, 'types.ts throws the text').toBeDefined();
    return text ?? '';
  }

  it('one entry of the error reference holds the missing plugin text and names the test config', () => {
    const text = missingPluginText();
    const page = read('docs/api/errors.md');
    const entries = page.split(/^(?=#{2,3} )/m).filter((entry) => entry.includes(text));
    expect(entries, 'the entries that hold the text').toHaveLength(1);
    const entry = entries[0] ?? '';
    expect(entry).toMatch(/^### /);
    expect(section(page, '## Rules and errors with no code')).toContain(entry.trimEnd());
    expect(entry).toContain('build config');
    expect(entry).toContain('`vitest.config.ts`');
    expect(entry).toContain('](/guide/testing)');
  });

  it('the missing plugin entry names tsx, ts-node and Turbopack and links to the development tools', () => {
    const text = missingPluginText();
    const entries = read('docs/api/errors.md').split(/^(?=#{2,3} )/m).filter((entry) => entry.includes(text));
    expect(entries, 'the entries that hold the text').toHaveLength(1);
    const entry = entries[0] ?? '';
    const tools = ['tsx', 'ts-node', 'Next.js with Turbopack'];

    const statement = entry.split('\n').find((line) => line.includes('run no plugin')) ?? '';
    for (const tool of tools) expect(statement, `the line that says which tools run no plugin names ${tool}`).toContain(tool);
    expect(entry).toContain('[Development tools](/guide/setup/development)');

    expect(entry).toMatch(/^### The build plugin is missing\n/);
    const cause = entry.split('\n').find((line) => line.startsWith('**Cause:**')) ?? '';
    expect(cause).toContain('build config');
    expect(cause).toContain('config of the test runner');

    const rows = tableRows(read('docs/guide/setup/development.md'));
    const column = rows.find(([first]) => first === 'Tool')?.indexOf('What to use') ?? -1;
    expect(column, 'the table has a `What to use` column').toBeGreaterThan(0);
    for (const tool of tools) {
      const row = rows.find(([first]) => first === tool);
      expect(row?.[column], tool).toMatch(/\[[^\]]+\]\([^)]+\)/);
    }
  });

  it('USAGE.md holds the Vitest config of the example and names the test config for the missing plugin', () => {
    const file = 'examples/setup/vitest/vitest.config.ts';
    expect(existsSync(path.join(root, file)), `${file} exists`).toBe(true);
    const usage = read('packages/neosyringe/USAGE.md');
    const blocks = [...usage.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map((match) => match[1] ?? '');
    expect(blocks).toContain(read(file));

    const key = missingPluginText().replace('NeoSyringe: ', '').split('.')[0] ?? '';
    const rows = tableRows(section(usage, '## Troubleshooting \u2014 Error Text \u2192 Cause \u2192 Fix')).filter(([first = '']) => first.includes(key));
    expect(rows, 'one troubleshooting row for the error').toHaveLength(1);
    expect(rows[0]?.join(' ')).toContain('`vitest.config.ts`');
  });

  it('the error reference states the limits a user can see', () => {
    const page = read('docs/api/errors.md');
    const limits = subsection(page, '### Limits');
    const migration = subsection(page, '### Migration');

    expect(limits).toContain('`NEO_CYCLE`');
    expect(limits).toContain('no `RangeError`');
    expect(limits).toContain('50000');
    expect(limits).toContain('transient factory that returns `undefined` resolves `undefined`');
    expect(limits).not.toContain('NeoServiceNotFoundError');

    expect(migration).toContain('singleton whose value is `undefined` resolves `undefined`');
    expect(migration).toContain('does not fall through to a parent');
    expect(migration).toContain('a synchronous factory that calls `initialize()`');
    expect(migration).toMatch(/container with async work[^\n]*gets `NEO_CONTAINER_BUSY`/);
    expect(migration).toContain('its own async factory, or a parent that needs `initialize()`');
    expect(migration).toContain('container with none, the inner call resolves');
    expect(migration).toContain('`ready` resolves');
    expect(migration).toContain('`failed` rejects with the first failure');
    expect(migration).toContain('`destroyed` rejects with `NEO_CONTAINER_DESTROYED`');
    expect(migration).toContain('awaits, then calls `initialize()`, does not get `NEO_CONTAINER_BUSY`');
    expect(migration).toContain('including one resolved from a scope, gets the resolved promise');
  });
});
