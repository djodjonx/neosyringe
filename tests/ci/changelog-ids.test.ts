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
    const files = Object.fromEntries(
      Object.entries(changelogs()).map(([name, text]) => [name, withNextMinor(name, text)]),
    );
    for (const [name, text] of Object.entries(files)) {
      expect(versionSections(text)[0], name).toContain(`-v${RELEASES[name]}...`);
      expect(versionSections(text)[0], name).toContain('[MG-45]');
    }
    expect(releaseIds(files)).toEqual(IDS);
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
