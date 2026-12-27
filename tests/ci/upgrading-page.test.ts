import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import versionsLoader, { loadPackageVersions } from '../../docs/.vitepress/package-versions.data';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// #183 part 1: the page "Upgrading NeoSyringe" holds what a user does. The table of the breaking changes, with its ids, its
// stages and its historical output, is `contributing/release/breaking-changes.md`, which the site does not build.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const UPGRADING = 'docs/guide/upgrading.md';
const OLD_PAGE = 'docs/guide/migration.md';
const TEXT = new Set(['.md', '.ts', '.mts', '.js', '.mjs', '.json', '.vue', '.css', '.txt', '.log']);
/** The folders that are not sources: dependencies, and the output and the cache of the site build. */
const SKIPPED = new Set(['node_modules', 'dist', 'cache']);

function read(file: string): string {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The text files under `dir` (relative to the repository root), `.vitepress` included, build output and dependencies left out. */
function textFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) found.push(...textFiles(relative));
    } else if (TEXT.has(path.extname(entry.name)) && statSync(path.join(root, relative)).size < 8_000_000) {
      found.push(relative);
    }
  }
  return found;
}

/**
 * The HTML a reader gets from `docs/.vitepress/theme/components/<name>.vue`, rendered by the Vue of VitePress. The data is
 * the one the loader of the site build answers. A component that is not there renders as nothing.
 */
async function renderThemeComponent(name: string): Promise<string> {
  const source = read(`docs/.vitepress/theme/components/${name}.vue`);
  if (source === '') return '';
  const fromVitepress = createRequire(createRequire(import.meta.url).resolve('vitepress'));
  const { parse, compileScript } = fromVitepress('vue/compiler-sfc') as {
    parse: (source: string) => { descriptor: unknown };
    compileScript: (descriptor: unknown, options: { id: string; inlineTemplate: boolean }) => { content: string };
  };
  const { createSSRApp } = fromVitepress('vue') as { createSSRApp: (component: unknown) => unknown };
  const { renderToString } = fromVitepress('vue/server-renderer') as { renderToString: (app: unknown) => Promise<string> };
  const { content } = compileScript(parse(source).descriptor, { id: name, inlineTemplate: true });
  const compiled = ts.transpileModule(content, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const data = versionsLoader.load();
  const resolve = (id: string): unknown => (id.endsWith('/package-versions.data') ? { data } : fromVitepress(id));
  const exports: { default?: unknown } = {};
  new Function('require', 'exports', compiled.outputText)(resolve, exports);
  return renderToString(createSSRApp(exports.default));
}

/** The `## <heading>` section of a page, its heading line included, up to the next level-2 heading. */
function section(text: string, heading: string): string {
  const start = text.indexOf(`\n## ${heading}\n`);
  if (start < 0) return '';
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start + 1, end < 0 ? undefined : end);
}

type CheckUpgrading = (page: string, runtimeVersion: string) => string[];

interface UpgradingScript {
  checkUpgrading?: CheckUpgrading;
  releaseSection?: (page: string, release: string) => string;
  renameUnreleased?: (page: string) => string;
}

/** The exports of `scripts/docs/check-upgrading.mjs`, none while the script is not there. */
async function upgradingScript(): Promise<UpgradingScript> {
  const file = path.join(root, 'scripts/docs/check-upgrading.mjs');
  if (!existsSync(file)) return {};
  return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as UpgradingScript;
}

/** `checkUpgrading` of the script, or undefined while the script is not there. */
async function versionCheck(): Promise<CheckUpgrading | undefined> {
  return (await upgradingScript()).checkUpgrading;
}

/** The published packages a project installs by name. */
function installedPackages(): string[] {
  return ['neosyringe', 'unplugin', 'cli', 'lsp'].map((folder) => (JSON.parse(read(`packages/${folder}/package.json`)) as { name: string }).name);
}

describe('the Upgrading page and the breaking changes table', () => {
  it('no docs page holds an MG id', () => {
    const files = textFiles('docs');
    expect(files.length, 'the walk reads the docs tree').toBeGreaterThan(40);
    const offenders = files.filter((file) => /MG-\d+/.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it('upgrading.md shape', () => {
    const text = read(UPGRADING);
    expect(text, `missing ${UPGRADING}`).not.toBe('');
    expect(text).toMatch(/^# Upgrading NeoSyringe$/m);
    expect(text).toMatch(/^## 0\.3 → 0\.4$/m);
    // One table, with exactly these columns.
    const lines = text.split('\n');
    const headers = lines.filter((line, index) => line.startsWith('|') && /^\|[\s|:-]+\|$/.test(lines[index + 1] ?? ''));
    expect(headers.map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))).toEqual([['Before', 'After', 'What you do']]);
    expect(text).not.toMatch(/MG-\d+/);
    expect(text).not.toMatch(/Badge/);
    expect(text).not.toMatch(/candidate|stage|qualification/i);
    const hex = (text.match(/\b[0-9a-f]{7,40}\b/gi) ?? []).filter((token) => /\d/.test(token));
    expect(hex, 'no commit id').toEqual([]);
    expect(text).toMatch(/https:\/\/github\.com\/djodjonx\/neosyringe\/blob\/main\/packages\/[a-z-]+\/CHANGELOG\.md/);
    expect(proseWords(text), 'prose words').toBeLessThanOrEqual(600);
    expect(text).toContain('<<< @/../examples/new-api/migration-before.ts');
    expect(text).toContain('<<< @/../examples/new-api/migration-after.ts');
  });

  it('upgrading.md keeps the guidance that the MG-46 note must not displace', () => {
    // The note of MG-46 fits in the word cap without cutting a line a user relied on.
    const text = read(UPGRADING);
    for (const kept of [
      'Drop objects resolved before the call.',
      'with or without a symbol disposer',
      'Add `dependencies` first: the old shape accepts it.',
      'They give the same values.',
      'keep the previous archives and the lockfile, and restore one consistent set of packages',
      'in this release, and what you do',
    ]) {
      expect(text, kept).toContain(kept);
    }
  });

  // #479 A1
  it('the page shows each package with the version of its manifest', async () => {
    const line = read(UPGRADING).split('\n').find((text) => text.includes('Changelogs:')) ?? '';
    const sentence = line.split('Changelogs:')[0] ?? '';
    expect(sentence, 'no version is typed in the sentence').not.toMatch(/\d+\.\d+\.\d+/);

    let shown = sentence;
    for (const [tag, name = ''] of sentence.matchAll(/<([A-Z]\w*)\s*\/>/g)) shown = shown.replace(tag, await renderThemeComponent(name));
    shown = shown.replace(/<[^>]*>/g, '');

    const manifests = loadPackageVersions();
    const labels = [
      ['neosyringe', '@djodjonx/neosyringe'],
      ['core', '@djodjonx/neosyringe-core'],
      ['plugin', '@djodjonx/neosyringe-plugin'],
      ['CLI', '@djodjonx/neosyringe-cli'],
      ['LSP', '@djodjonx/neosyringe-lsp'],
    ] as const;
    const missing = labels
      .map(([label, name]) => `${label} ${manifests.find((entry) => entry.name === name)?.version}`)
      .filter((pair) => !new RegExp(`\\b${pair.replaceAll('.', '\\.')}(?!\\.?\\d)`).test(shown));
    expect(missing, `the reader sees: ${shown}`).toEqual([]);

    for (const folder of ['neosyringe', 'core', 'unplugin', 'cli', 'lsp']) {
      expect(line, folder).toContain(`(https://github.com/djodjonx/neosyringe/blob/main/packages/${folder}/CHANGELOG.md)`);
    }
  });

  // #479 A2
  it('0.4 to 0.5 sits above 0.3 to 0.4 and asks no code change', () => {
    const text = read(UPGRADING);
    const headings = text.split('\n').filter((line) => line.startsWith('## '));
    expect(headings[headings.indexOf('## 0.3 → 0.4') - 1]).toBe('## 0.4 → 0.5');
    expect(section(text, '0.4 → 0.5')).toContain('Nothing to change in application code.');
  });

  // #479 A3
  it('0.4 to 0.5 moves the runtime and the plugin together', () => {
    const line = section(read(UPGRADING), '0.4 → 0.5').split('\n').find((text) => text.includes('together')) ?? '';
    expect(line).toContain('Upgrade runtime and plugin together: neosyringe 0.5.0 with plugin 0.8.0.');
  });

  // #479 A4
  it('0.4 to 0.5 tells a reader of analysisErrors what changed', () => {
    // The note may wrap over comment lines of a fenced block: they are read as one sentence.
    const note = section(read(UPGRADING), '0.4 → 0.5').replace(/\n#?\s*/g, ' ');
    expect(note).toContain('Plugin 0.8.0 changed NeoBuildError.analysisErrors: node and sourceFile are gone.');
    expect(note).toContain('Read origin, line and character instead.');
  });

  it('0.5 to 0.6 gives one install command with every package', () => {
    const commands = [...section(read(UPGRADING), '0.5 → 0.6').matchAll(/^npm install .*$/gm)].map(([line]) => line);
    expect(commands, 'npm refuses one package at a time with ERESOLVE').toHaveLength(1);
    for (const name of installedPackages()) expect(commands[0]?.split(' '), name).toContain(`${name}@latest`);
    expect(section(read(UPGRADING), '0.5 → 0.6')).toContain('ERESOLVE');
  });

  it('the 0.7 section gives one install command with every package', async () => {
    const { releaseSection, renameUnreleased } = await upgradingScript();
    const page = read(UPGRADING);
    for (const [label, text] of [['the page as it is', page], ['the page renamed', renameUnreleased?.(page) ?? '']] as const) {
      const commands = [...(releaseSection?.(text, '0.7') ?? '').matchAll(/^npm install .*$/gm)].map(([line]) => line);
      expect(commands, label).toHaveLength(1);
      for (const name of installedPackages()) expect(commands[0]?.split(' '), `${label}: ${name}`).toContain(`${name}@latest`);
    }
  });

  it('0.5 to 0.6 names the three declared entries a service cannot take', () => {
    const line = section(read(UPGRADING), '0.5 → 0.6').split('\n').find((text) => text.includes('`declareContainerTokens`')) ?? '';
    expect(line).toContain('`NEO_TOKEN_UNSUPPORTED`');
    for (const entry of ['an interface', 'a generic instance (`Repo<User>`)', 'a class you do not export']) expect(line, entry).toContain(entry);
    // The factory that takes its place is shown on the migration page.
    expect(line).toMatch(/\[[^\]]*useFactory[^\]]*\]\(\.\/migrate-from-other-di\.md#_3-bridge-and-extend\)/);
  });

  // #479 A5
  it('the page imports no core package', () => {
    const text = read(UPGRADING);
    expect(text).not.toBe('');
    expect(text).not.toMatch(/(?:\bfrom|\bimport|\bimport\(|\brequire\()\s*['"]@djodjonx\/neosyringe-core/);
  });

  // #479 A6
  it('the Core API callers block is in the internal rows', () => {
    const table = read('contributing/release/breaking-changes.md');
    const internal = table.slice(table.lastIndexOf('\n## ') + 1);
    expect(internal.split('\n')[0]).toBe('## Internal rows');
    const block = internal.split('Core API callers:')[1]?.split('```')[1] ?? '';
    for (const moved of [
      '// reservedNamesOf moves from core/generator to core/analyzer, next to collectTokenEntries.',
      "import { collectTokenEntries, reservedNamesOf } from '@djodjonx/neosyringe-core/analyzer';",
      'writeTokensManifest({ entries, packageRoot, contractVersion });',
      '// GetImport takes a ClassReference, not a ts.Symbol.',
      '// An AnalysisError is plain data: origin, line and character, no node and no sourceFile.',
      '// before: new Generator(graph, false, outputDir, true)',
      'const generator = new Generator(graph, { outputDir, debugHelpers: true });',
    ]) {
      expect(block, moved).toContain(moved);
    }
    const page = read(UPGRADING);
    expect(page).not.toContain('Core API callers');
    expect(page).not.toContain('new Generator(');
  });

  // #479 A7
  it('the version check names the missing step', async () => {
    const check = await versionCheck();
    const page = '# Upgrading\n\n```md\n## 0.5 → 0.6\n```\n\n## 0.4 → 0.5\n\n## 0.3 → 0.4\n\n## Steps\n';

    // The current minor, at any patch: nothing to say. The heading in the fence does not count.
    expect(check?.(page, '0.5.0')).toEqual([]);
    expect(check?.(page, '0.5.7')).toEqual([]);

    const next = check?.(page, '0.6.0');
    expect(next).toHaveLength(1);
    expect(next?.[0]).toContain('0.5 → 0.6');
    expect(next?.[0]).toContain(UPGRADING);

    // A manifest behind the newest section, a new major, and a page with no version heading.
    expect(check?.(page, '0.4.0')).toHaveLength(1);
    expect(check?.('## 0.8 → 0.9\n', '1.0.0')?.[0]).toContain('0.9 → 1.0');
    for (const empty of ['', '# Upgrading\n\n## Steps\n']) {
      const problems = check?.(empty, '0.5.0');
      expect(problems).toHaveLength(1);
      expect(problems?.[0]).toContain(UPGRADING);
    }
  });

  // #479 A7
  it('the newest section reaches the minor of the runtime manifest', async () => {
    const check = await versionCheck();
    const manifest = JSON.parse(read('packages/neosyringe/package.json')) as { version: string };
    expect(check?.(read(UPGRADING), manifest.version)).toEqual([]);
  });

  // #479 A8
  it('the release guide asks for the upgrading section on a new minor', () => {
    const release = read('RELEASE.md');
    const guide = release.slice(release.indexOf('\n## 3.'), release.indexOf('\n## 4.'));
    const paragraph = guide.split('\n\n').find((text) => text.includes(UPGRADING)) ?? '';
    expect(paragraph).toContain('monte la version mineure du runtime');
    expect(paragraph).toContain('pull request de release');
    expect(paragraph).toContain('juste avant la fusion');
  });

  it('the release guide says the upgrading text is written on main', () => {
    const release = read('RELEASE.md');
    const guide = release.slice(release.indexOf('\n## 3.'), release.indexOf('\n## 4.'));
    const paragraph = guide.split('\n\n').find((text) => text.includes(UPGRADING)) ?? '';
    for (const words of ["s'écrit sur `main`", 'sous `## Unreleased`', 'avec chaque rupture', 'seul ce titre est renommé']) {
      expect(paragraph).toContain(words);
    }
    expect(paragraph).not.toContain("s'écrit sur la pull request de release");
  });

  it('RELEASE.md section 3 lists the steps of the release pull request in order', () => {
    const release = read('RELEASE.md');
    const guide = release.slice(release.indexOf('\n## 3.'), release.indexOf('\n## 4.'));
    const lists = guide.split('\n\n').filter((block) => block.startsWith('1. '));
    expect(lists, 'one numbered list').toHaveLength(1);
    const steps = (lists[0] ?? '').split('\n');
    const expected = [
      ['Ne fusionnez plus rien sur `main`'],
      ['release-please', 'à jour'],
      ['gh pr checkout'],
      ['section 6', 'gh pr view', 'changelog-ids.mjs'],
      ['`## Unreleased`', '`## X.Y → X.Y`', 'version mineure'],
      ['`Since: unreleased`'],
      ['git commit', 'git push'],
      ['gh pr edit'],
      ['checks requis'],
      ['`pnpm release:gate`', 'cette révision', 'commentaire'],
      ['Relisez'],
      ['Fusionnez'],
    ];
    expect(steps, 'one line per step').toHaveLength(expected.length);
    expected.forEach((words, index) => {
      expect(steps[index]?.startsWith(`${index + 1}. `), `step ${index + 1} is numbered`).toBe(true);
      for (const word of words) expect(steps[index], `step ${index + 1}`).toContain(word);
    });
    const redo = guide.split('\n\n').find((block) => block.startsWith('Un push sur `main`')) ?? '';
    for (const words of ['efface', 'étapes 3 et suivantes', 'refaites']) expect(redo).toContain(words);
  });

  it('the sidebar links Upgrading', async () => {
    const config = read('docs/.vitepress/config.ts');
    const { default: site } = await import('../../docs/.vitepress/config');
    const theme = (site as unknown as { themeConfig: { nav: unknown; sidebar: unknown } }).themeConfig;
    const entry = '{"text":"Upgrading","link":"/guide/upgrading"}';
    // One entry in the sidebar, none in the nav.
    expect(JSON.stringify(theme.sidebar).split(entry).length - 1, 'the sidebar').toBe(1);
    expect(JSON.stringify(theme.nav).split(entry).length - 1, 'the nav').toBe(0);
    expect(config).not.toContain('/guide/migration');
    expect(config).not.toContain('Migrating to Strict Contracts');
  });

  it('nothing names docs/guide/migration.md', () => {
    expect(existsSync(path.join(root, OLD_PAGE)), `${OLD_PAGE} is gone`).toBe(false);
    const files = [...textFiles('docs'), ...textFiles('contributing'), 'RELEASE.md'];
    expect(files.length).toBeGreaterThan(300);
    expect(files.filter((file) => read(file).includes(OLD_PAGE))).toEqual([]);
    // The script names the old path once: the fallback of the base. Its header comment names the new file.
    const script = read('scripts/ci/pr-title.mjs').split('\n');
    expect(script.filter((line) => line.includes(OLD_PAGE))).toHaveLength(1);
    expect(script.filter((line) => line.startsWith('//')).join('\n')).toContain('contributing/release/breaking-changes.md');
    expect(script.filter((line) => line.startsWith('//')).join('\n')).not.toContain(OLD_PAGE);
  });
});
