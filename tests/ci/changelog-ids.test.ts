import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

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
