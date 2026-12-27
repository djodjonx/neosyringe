import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// #69: the notes of the release of 2026-12-17 list every breaking change with its `MG-nn` id.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

/** The version of each package in the release of 2026-12-17. */
const RELEASES: Record<string, string> = {
  neosyringe: '0.4.0',
  core: '4.0.0',
  unplugin: '0.7.0',
  cli: '0.5.0',
  lsp: '0.5.0',
  ui: '0.3.0',
  'vscode-extension': '0.3.0',
};
/** The packages that the squash commit of #64 changed. */
const DELIVERY = ['cli', 'core', 'lsp', 'neosyringe', 'ui', 'unplugin'];
const LINK = '([#64](https://github.com/djodjonx/neosyringe/issues/64))';
const IDS = Array.from({ length: 44 }, (_, index) => `MG-${String(index + 1).padStart(2, '0')}`);

type Changelogs = Record<string, string>;

function changelogs(): Changelogs {
  return Object.fromEntries(
    Object.keys(RELEASES).map((name) => [name, read(`packages/${name}/CHANGELOG.md`)]),
  );
}

const versionSections = (text: string): string[] => text.split(/^(?=## )/m).filter((part) => part.startsWith('## '));

/** The section of a release, found by the start of its heading, wherever it stands in the file. */
function releaseSection(name: string, text: string): string {
  const found = versionSections(text).find((section) => section.startsWith(`## [${RELEASES[name]}]`));
  if (!found) throw new Error(`packages/${name}/CHANGELOG.md has no section ${RELEASES[name]}`);
  return found;
}

/** The entries under « ⚠ BREAKING CHANGES » of one version section. */
function breakingLines(section: string): string[] {
  return section
    .split(/^(?=### )/m)
    .filter((part) => part.startsWith('### ⚠ BREAKING CHANGES'))
    .flatMap((part) => part.split('\n').filter((line) => line.startsWith('* ')));
}

/** The ids of the breaking entries of the seven release sections. */
function releaseIds(files: Changelogs): string[] {
  const found = Object.entries(files)
    .flatMap(([name, text]) => breakingLines(releaseSection(name, text)))
    .flatMap((line) => [...line.matchAll(/\[(MG-\d+)\]/g)].map((match) => match[1] ?? ''));
  return [...new Set(found)].sort();
}

/** `text` with the section that release-please would put above the release at the next minor. */
function withNextMinor(name: string, text: string): string {
  const release = RELEASES[name] ?? '';
  const component = releaseSection(name, text).match(/compare\/([a-z-]+)-v/)?.[1];
  const [major, minor] = release.split('.').map(Number);
  const next = `${major}.${(minor ?? 0) + 1}.0`;
  const compare = `https://github.com/djodjonx/neosyringe/compare/${component}-v${release}...${component}-v${next}`;
  const section = `## [${next}](${compare}) (2026-12-22)\n\n\n### ⚠ BREAKING CHANGES\n\n* **core:** [MG-45] a later break\n\n\n`;
  return text.replace(`## [${release}]`, () => `${section}## [${release}]`);
}

/** A section that release-please puts above the release is read where it was put, and changes no id. */
function expectNoIdFromASectionAbove(published: Changelogs): void {
  const files = Object.fromEntries(
    Object.entries(published).map(([name, text]) => [name, withNextMinor(name, text)]),
  );
  for (const [name, text] of Object.entries(files)) {
    // Just before the release section: later releases may stand above both.
    const sections = versionSections(text);
    const above = sections[sections.indexOf(releaseSection(name, text)) - 1];
    expect(above, name).toContain(`-v${RELEASES[name]}...`);
    expect(above, name).toContain('[MG-45]');
  }
  expect(releaseIds(files)).toEqual(IDS);
}

/** The version `step` minors after the release of the package. */
function laterVersion(name: string, step: number): string {
  const [major, minor] = (RELEASES[name] ?? '').split('.').map(Number);
  return `${major}.${(minor ?? 0) + step}.0`;
}

/** `text` with one more release on top, in the shape release-please writes: breaking lines, no id. */
function withLaterRelease(name: string, text: string, step: number): string {
  const component = releaseSection(name, text).match(/compare\/([a-z-]+)-v/)?.[1];
  const [from, to] = [laterVersion(name, step - 1), laterVersion(name, step)];
  const compare = `https://github.com/djodjonx/neosyringe/compare/${component}-v${from}...${component}-v${to}`;
  const commit = '([34acbf8](https://github.com/djodjonx/neosyringe/commit/34acbf880825b5e49df910cc8060981fd6227c65))';
  const section = [
    `## [${to}](${compare}) (2026-12-23)\n\n`,
    '### ⚠ BREAKING CHANGES\n\n* **core:** pass one options object to the generator\n',
    `### Features\n\n* **binding:** pick the compiler binding by TypeScript version ${commit}\n\n`,
  ].join('\n');
  return text.replace(/^## /m, () => `${section}## `);
}

/** The changelogs once `count` later releases stand above everything they already hold. */
function withLaterReleases(count: number): Changelogs {
  const steps = Array.from({ length: count }, (_, index) => index + 1);
  return Object.fromEntries(Object.entries(changelogs()).map(([name, text]) => [
    name,
    steps.reduce((current, step) => withLaterRelease(name, current, step), text),
  ]));
}

describe('the notes of the release of 2026-12-17', () => {
  it('each id MG-01 to MG-44 is in a breaking section and none lacks a row', () => {
    const files = changelogs();
    const found = releaseIds(files);
    const missing = IDS.filter((id) => !found.includes(id));
    expect(missing, `ids in no breaking section of the release: ${missing.join(', ')}`).toEqual([]);

    const features = `## [4.0.0] x\n\n### Features\n\n* [MG-01] not a breaking entry\n`;
    expect(releaseIds({ core: features }), '« Features » does not count').toEqual([]);

    const rows = read('contributing/release/breaking-changes.md')
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .flatMap((line) => line.match(/MG-\d+/g) ?? []);
    const everyChangelog = readdirSync(path.join(root, 'packages'))
      .map((name) => read(`packages/${name}/CHANGELOG.md`));
    const unknown = everyChangelog
      .flatMap(versionSections)
      .flatMap(breakingLines)
      .flatMap((line) => line.match(/MG-\d+/g) ?? [])
      .filter((id) => !rows.includes(id));
    expect(unknown, 'ids with no row in contributing/release/breaking-changes.md').toEqual([]);
  });

  it('a section put above the release changes no id', () => {
    expectNoIdFromASectionAbove(changelogs());
  });

  it('a section put above the release changes no id when later releases already stand on top', () => {
    for (const count of [1, 2]) {
      const published = withLaterReleases(count);
      const top = versionSections(published.neosyringe ?? '')[0];
      expect(top, 'the later release is on top').toContain(`...neosyringe-v${laterVersion('neosyringe', count)})`);
      expectNoIdFromASectionAbove(published);
    }
  });

  it('the six packages of the global delivery link it', () => {
    const files = changelogs();
    const silent = DELIVERY.filter((name) => !releaseSection(name, files[name] ?? '').includes(LINK));
    expect(silent, 'packages whose release section does not link #64').toEqual([]);
  });

  it('every breaking line of the release sections carries an id', () => {
    const bare = Object.entries(changelogs()).flatMap(([name, text]) => {
      const lines = breakingLines(releaseSection(name, text));
      expect(lines.length, `${name} has breaking entries`).toBeGreaterThan(0);
      return lines.filter((line) => !/\[MG-\d{2}\]/.test(line)).map((line) => `${name}: ${line}`);
    });
    expect(bare).toEqual([]);
  });

  it('RELEASE.md asks for the id in the title and in the release review', () => {
    const release = read('RELEASE.md');
    const section = (number: number): string[] =>
      (versionSections(release).find((part) => part.startsWith(`## ${number}.`)) ?? '').split('\n');

    const title = section(2).filter((line) => line.includes('feat(core)!: [MG-nn]') && line.includes('release-please'));
    expect(title, 'section 2: the title of a breaking pull request carries its id').toHaveLength(1);

    const review = section(3).filter((line) =>
      ['ligne de rupture', 'CHANGELOG.md', '[MG-nn]'].every((word) => line.includes(word)));
    expect(review, 'section 3: the review of the release pull request checks the ids').toHaveLength(1);
  });
});

// #573: a breaking line published after 2026-12-25 starts with its `[MG-nn]`, and one command corrects the release pull request.

const command = path.join(root, 'scripts/ci/changelog-ids.mjs');
const CORRECTIONS = 'contributing/release/changelog-corrections.json';

/** The version of each package published on 2026-12-25: the sections up to it are not judged. */
const PUBLISHED: Record<string, string> = {
  neosyringe: '0.6.0',
  core: '4.2.0',
  unplugin: '0.9.0',
  cli: '0.7.0',
  lsp: '0.7.0',
  ui: '0.4.1',
  'vscode-extension': '0.5.0',
};

/** Numeric: 0.10.0 is above 0.9.0. */
function isNewer(version: string, than: string): boolean {
  return version.localeCompare(than, 'en', { numeric: true }) > 0;
}

/** The breaking lines with no leading id in the sections newer than what is published. */
function bareNewerLines(files: Changelogs): string[] {
  return Object.entries(files).flatMap(([name, text]) => versionSections(text)
    .filter((section) => isNewer(section.match(/^## \[?(\d+\.\d+\.\d+)/)?.[1] ?? '', PUBLISHED[name] ?? ''))
    .flatMap(breakingLines)
    .filter((line) => !/^\* (\*\*[^*]+:\*\* )?\[MG-\d+\]/.test(line))
    .map((line) => `${name}: ${line}`));
}

// Cut from the changelogs of the release pull request #556.

const OVERRIDE = 'a test override in either spelling of a class reaches every consumer';
const READS = 'a class token is answered from the reads of its container';
const PROVIDER = 'check a provider against a token held by a const or an object';
const GENERIC = 'a generic class token stands for its default type arguments';
const LINKED = 'refuse linked built declarations with no manifest in every tool';
const PARTIAL = 'a container reports the refused registrations of the partials it extends';
const COPY = 'call the function of a partial when a copy of it would lose a name';

/** A line of #556, before and after the command. */
type Line = (id: string, text: string) => string;
const before: Line = (id, text) => (id === 'MG-59' || id === 'MG-60' ? `${text} (${id})` : text);
const after: Line = (id, text) => `[${id}] ${text}`;

const commit = (sha: string): string => `([${sha}](https://github.com/djodjonx/neosyringe/commit/${sha}0000000000000000000000000000000000))`;

function heading(component: string, from: string, to: string, date: string): string {
  return `## [${to}](https://github.com/djodjonx/neosyringe/compare/${component}-v${from}...${component}-v${to}) (${date})\n\n\n`;
}

/** The published section under the release: a bare line, and a line that the list holds. Both stay. */
function publishedSection(component: string, from: string, to: string): string {
  return `${heading(component, from, to, '2026-12-25')}### ⚠ BREAKING CHANGES\n\n* **core:** check the shape of an abstract class token\n\n`
    + `### Bug Fixes\n\n* **core:** ${READS} (MG-59) ${commit('976be9e')}\n`;
}

function coreSection(line: Line): string {
  return `${heading('neosyringe-core', '4.2.0', '4.3.0', '2026-12-27')}### ⚠ BREAKING CHANGES\n
* **core:** ${line('MG-60', OVERRIDE)}
* **core:** ${line('MG-59', READS)}
* **core:** ${line('MG-58', PROVIDER)}
* **core:** ${line('MG-57', GENERIC)}
* **core:** ${line('MG-55', LINKED)}
* **core:** ${line('MG-56', PARTIAL)}
* **generator:** ${line('MG-53', COPY)}

### Features

* **core:** accept useValue on a property token ${commit('dadf1be')}


### Bug Fixes

* **core:** ${line('MG-59', READS)} ${commit('976be9e')}
* **core:** ${line('MG-56', PARTIAL)} ${commit('855ec56')}
* **core:** ${line('MG-57', GENERIC)} ${commit('3b802f2')}
* **core:** ${line('MG-60', OVERRIDE)} ${commit('35f7aac')}
* **core:** ${line('MG-58', PROVIDER)} ${commit('b4fc4f1')}
* **core:** read a late class safely on a miss ${commit('c382bd3')}
* **core:** ${line('MG-55', LINKED)} ${commit('4d42a55')}
* **generator:** ${line('MG-53', COPY)} ${commit('d94239d')}

`;
}

function runtimeSection(line: Line): string {
  return `${heading('neosyringe', '0.6.0', '0.7.0', '2026-12-27')}### ⚠ BREAKING CHANGES\n
* **core:** ${line('MG-60', OVERRIDE)}
* **core:** ${line('MG-59', READS)}

### Bug Fixes

* **core:** ${line('MG-59', READS)} ${commit('976be9e')}
* **core:** ${line('MG-60', OVERRIDE)} ${commit('35f7aac')}

`;
}

function pluginSection(line: Line): string {
  return `${heading('neosyringe-plugin', '0.9.0', '0.10.0', '2026-12-27')}### ⚠ BREAKING CHANGES\n
* **core:** ${line('MG-59', READS)}
* **core:** ${line('MG-58', PROVIDER)}
* **plugin:** [MG-54] webpack and Rspack put the errors of a wrong resolve call on the compilation.
* **core:** ${line('MG-56', PARTIAL)}

### Bug Fixes

* **core:** ${line('MG-59', READS)} ${commit('976be9e')}
* **core:** ${line('MG-56', PARTIAL)} ${commit('855ec56')}
* **core:** ${line('MG-58', PROVIDER)} ${commit('b4fc4f1')}

`;
}

function release556(line: Line): Changelogs {
  return {
    core: `# @djodjonx/neosyringe-core\n\n${coreSection(line)}${publishedSection('neosyringe-core', '4.1.0', '4.2.0')}`,
    neosyringe: `# @djodjonx/neosyringe\n\n${runtimeSection(line)}${publishedSection('neosyringe', '0.5.0', '0.6.0')}`,
    unplugin: `# @djodjonx/neosyringe-plugin\n\n${pluginSection(line)}${publishedSection('neosyringe-plugin', '0.8.0', '0.9.0')}`,
  };
}

/** The body of the release pull request: one block for each package. */
function body556(line: Line): string {
  const block = (name: string, section: string): string => `<details><summary>${name}</summary>\n\n${section}</details>\n\n`;
  return `:robot: I have created a release *beep* *boop*\n---\n\n\n${block('neosyringe: 0.7.0', runtimeSection(line))}`
    + `${block('neosyringe-core: 4.3.0', coreSection(line))}${block('neosyringe-plugin: 0.10.0', pluginSection(line))}`
    + '---\nThis PR was generated with Release Please.\n';
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

/** A directory that holds these changelogs, as a checkout of the release branch does. */
function checkout(files: Changelogs): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-changelog-ids-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.join(dir, 'packages', name), { recursive: true });
    writeFileSync(path.join(dir, 'packages', name, 'CHANGELOG.md'), text);
  }
  return dir;
}

function written(dir: string, names: string[]): Changelogs {
  return Object.fromEntries(names.map((name) => [name, readFileSync(path.join(dir, 'packages', name, 'CHANGELOG.md'), 'utf8')]));
}

function correct(dir: string, args: string[] = []) {
  return spawnSync(process.execPath, [command, ...args], { cwd: dir, encoding: 'utf8' });
}

describe('the ids of the next release notes', () => {
  it('the command corrects the newest sections only and a second run changes nothing', () => {
    const fixtures = release556(before);
    const dir = checkout(fixtures);
    for (const run of ['first', 'second']) {
      const result = correct(dir);
      expect(result.stderr, run).toBe('');
      expect(result.status, run).toBe(0);
      expect(written(dir, Object.keys(fixtures)), run).toEqual(release556(after));
    }
  });

  it('the command corrects the body file', () => {
    // GitHub keeps the CRLF of a body edited on the site: the command leaves each line end as it was.
    for (const end of ['\n', '\r\n']) {
      const dir = checkout(release556(before));
      const body = path.join(dir, 'body.md');
      writeFileSync(body, body556(before).replaceAll('\n', end));
      const result = correct(dir, ['--body', body]);
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(readFileSync(body, 'utf8')).toBe(body556(after).replaceAll('\n', end));
    }
    const dir = checkout(release556(before));
    for (const args of [['--body'], ['--body', path.join(dir, 'missing.md')]]) {
      const result = correct(dir, args);
      expect(result.stderr, args.join(' ')).toContain('cannot read the body file');
      expect(result.status, args.join(' ')).toBe(1);
    }
  });

  it('the command exits 1 and names a breaking line it cannot correct', () => {
    const bare = [
      '* **core:** an unknown change (MG-61)',
      '* a bare line with no scope',
      '* **core:** an id [MG-62] in the middle',
    ];
    const section = (lines: string[]): string => `${heading('neosyringe-core', '4.2.0', '4.3.0', '2026-12-27')}### ⚠ BREAKING CHANGES\n\n${lines.join('\n')}\n\n`;
    const text = section([...bare, '* [MG-29] a named line with no scope', `* **core:** ${PARTIAL}`]);
    const dir = checkout({ core: text });
    const body = path.join(dir, 'body.md');
    writeFileSync(body, `<details>\n\n${section(['* a bare line of the body only'])}</details>\n`);
    const result = correct(dir, ['--body', body]);
    expect(result.stderr).toBe(
      [...bare.map((line) => `packages/core/CHANGELOG.md: no [MG-nn] on the breaking line "${line}"\n`),
        `${body}: no [MG-nn] on the breaking line "* a bare line of the body only"\n`].join(''),
    );
    expect(result.status).toBe(1);
    expect(written(dir, ['core']).core, 'the listed line is corrected all the same').toContain(`* **core:** [MG-56] ${PARTIAL}\n`);

    const empty = correct(checkout({}));
    expect(empty.stderr).toContain('no packages/*/CHANGELOG.md under');
    expect(empty.status).toBe(1);
  });

  it('newer breaking lines carry their id once the command ran', () => {
    expect(bareNewerLines(changelogs()), 'the repository').toEqual([]);

    const fixtures = release556(before);
    const count = (name: string): number => bareNewerLines(fixtures).filter((line) => line.startsWith(`${name}: `)).length;
    expect([count('core'), count('neosyringe'), count('unplugin')]).toEqual([7, 2, 3]);

    const dir = checkout(fixtures);
    expect(correct(dir).status).toBe(0);
    expect(bareNewerLines(written(dir, Object.keys(fixtures)))).toEqual([]);

    const list: unknown = existsSync(path.join(root, CORRECTIONS)) ? JSON.parse(read(CORRECTIONS)) : [];
    const entries = [
      ['MG-53', COPY], ['MG-55', LINKED], ['MG-56', PARTIAL], ['MG-57', GENERIC],
      ['MG-58', PROVIDER], ['MG-59', READS], ['MG-60', OVERRIDE],
    ] as const;
    expect(list).toEqual(entries.map(([id, text]) => ({ old: before(id, text), new: after(id, text) })));
  });

  it('RELEASE.md says the check, the command and both ways', () => {
    const release = read('RELEASE.md');
    const section = (number: number): string =>
      versionSections(release).find((part) => part.startsWith(`## ${number}.`)) ?? '';

    const rule = section(2).split('\n').find((line) => line.includes('feat(core)!: [MG-nn]')) ?? '';
    expect(rule, 'section 2: the check exists').toContain('`pr-title` refuse');
    expect(section(2)).not.toContain('`pr-title` ne l\'exige pas');

    const review = section(3).split('\n').find((line) => line.includes('ligne de rupture')) ?? '';
    expect(review, 'section 3: the command').toContain('scripts/ci/changelog-ids.mjs');

    const ways = section(6);
    expect(ways).toContain('BEGIN_COMMIT_OVERRIDE');
    expect(ways).toContain('un seul commit');
    expect(ways).toContain(CORRECTIONS);
    expect(ways).toContain('Ne réécrivez jamais `main`');
    const steps = ['gh pr checkout', 'node scripts/ci/changelog-ids.mjs --body', 'git commit', 'git push', 'gh pr edit'];
    const places = steps.map((step) => ways.indexOf(step));
    expect(places.every((place) => place >= 0), `section 6 holds ${steps.join(', ')}`).toBe(true);
    expect(places, 'in this order').toEqual([...places].sort((a, b) => a - b));
  });
});
