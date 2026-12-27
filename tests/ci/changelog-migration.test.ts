import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// neosyringe: dossier-test
// B10 (topic 08): the candidate changelog covers stages A to H with the commits each entry comes from, and every breaking
// entry has a migration row and the other way round. The rows of the strict contracts of the base (the disposable transient
// captured by a singleton) keep no id on purpose: only the ids `MG-nn` are cross-checked. The hand-built objects, the copied
// context, the async `destroy()` and the symbol-only capture come from stages E and F and carry one.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** The table of the breaking changes: a contributor file, not a page of the site. */
const TABLE = 'contributing/release/breaking-changes.md';
const STAGES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const PACKAGES = [
  '@djodjonx/neosyringe',
  '@djodjonx/neosyringe-core',
  '@djodjonx/neosyringe-plugin',
  '@djodjonx/neosyringe-cli',
  '@djodjonx/neosyringe-lsp',
  '@djodjonx/neosyringe-ui',
];

function read(file: string): string {
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch {
    return '';
  }
}

/** The text of `## Stage X: ...` up to the next level-2 heading. */
function stageText(changelog: string, stage: string): string {
  const start = changelog.search(new RegExp(`^## Stage ${stage}: `, 'm'));
  if (start < 0) return '';
  const rest = changelog.slice(start + 1);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** The entries of a stage: the `- ` lines. */
function entriesOf(text: string): string[] {
  return text.split('\n').filter((line) => line.startsWith('- '));
}

function breakingIds(changelog: string): string[] {
  return changelog
    .split('\n')
    .filter((line) => line.startsWith('- ') && line.includes('**Breaking**'))
    .flatMap((line) => [...line.matchAll(/\[(MG-\d+)\]/g)].map((match) => match[1] ?? ''));
}

function migrationIds(migration: string): string[] {
  return migration
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .flatMap((line) => [...line.matchAll(/\((MG-\d+)\)/g)].map((match) => match[1] ?? ''));
}

describe('B10 changelog and migration', () => {
  it('B10 changelog covers stages A-H packages', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    expect(changelog).not.toBe('');
    expect(changelog).not.toMatch(/\bv?\d+\.\d+\.\d+\b/);
    const mentioned = new Set<string>();
    for (const stage of STAGES) {
      const text = stageText(changelog, stage);
      expect(text, `stage ${stage}`).not.toBe('');
      const entries = entriesOf(text);
      expect(entries.length, `stage ${stage}`).toBeGreaterThan(0);
      for (const entry of entries) {
        // Each entry names the commits it comes from, or says that the commit does not exist yet.
        expect(entry, entry).toMatch(/\((?:`[0-9a-f]{7}`(?:, `[0-9a-f]{7}`)*|this change)\)|`[0-9a-f]{7}`|\(this change\)/);
      }
      for (const name of PACKAGES) if (text.includes(`\`${name}\``)) mentioned.add(name);
    }
    expect([...mentioned].sort()).toEqual([...PACKAGES].sort());
    expect(stageText(changelog, 'H')).toContain('workspace-consumer');
    expect(stageText(changelog, 'H')).toContain('node:http');
  });

  it('B10 breaking-changes.md holds MG-01 to MG-60', () => {
    const ids = [...new Set([...read(TABLE).matchAll(/MG-\d+/g)].map((match) => match[0]))].sort();
    expect(ids).toEqual(Array.from({ length: 60 }, (_, index) => `MG-${String(index + 1).padStart(2, '0')}`));
  });

  it('B10 every breaking MG entry has a migration row and back, MG-01 to MG-60', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entries = breakingIds(changelog);
    const rows = migrationIds(migration);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    expect(new Set(entries).size).toBe(entries.length);
    expect(new Set(rows).size).toBe(rows.length);
    expect([...entries].sort()).toEqual([...rows].sort());
    expect(entries.sort()).toEqual(['MG-01', 'MG-02', 'MG-03', 'MG-04', 'MG-05', 'MG-06', 'MG-07', 'MG-08', 'MG-09', 'MG-10', 'MG-11', 'MG-12', 'MG-13', 'MG-14', 'MG-15', 'MG-16', 'MG-17', 'MG-18', 'MG-19', 'MG-20', 'MG-21', 'MG-22', 'MG-23', 'MG-24', 'MG-25', 'MG-26', 'MG-27', 'MG-28', 'MG-29', 'MG-30', 'MG-31', 'MG-32', 'MG-33', 'MG-34', 'MG-35', 'MG-36', 'MG-37', 'MG-38', 'MG-39', 'MG-40', 'MG-41', 'MG-42', 'MG-43', 'MG-44', 'MG-45', 'MG-46', 'MG-47', 'MG-48', 'MG-49', 'MG-50', 'MG-51', 'MG-52', 'MG-53', 'MG-54', 'MG-55', 'MG-56', 'MG-57', 'MG-58', 'MG-59', 'MG-60']);
  });

  it('B10 MG-38 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-38]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('@djodjonx/neosyringe-plugin');
    // the changelog names no x.y.z version (see 'B10 changelog covers stages A-H packages')
    expect(entry[0]).toContain('>=22.12');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-38)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('>=22.12.0');
  });

  it('B10 MG-39 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-39]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('@djodjonx/neosyringe-plugin');
    expect(entry[0]).toContain('peerDependencies');
    expect(entry[0]).toContain('@djodjonx/neosyringe`');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-39)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('ERESOLVE');
    expect(row[0]).toContain('--legacy-peer-deps');
    expect(row[0]).toContain('@djodjonx/neosyringe');
  });

  it('B10 MG-40 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-40]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_MULTI_REQUIRES_RESOLVE_ALL');
    expect(entry[0]).toContain('multi: true');
    expect(entry[0]).toContain('resolveAll');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-40)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('NEO_MULTI_REQUIRES_RESOLVE_ALL');
    expect(row[0]).toContain('undefined');
    expect(row[0]).toContain('resolveAll');
  });

  it('B10 MG-41 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-41]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(entry[0]).toContain('provider');
    expect(entry[0]).toContain('useFactory: true');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-41)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(row[0]).toContain('provider');
    expect(row[0]).toContain('useFactory: true');
  });

  it('B10 MG-42 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-42]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(entry[0]).toContain('class expression');
    expect(entry[0]).toContain('provider');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-42)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(row[0]).toContain('class expression');
    expect(row[0]).toContain('provider');
  });

  it('B10 MG-44 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-44]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(entry[0]).toContain('unknown');
    expect(entry[0]).toContain('lifecyle');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-44)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(row[0]).toContain('unknown');
    expect(row[0]).toContain('lifecyle');
  });

  it('B10 MG-45 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-45]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('@djodjonx/neosyringe-core');
    expect(entry[0]).toContain('AnalysisContext');
    expect(entry[0]).toContain('TSContext.projectRoot');
    expect(entry[0]).toContain('runWithProjectRoot');
    expect(entry[0]).toContain('new TokenResolverService(checker, root');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-45)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('AnalysisContext');
    expect(row[0]).toContain('TSContext.projectRoot');
    expect(row[0]).toContain('runWithProjectRoot');
    expect(row[0]).toContain('new Analyzer');
    expect(row[0]).toContain('TypeError');
    expect(row[0]).toContain('new TokenResolverService(checker, root');
  });

  it('B10 MG-46 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['reservedNamesOf', 'collectTokenEntries', 'writeTokensManifest', 'GetImport', 'GraphValidationError', 'fileName'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-46]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('@djodjonx/neosyringe-core');
    for (const name of named) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-46)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
  });

  it('B10 MG-47 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['new Generator', 'GeneratorOptions', 'debugHelpers', 'directSymbolNames', 'EmitContext'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-47]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('@djodjonx/neosyringe-core');
    for (const name of named.slice(0, 4)) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-47)'));
    expect(row).toHaveLength(1);
    for (const name of named.slice(0, 4)) expect(row[0], `migration row names ${name}`).toContain(name);
  });

  it('B10 MG-48 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['analysisErrors', 'AnalysisError', 'origin', 'line', 'character', 'node', 'sourceFile'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-48]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('@djodjonx/neosyringe-plugin');
    for (const name of named) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-48)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    // The page of the site tells the same without the id: the errors of a failed build are plain data.
    const page = read('docs/guide/upgrading.md');
    expect(page).toContain('analysisErrors');
    expect(page).toContain('origin');
  });

  it('B10 MG-49 row and breaking entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    // What a project reads to know whether it must act, and what it does.
    const named = ['neosyringe-tsc-guard', 'tspc', 'npx ts-patch install'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-49]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-plugin', 'ts-patch@3', 'ts-patch@4']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-49)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    // The page of the site tells the same without the id.
    const page = read('docs/guide/upgrading.md');
    for (const name of named) expect(page, `upgrading.md names ${name}`).toContain(name);
  });

  it('B10 MG-50', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['NEO_TOKEN_UNSUPPORTED', 'declareContainerTokens', 'useFactory'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-50]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core', 'interface']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-50)'));
    expect(row).toHaveLength(1);
    for (const name of [...named, 'interface']) expect(row[0], `migration row names ${name}`).toContain(name);
    // The page of the site tells the same without the id.
    const page = read('docs/guide/upgrading.md');
    for (const name of named) expect(page, `upgrading.md names ${name}`).toContain(name);
  });

  it('B10 MG-51', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['unresolved-import', 'tsconfig', 'provider', 'optional', 'base class'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-51]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core', 'NEO_TOKEN_UNSUPPORTED']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-51)'));
    expect(row).toHaveLength(1);
    for (const name of [...named, 'NEO_TOKEN_UNSUPPORTED']) expect(row[0], `migration row names ${name}`).toContain(name);
    // The page of the site tells the same without the id.
    const page = read('docs/guide/upgrading.md');
    for (const name of ['unresolved-import', 'tsconfig', 'provider']) expect(page, `upgrading.md names ${name}`).toContain(name);
  });

  it('B10 MG-52', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['abstract class', 'type-mismatch', 'provider', 'type parameters', 'private'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-52]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-52)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    // The page of the site tells the same without the id.
    const page = read('docs/guide/upgrading.md');
    for (const name of ['abstract class', 'type-mismatch']) expect(page, `upgrading.md names ${name}`).toContain(name);
  });

  it('B10 MG-53', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['NEO_TOKEN_UNSUPPORTED', 'parent', 'type only', 'useInterface'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-53]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-53)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    // The page of the site tells the same without the id, in the section of the release to come, above the published steps.
    const page = read('docs/guide/upgrading.md');
    const start = page.indexOf('\n## Unreleased\n');
    const published = page.indexOf('\n## 0.5 → 0.6\n');
    expect(start, 'a section `## Unreleased`').toBeGreaterThanOrEqual(0);
    expect(start, 'above the newest published step').toBeLessThan(published);
    for (const name of named) expect(page.slice(start, published), `the section names ${name}`).toContain(name);
  });

  it('B10 MG-54', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['webpack', 'Rspack', 'stats.hasErrors()'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-54]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-plugin']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-54)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    const page = read('docs/guide/upgrading.md');
    const start = page.indexOf('\n## Unreleased\n');
    const published = page.indexOf('\n## 0.5 → 0.6\n');
    for (const name of named) expect(page.slice(start, published), `the section \`## Unreleased\` names ${name}`).toContain(name);
  });

  it.each([
    ['MG-55', ['linked', 'tokens manifest', 'check', 'tsc'], ['@djodjonx/neosyringe-core']],
    ['MG-56', ['partial', 'container', 'build'], ['@djodjonx/neosyringe-core', '@djodjonx/neosyringe-plugin']],
    ['MG-57', ['type arguments', 'useInterface', 'NEO_DUPLICATE_PROVIDER', 'manifest'], ['@djodjonx/neosyringe-core']],
    ['MG-58', ['type-mismatch', 'const', 'factory', 'provider'], ['@djodjonx/neosyringe-core']],
  ])('B10 %s', (id, named, packages) => {
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes(`**Breaking** [${id}]`));
    expect(entry).toHaveLength(1);
    for (const name of [...named, ...packages]) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes(`(${id})`));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    const page = read('docs/guide/upgrading.md');
    const unreleased = page.slice(page.indexOf('\n## Unreleased\n'), page.indexOf('\n## 0.5 → 0.6\n'));
    for (const name of named) expect(unreleased, `the section \`## Unreleased\` names ${name}`).toContain(name);
  });

  it('B10 MG-60 both spellings', () => {
    const named = ['override', 'overrideMany', 'useInterface', 'other-spelling', 'NEO_OVERRIDE_DUPLICATE'];
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-60]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-60)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    const page = read('docs/guide/upgrading.md');
    const unreleased = page.slice(page.indexOf('\n## Unreleased\n'), page.indexOf('\n## 0.5 → 0.6\n'));
    for (const name of ['override', 'useInterface', 'other-spelling']) expect(unreleased, `the section \`## Unreleased\` names ${name}`).toContain(name);
    expect(read('docs/api/container.md')).toContain('one token for `override` and `overrideMany`');
    const errors = read('docs/api/errors.md');
    for (const code of ['NEO_OVERRIDE_MULTI_UNSUPPORTED', 'NEO_OVERRIDE_ALIAS_UNSUPPORTED', 'NEO_OVERRIDE_DUPLICATE']) {
      const start = errors.indexOf(`\n## ${code}\n`);
      const section = errors.slice(start, errors.indexOf('\n## ', start + 1));
      expect(section, `${code} names both spellings`).toContain('useInterface<');
    }
  });

  it('B10 MG-57 accepts both spellings', () => {
    const lines = (file: string, start: string, id: string): string[] => read(file).split('\n').filter((line) => line.startsWith(start) && line.includes(id));
    const [entry = ''] = lines('contributing/release/candidate-changelog.md', '- ', '**Breaking** [MG-57]');
    const [row = ''] = lines(TABLE, '|', '(MG-57)');
    const upgrading = read('docs/guide/upgrading.md');
    const unreleased = upgrading.slice(upgrading.indexOf('\n## Unreleased\n'), upgrading.indexOf('\n## 0.5 → 0.6\n'));
    const [registering = ''] = lines('docs/guide/registering.md', 'A class with type parameters', 'useInterface');
    const [usage = ''] = lines('packages/neosyringe/USAGE.md', '- ', 'both spellings');
    const errors = read('docs/api/errors.md');
    const fix = '**Fix** (reason `other-spelling`): Write useInterface\\<T>() here, as the registration does: the container does not read the class or cannot name it. A class it can name is also read from the dependencies of a factory.';

    for (const [page, text] of Object.entries({ entry, row, unreleased, registering })) {
      expect(text, `${page} says the one case still refused`).toContain('cannot name');
      expect(text, `${page} refuses no other case`).not.toMatch(/stays `NEO_MISSING_PROVIDER`|stays refused|`\{ token: Box \}` is `NEO_MISSING_PROVIDER`/);
    }
    expect(usage, 'USAGE.md names the class with defaults').toContain('all defaults');
    expect(errors.split('\n').filter((line) => line === fix), 'the missing provider and the undeclared dependency').toHaveLength(2);
    expect(errors).not.toContain('or lists in the other spelling');
  });

  it('errors.md gives the fix of a class of an old container', () => {
    const declared = '**Fix** (reason `other-spelling`, a class of a `declareContainerTokens` parent): Write the class here, export it as a value from its module, or register it in this container.';
    expect(read('docs/api/errors.md').split('\n').filter((line) => line === declared)).toHaveLength(1);
  });

  it('errors.md names the abstract token mismatch', () => {
    const page = read('docs/api/errors.md');
    const start = page.indexOf('### Provider does not implement the interface');
    const section = page.slice(start, page.indexOf('\n### ', start + 4));
    for (const name of ['abstract class', 'private', 'protected', 'type parameters', 'factory']) {
      expect(section, `the section names ${name}`).toContain(name);
    }
  });

  it('errors.md every project', () => {
    const page = read('docs/api/errors.md');
    const section = page.slice(page.indexOf('## NEO_TOKEN_UNSUPPORTED'), page.indexOf('## NEO_TOKEN_COLLISION'));
    const paragraph = section.split('\n').find((line) => line.includes('`unresolved-import` is reported')) ?? '';
    expect(paragraph, 'the paragraph of the reason').not.toMatch(/^On a project of a `deno\.json`/);
    for (const name of ['tsconfig', 'deno.json', 'useExisting', 'base class']) expect(paragraph, `the paragraph names ${name}`).toContain(name);
    for (const name of ['<reason of the compiler>', '`module`', '`moduleResolution`']) expect(section, `the section names ${name}`).toContain(name);
  });

  it('errors.md cause', () => {
    const page = read('docs/api/errors.md');
    const section = page.slice(page.indexOf('## NEO_TOKEN_UNSUPPORTED'), page.indexOf('## NEO_TOKEN_COLLISION'));
    for (const name of ['`declared-entry`', 'declareContainerTokens', 'interface', 'generic class', 'export', 'useFactory']) {
      expect(section, `the section names ${name}`).toContain(name);
    }
  });

  it('B10 MG-43 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-43]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_TOKEN_UNSUPPORTED');
    expect(entry[0]).toContain('as const');
    expect(entry[0]).toContain('useInterface');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-43)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('NEO_TOKEN_UNSUPPORTED');
    expect(row[0]).toContain('as const');
    expect(row[0]).toContain('useInterface');
    // The new reason is listed with the others, and the registering guide says how a token object may be written.
    expect(read('docs/api/errors.md')).toContain('`interface-token-unfollowed`');
    expect(read('docs/guide/registering.md')).toContain('as const');
    // A cast over a real token object is followed, so no text lists "a member read through a cast" as refused.
    for (const text of [read('docs/guide/registering.md'), read('docs/api/errors.md'), entry[0] ?? '', row[0] ?? '']) {
      expect(text).not.toContain('read through a cast');
    }
  });

  it('B10 MG-31 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-31]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toMatch(/Node 20/);
    expect(entry[0]).toMatch(/>=22|22/);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-31)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toMatch(/Node 20/);
    expect(row[0]).toMatch(/22/);
  });

  it('B10 MG-32 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-32]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_FACTORY_RETURNED_PROMISE');
    expect(entry[0]).toMatch(/thenable/);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-32)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('NEO_FACTORY_RETURNED_PROMISE');
    expect(row[0]).toMatch(/thenable/);
  });

  it('B10 MG-33 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-33]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(entry[0]).toContain('definePartialConfig(...)');
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-33)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(row[0]).toContain('definePartialConfig(...)');
  });

  it('B10 MG-34 is a migration row and a breaking changelog entry', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-34]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_UNDECLARED_FACTORY_DEP');
    expect(entry[0]).toContain('dependencies');
    expect(entry[0]).toMatch(/resolveAll/);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-34)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('NEO_UNDECLARED_FACTORY_DEP');
    expect(row[0]).toContain('dependencies');
    expect(row[0]).toMatch(/resolveAll/);
  });

  it('B10 MG-35 migration row follows MG-34 and names the three fixes', () => {
    const migration = read(TABLE);
    const lines = migration.split('\n');
    const rows = lines.filter((line) => line.startsWith('|') && line.includes('(MG-35)'));
    expect(rows).toHaveLength(1);
    const row = rows[0] ?? '';
    const previous = lines.findIndex((line) => line.startsWith('|') && line.includes('(MG-34)'));
    expect(previous).toBeGreaterThanOrEqual(0);
    expect(lines.indexOf(row)).toBeGreaterThan(previous);
    expect(row).toContain('NEO_MISSING_PROVIDER');
    expect(row).toContain('compatible');
    expect(row).toContain('NEO_UNKNOWN_CONTAINER');
    // The third fix: type the receiver `Container` to keep the warning.
    const doCell = row.split('|')[3] ?? '';
    expect(doCell).toMatch(/`Container`/);
  });

  it('B10 MG-35 breaking changelog entry keeps its facts and drops the no-MG-row sentence', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-35]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_MISSING_PROVIDER');
    expect(entry[0]).toContain('compatible');
    expect(entry[0]).toContain('typeof');
    expect(entry[0]).toContain('NEO_UNKNOWN_CONTAINER');
    expect(entry[0]).not.toContain('It adds no `MG` row');
  });

  it('B10 an id with no counterpart is reported in either direction', () => {
    const changelog = ['## Stage A: x', '- **Breaking** [MG-01] one (`abcdef0`).', '- plain entry [MG-09] (`abcdef1`).'].join('\n');
    const migration = ['| Before | Now | Do |', '|---|---|---|', '| a (MG-01) | b | c |', '| d (MG-02) | e | f |'].join('\n');
    expect(breakingIds(changelog)).toEqual(['MG-01']);
    expect(migrationIds(migration)).toEqual(['MG-01', 'MG-02']);
    expect(migrationIds(migration).filter((id) => !breakingIds(changelog).includes(id))).toEqual(['MG-02']);
  });

  it('B10 the disposable transient row of the base keeps no id, the rows that stages E and F added to the table carry one', () => {
    const migration = read(TABLE);
    const rows = migration.split('\n').filter((line) => line.startsWith('|'));
    const base = rows.filter((line) => /disposable transient/i.test(line));
    expect(base.length).toBeGreaterThan(0);
    for (const row of base) expect(row).not.toMatch(/\(MG-\d+\)/);
    // A hand-built object typed as one of the container types or `FactoryContext`, and the copied context, are breaking since stages E and F.
    const added = rows.filter((line) => /hand-built object|copies or lists the context|`destroy\(\)` that finished before/.test(line));
    expect(added.length).toBe(5);
    for (const row of added) expect(row, row.slice(0, 60)).toMatch(/\(MG-\d+\)/);
  });
});
