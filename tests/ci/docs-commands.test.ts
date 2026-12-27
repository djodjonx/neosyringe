import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ALLOWED, checkCommands, projectPackages, projectPages, type Page, type ProjectPackages } from '../../scripts/docs/check-commands.mjs';

// #576: a page that runs or installs a package the project does not publish asks npm for a name anyone can take.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const tracked = (): Page[] => projectPages(root).map((file) => ({ file, text: readFileSync(path.join(root, file), 'utf8') }));
const check = (pages: readonly Page[], allowed: readonly string[] = ALLOWED, project: ProjectPackages = projectPackages(root)) =>
  checkCommands({ pages, project, allowed });
const command = (file: string, via: string, name: string) => expect.objectContaining({ file, via, package: name });

const fence = (lang: string, ...lines: string[]): string => ['```' + lang, ...lines, '```'].join('\n');
const sh = (...lines: string[]): string => fence('bash', ...lines);
const scripts = (value: string): string => fence('json', '{', '  "scripts": {', `    "x": ${JSON.stringify(value)}`, '  }', '}');

/** `[markdown, the packages the check reads in it, those it refuses]`. */
type Row = readonly [string, string[], string[]];

/** The rows as the check answers them, so one failed assertion shows every wrong row. */
function answers(rows: readonly Row[]): Row[] {
  return rows.map(([text]) => {
    const { commands, problems } = check([{ file: 'page.md', text }], []);
    return [text, commands.map((entry) => entry.package), problems.map((problem) => problem.split(' ').at(-1) ?? '')];
  });
}

let roots: string[] = [];

afterEach(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
  roots = [];
});

describe('commands of the Markdown pages (#576)', () => {
  it('no page runs the unscoped name', () => {
    const { commands } = check(tracked());
    expect(commands, 'the check reads the commands of the pages').toEqual(
      expect.arrayContaining([command('packages/cli/README.md', 'npx', 'neosyringe-check'), command('docs/index.md', 'pnpm add', '@djodjonx/neosyringe')]),
    );
    expect(commands.filter((entry) => entry.package === 'neosyringe').map((entry) => `${entry.file}:${entry.line} ${entry.package}`)).toEqual([]);
  });

  it('every page command is allowed', () => {
    const pages = tracked();
    const files = pages.map((page) => page.file);
    expect(files).toContain('packages/lsp/INTELLIJ.md');
    expect(files.filter((file) => /^audit\/|^tests\/templates\/pinned\/|changelog\.md$/i.test(file))).toEqual([]);
    const { commands, problems } = check(pages);
    expect(commands, 'the check reads the commands of the pages').toEqual(
      expect.arrayContaining([
        command('packages/lsp/INTELLIJ.md', 'npm install', '@djodjonx/neosyringe-cli'),
        command('packages/lsp/INTELLIJ.md', 'npx', 'neosyringe-check'),
        command('docs/index.md', 'pnpm add', '@djodjonx/neosyringe'),
      ]),
    );
    // Both sides: no refused command, and no entry of the allowed list that no page uses.
    expect(problems).toEqual([]);
  });

  it('unpublished refused', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'docs-commands-'));
    roots.push(dir);
    const manifests = {
      a: { name: 'acme', bin: { 'acme-run': 'a.js' } },
      b: { name: '@acme/tool', bin: 'b.js' },
      c: { name: 'acme-secret', private: true, bin: { 'secret-run': 'c.js' } },
    };
    for (const [folder, manifest] of Object.entries(manifests)) {
      mkdirSync(path.join(dir, 'packages', folder), { recursive: true });
      writeFileSync(path.join(dir, 'packages', folder, 'package.json'), JSON.stringify(manifest));
    }
    const project = projectPackages(dir);
    const text = sh('npm install acme', 'npx acme-run', 'bunx tool', 'npm install acme-secret', 'npx secret-run', 'npx left-pad');
    expect(check([{ file: 'page.md', text }], [], project).problems).toEqual([
      'refused page.md:5 npm install acme-secret',
      'refused page.md:6 npx secret-run',
      'refused page.md:7 npx left-pad',
    ]);
    expect(project.names).toEqual(['acme', '@acme/tool']);
    // A string `bin` is named after the package, without its scope.
    expect(project.bins).toEqual(['acme-run', 'tool']);
  });

  it('unused allowed entry refused', () => {
    const page = { file: 'page.md', text: sh('npm install typescript', 'npx tsc') };
    expect(check([page], ['typescript', 'bin:tsc']).problems).toEqual([]);
    expect(check([page], ['typescript', 'bin:tsc', 'left-pad', 'bin:tsup']).problems).toEqual(['unused-allowed left-pad', 'unused-allowed bin:tsup']);
    // An installed bin is no package: the entry covers neither an install nor a dlx.
    expect(check([{ file: 'page.md', text: sh('npx tsc', 'npm install tsc', 'pnpm dlx tsc') }], ['bin:tsc']).problems).toEqual([
      'refused page.md:3 npm install tsc',
      'refused page.md:4 pnpm dlx tsc',
    ]);
  });

  it('command forms', () => {
    const cli = '@djodjonx/neosyringe-cli';
    const passes: Row[] = [
      [sh(`npx ${cli}`), [cli], []],
      [sh(`npx ${cli}@1`), [cli], []],
      [sh(`npx -y --no-install ${cli}`), [cli], []],
      [sh(`npx --package=${cli} neosyringe-check`), [cli], []],
      [sh('deno add -D npm:@djodjonx/neosyringe'), ['@djodjonx/neosyringe'], []],
      [sh('npm install -D "@djodjonx/neosyringe@~0.5.0 || ~0.6.0" @djodjonx/neosyringe-cli'), ['@djodjonx/neosyringe', cli], []],
      [sh('pnpm add -D @djodjonx/neosyringe  # or npm install left-pad'), ['@djodjonx/neosyringe'], []],
      [sh('npm install <package>'), [], []],
      [sh('npm install', 'pnpm install --frozen-lockfile', 'npm init -y', 'npm run build'), [], []],
      [sh('npx neosyringe-check --retention-report > retention.json'), ['neosyringe-check'], []],
    ];
    const runners: Row[] = [
      ['npx -y neosyringe', 'neosyringe'],
      ['npx --package=neosyringe x', 'neosyringe'],
      ['npx neosyringe@1', 'neosyringe'],
      ['a && npx neosyringe', 'neosyringe'],
      ['npx neosyringe-vscode', 'neosyringe-vscode'],
      ['pnpm dlx left-pad', 'left-pad'],
      ['yarn dlx -q left-pad', 'left-pad'],
      ['bunx left-pad', 'left-pad'],
      ['bun x left-pad', 'left-pad'],
      ['npm exec -- left-pad', 'left-pad'],
      ['npm create x', 'create-x'],
      ['pnpm create x@1 my-app', 'create-x'],
      ['yarn create @acme', '@acme/create'],
      ['bun create @acme/x', '@acme/create-x'],
      ['npm init x', 'create-x'],
      ['npm install left-pad', 'left-pad'],
      ['npm i -D left-pad', 'left-pad'],
      ['pnpm --filter app add left-pad', 'left-pad'],
      ['yarn global add left-pad', 'left-pad'],
      ['bun add -d left-pad', 'left-pad'],
      ['deno add npm:left-pad', 'left-pad'],
      // `--package` before the subcommand names what is fetched: the word after it is a bin of that package.
      ['pnpm --package=neosyringe dlx vite', 'neosyringe'],
      ['pnpm --package neosyringe dlx vite', 'neosyringe'],
      ['yarn -p left-pad dlx vite', 'left-pad'],
      ['npm --package=neosyringe exec vite', 'neosyringe'],
      // `-w` of npm takes the workspace name.
      ['npm -w app install left-pad', 'left-pad'],
      // A bin is no package name: only a runner that looks for an installed bin first may run it.
      ['npm install -D neosyringe-check', 'neosyringe-check'],
      ['pnpm dlx neosyringe-check', 'neosyringe-check'],
      ['npx -p neosyringe-check neosyringe-check', 'neosyringe-check'],
      // A version sends even npx to the registry.
      ['npx neosyringe-check@1', 'neosyringe-check'],
    ].map(([line, name]) => [sh(line ?? ''), [name ?? ''], [name ?? '']]);
    const places: Row[] = [
      [fence('yaml', '- name: check', '  run: npx left-pad --strict'), ['left-pad'], ['left-pad']],
      [fence('yaml', '- run: |', '    npm ci', '    npx left-pad', '- run: "pnpm dlx right-pad"'), ['left-pad', 'right-pad'], ['left-pad', 'right-pad']],
      [fence('yaml', 'script:', '  - npm install left-pad'), ['left-pad'], ['left-pad']],
      [fence('yaml', '- run: "npx neosyringe check" # verify'), ['neosyringe'], ['neosyringe']],
      [scripts('npx left-pad'), ['left-pad'], ['left-pad']],
      ['Run `npx left-pad` first.', ['left-pad'], ['left-pad']],
      [sh('npm install \\', '  left-pad'), ['left-pad'], ['left-pad']],
      [sh('npx @djodjonx/neosyringe-cli --exec "npx left-pad"'), [cli, 'left-pad'], ['left-pad']],
      [scripts("x --exec 'npm install left-pad'"), ['left-pad'], ['left-pad']],
      [fence('text', 'Install a supported version: npm install -D "left-pad@~1.0.0".'), ['left-pad'], ['left-pad']],
    ];
    const rows = [...passes, ...runners, ...places];
    expect(answers(rows)).toEqual(rows);
  });

  it('bare words', () => {
    const rows: Row[] = [
      [sh('neosyringe check'), ['neosyringe'], ['neosyringe']],
      [sh('$ CI=1 neosyringe check'), ['neosyringe'], ['neosyringe']],
      [fence('yaml', '- run: neosyringe check'), ['neosyringe'], ['neosyringe']],
      [fence('yaml', "- run: 'neosyringe check' # c"), ['neosyringe'], ['neosyringe']],
      [fence('yaml', '- run: | # verify', '    neosyringe check'), ['neosyringe'], ['neosyringe']],
      [scripts('neosyringe check'), ['neosyringe'], ['neosyringe']],
      [scripts("x --exec 'neosyringe check'"), ['neosyringe'], ['neosyringe']],
      ['Run `neosyringe check`.', ['neosyringe'], ['neosyringe']],
      // Any other bare word is a local command, and a lone inline name is a name.
      [sh('tsc -p tsconfig.json', 'neosyringe-check', '# neosyringe check'), [], []],
      [scripts('ts-patch install -s && neosyringe-tsc-guard && tsc'), [], []],
      ['The `neosyringe` key of `package.json`.', [], []],
      [fence('json', '{ "neosyringe": { "tokensManifest": "x.json" } }'), [], []],
    ];
    expect(answers(rows)).toEqual(rows);
  });
});
