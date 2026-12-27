import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// #576: the JetBrains page runs only packages of the project, and three pages say the same on JetBrains editors.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

const PAGE = 'packages/lsp/INTELLIJ.md';
const EDITOR = 'docs/tools/editor.md';
const README = 'packages/lsp/README.md';
const STATEMENT =
  'On TypeScript 5.9 and 6.0, the plugin gives its errors to the TypeScript server. This project has not checked that a JetBrains editor shows them. `neosyringe-check` reports the same errors.';

/** The fenced blocks of a page: `[language, body]`. */
const fences = (markdown: string): [string, string][] =>
  [...markdown.matchAll(/```([^\n]*)\n([\s\S]*?)```/g)].map((match) => [(match[1] ?? '').trim(), match[2] ?? '']);

/** The text of `markdown` from `heading` to the next heading of the same or a higher level. */
function sectionOf(markdown: string, heading: RegExp): string {
  const start = heading.exec(markdown);
  expect(start, `missing ${heading.source}`).not.toBeNull();
  const level = /^#+/.exec(start?.[0] ?? '')?.[0].length ?? 1;
  const rest = markdown.slice((start?.index ?? 0) + (start?.[0].length ?? 0));
  const next = rest.search(new RegExp(`\\n#{1,${level}} `));
  return next === -1 ? rest : rest.slice(0, next);
}

/** Every `neosyringe…` command the code of a page holds, with its arguments: a scoped package name is not one. */
function commandsOf(markdown: string): { name: string; args: string[] }[] {
  const code = [...fences(markdown).map(([, body]) => body), ...[...markdown.replace(/```[\s\S]*?```/g, '').matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '')];
  return code.flatMap((text) =>
    [...text.matchAll(/(?<![\w@/.[-])(neosyringe(?:-[a-z-]+)?)(?![\w./\]-])([^"'`#\n&|;]*)/g)].map((match) => ({
      name: match[1] ?? '',
      args: (match[2] ?? '').trim().split(/\s+/).filter(Boolean),
    })),
  );
}

let projects: string[] = [];

afterEach(() => {
  for (const dir of projects) rmSync(dir, { recursive: true, force: true });
  projects = [];
});

/** A project of one container: `UserService` asks for `Logger`, registered or not. */
function project(registered: boolean): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'jetbrains-page-'));
  projects.push(dir);
  writeFileSync(
    path.join(dir, 'container.ts'),
    [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'class Logger {}',
      'class UserService { constructor(readonly logger: Logger) {} }',
      `export const container = defineBuilderConfig({ injections: [${registered ? '{ token: Logger }, ' : ''}{ token: UserService }] });`,
      '',
    ].join('\n'),
  );
  writeFileSync(
    path.join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        paths: { '@djodjonx/neosyringe': [path.join(root, 'packages/neosyringe')] },
      },
      files: ['container.ts'],
    }),
  );
  return dir;
}

describe('JetBrains page (#576)', () => {
  it('the page commands run with the built CLI', { timeout: 60_000 }, () => {
    const commands = commandsOf(read(PAGE));
    expect(commands.length, 'the page gives commands').toBeGreaterThan(0);
    expect(commands.filter((entry) => entry.name !== 'neosyringe-check')).toEqual([]);
    const cli = path.join(root, 'packages/cli/dist/index.mjs');
    const [valid, missing] = [project(true), project(false)];
    for (const args of new Map(commands.map((entry) => [entry.args.join(' '), entry.args])).values()) {
      const run = (cwd: string) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
      const [ok, failed] = [run(valid), run(missing)];
      expect(ok.status, `neosyringe-check ${args.join(' ')}\n${ok.stdout}${ok.stderr}`).toBe(0);
      expect(failed.status, `neosyringe-check ${args.join(' ')}\n${failed.stdout}${failed.stderr}`).toBe(1);
      expect(`${failed.stdout}${failed.stderr}`).toContain('NEO_MISSING_PROVIDER');
    }
  });

  it('the page sets up plugin and CLI', () => {
    const page = read(PAGE);
    const blocks = fences(page);
    const bodies = (language: string): string[] => blocks.filter(([name]) => name === language).map(([, body]) => body);
    expect(bodies('json').filter((body) => /"plugins":\s*\[\s*\{\s*"name":\s*"@djodjonx\/neosyringe-lsp"/.test(body))).toHaveLength(1);
    expect(page).toContain('npm install -D @djodjonx/neosyringe-lsp');
    for (const setting of ['**Languages & Frameworks | TypeScript**', '**TypeScript Language Service**', 'field **TypeScript**']) {
      expect(page).toContain(setting);
    }
    const install = page.indexOf('npm install -D @djodjonx/neosyringe-cli');
    expect(install, 'the page installs the CLI').toBeGreaterThanOrEqual(0);
    expect(page.indexOf('npx neosyringe-check'), 'and only then runs it').toBeGreaterThan(install);
    expect(bodies('bash').flatMap((body) => body.split('\n'))).toContain('npx neosyringe-check');
    expect(bodies('json').filter((body) => /"scripts":\s*\{[^}]*:\s*"neosyringe-check"/.test(body))).toHaveLength(1);
    expect(bodies('yaml').filter((body) => /run: npx neosyringe-check\n/.test(body))).toHaveLength(1);
  });

  it('three pages, one statement', () => {
    const parts = {
      [PAGE]: read(PAGE),
      [EDITOR]: /^- \*\*JetBrains\*\*[^\n]*(?:\n(?: {2,}[^\n]*)?)*/m.exec(read(EDITOR))?.[0] ?? '',
      [README]: sectionOf(read(README), /^### IntelliJ[^\n]*$/m),
    };
    expect(Object.entries(parts).filter(([, part]) => !part.includes(STATEMENT)).map(([file]) => file)).toEqual([]);
  });

  it('no contradiction', () => {
    const shows = sectionOf(read(EDITOR), /^## What it shows$/m);
    const panel = shows.split(/(?<=\.)\s+/).filter((sentence) => sentence.includes('Problems panel'));
    expect(panel.length, 'the section names the Problems panel').toBeGreaterThan(0);
    expect(panel.filter((sentence) => !sentence.includes('VS Code'))).toEqual([]);
    expect([PAGE, EDITOR, README].filter((file) => /community/i.test(read(file)))).toEqual([]);
    expect(read(PAGE)).toContain('The plugin does not load on TypeScript 7.');
  });

  it('in English', () => {
    const french = /[À-ÿœŒ]|(?<![\w-])(?:le|la|les|des|une|est|sont|dans|avec|vous|votre|pas|erreurs?|fichiers?|quand|voir|ou|et)(?![\w-])/i;
    expect(read(PAGE).split('\n').filter((line) => french.test(line))).toEqual([]);
  });

  it('no unproven claim', () => {
    const unproven = [/DEBUGGING/, /\bPSI\b/, /tsc-ide-plugin/, /tsgo/i, /nodemon/i, /TSS_LOG/, /tooltip|hover/i, /INTELLIJ-/, /LSP ACTIVATED/i];
    const page = read(PAGE);
    expect(unproven.filter((claim) => claim.test(page)).map(String)).toEqual([]);
  });
});
