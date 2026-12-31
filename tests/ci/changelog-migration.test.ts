import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

/** A breaking change of the table: the release that publishes it, and words of its `what to do` cell that its note holds. */
interface Change {
  id: string;
  release: string;
  phrases: string[];
}

const CHANGES: readonly Change[] = [
  { id: 'MG-53', release: '0.7', phrases: ['register it in the parent under `useInterface<T>()`'] },
  { id: 'MG-54', release: '0.7', phrases: ['read `stats.hasErrors()` too'] },
  { id: 'MG-55', release: '0.7', phrases: ['declare the token in the application over the type'] },
  { id: 'MG-56', release: '0.7', phrases: ['Correct the registration in the partial'] },
  { id: 'MG-57', release: '0.7', phrases: ['Keep one of the two registrations'] },
  { id: 'MG-58', release: '0.7', phrases: ['returns every member of its type'] },
  { id: 'MG-59', release: '0.7', phrases: ['export its class as a value or register it in this container'] },
  { id: 'MG-60', release: '0.7', phrases: ['Override a token that is not `multi` and not an alias, once per batch'] },
  { id: 'MG-61', release: '0.8', phrases: ['add `multi: true` to the registration of the token'] },
  { id: 'MG-62', release: '0.8', phrases: ['Import the class as a value'] },
  { id: 'MG-63', release: '0.8', phrases: ['make that container the parent'] },
  { id: 'MG-64', release: '0.8', phrases: ['Give each scope input a value of its type'] },
  { id: 'MG-65', release: '0.8', phrases: ['Give the token the type of the parameter'] },
  { id: 'MG-66', release: '0.8', phrases: ['Provide the token, or remove it from `expects`'] },
  { id: 'MG-67', release: '0.9', phrases: ['Write the name the module exports, or import the class as a value'] },
  { id: 'MG-68', release: '0.9', phrases: ['Register the captured transient of a nested partial as a singleton'] },
  { id: 'MG-69', release: '0.9', phrases: ['Register the captured transient of the parent as a singleton'] },
  { id: 'MG-70', release: '0.9', phrases: ['Register the transient that replaces a registration as a singleton'] },
  { id: 'MG-71', release: '0.10', phrases: ['Register the captured transient of a renamed partial or parent as a singleton'] },
  { id: 'MG-72', release: '0.10', phrases: ['Register the captured transient of a nested partial of a parent as a singleton'] },
];

const CHANGE_IDS = CHANGES.map((change) => change.id);

/** A row of the table for a change the tests do not know. */
const LATER_ROW = '| A later break. (MG-73) | It is refused. | Do the later action. |';

interface UpgradingScript {
  releaseSection?: (page: string, release: string) => string;
  renameUnreleased?: (page: string) => string;
  notesOf?: (section: string) => string[];
  missingChanges?: (page: string, table: string, changes: readonly Change[]) => string[];
}

/** `scripts/docs/check-upgrading.mjs`. A function it lacks answers nothing, so the assertion that reads it fails. */
async function upgradingScript(): Promise<UpgradingScript> {
  const file = path.join(root, 'scripts/docs/check-upgrading.mjs');
  return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as UpgradingScript;
}

/** The Upgrading page as it is, and with the heading the release pull request renames, each with its 0.7 section. */
async function upgradingPages(): Promise<{ label: string; page: string; section: string }[]> {
  const { releaseSection, renameUnreleased } = await upgradingScript();
  const page = read('docs/guide/upgrading.md');
  return [
    { label: 'the page as it is', page },
    { label: 'the page renamed', page: renameUnreleased?.(page) ?? '' },
  ].map((entry) => ({ ...entry, section: releaseSection?.(entry.page, '0.7') ?? '' }));
}

describe('B10 changelog and migration', () => {
  it('a plain resolveAll has its MG row', () => {
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-61)'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('resolveAll');
    expect(row[0]).toContain('add `multi: true` to the registration of the token');
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-61]'));
    expect(entry).toHaveLength(1);
    expect(entry[0]).toContain('NEO_MULTI_REQUIRES_RESOLVE_ALL');
  });

  it('B10 MG-62', () => {
    const named = ['NEO_TOKEN_UNSUPPORTED', 'type-only-class', 'type only', 'as a value'];
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-62]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-62)'));
    expect(row).toHaveLength(1);
    for (const name of [...named, 'Import the class as a value']) expect(row[0], `migration row names ${name}`).toContain(name);
  });

  it('B10 an imported container in a factory', () => {
    const named = ['NEO_UNDECLARED_FACTORY_DEP', 'captured-container', 'imported', 'useContainer'];
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-63]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-63)'));
    expect(row).toHaveLength(1);
    for (const name of [...named, 'make that container the parent']) expect(row[0], `migration row names ${name}`).toContain(name);
  });

  it('B10 the property token break is documented', () => {
    const named = ['useProperty', 'type-mismatch', 'constructor parameter', 'scopeInputs'];
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-65]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-65)'));
    expect(row).toHaveLength(1);
    for (const name of [...named, 'Give the token the type of the parameter']) expect(row[0], `migration row names ${name}`).toContain(name);
    // The page of the site tells the action, and the page of the errors names the case.
    expect(read('docs/guide/upgrading.md')).toContain('Give the token the type of the parameter');
    expect(read('docs/api/errors.md')).toContain("has no constructor parameter");
  });

  it('B10 nested expects', () => {
    const named = ['expects', 'nested', 'NEO_MISSING_PROVIDER'];
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-66]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-66)'));
    expect(row).toHaveLength(1);
    for (const name of [...named, 'Provide the token, or remove it from `expects`']) expect(row[0], `migration row names ${name}`).toContain(name);
    // The page of the site tells the action without the id.
    expect(read('docs/guide/upgrading.md')).toContain('Provide the token, or remove it from `expects`');
  });

  it('B10 nested capture docs', () => {
    const phrase = 'Register the captured transient of a nested partial as a singleton';
    const named = ['nested', 'NEO_DISPOSABLE_TRANSIENT_CAPTURED'];
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-68]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-68)'));
    expect(row).toHaveLength(1);
    for (const name of [...named, phrase]) expect(row[0], `migration row names ${name}`).toContain(name);
    // The pages of the site tell the same without the id. The page of the upgrade wraps its lines behind `#`.
    const upgrading = read('docs/guide/upgrading.md');
    const unreleased = upgrading.slice(0, upgrading.indexOf('\n## 0.7 → 0.8'));
    expect(unreleased.replace(/\n# ?/g, ' ')).toContain(phrase);
    expect(read('docs/api/configuration.md')).toContain('A partial that another partial extends is judged as a listed one.');
  });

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

  it('B10 breaking-changes.md holds MG-01 to MG-72', () => {
    const ids = [...new Set([...read(TABLE).matchAll(/MG-\d+/g)].map((match) => match[0]))].sort();
    expect(ids).toEqual(Array.from({ length: 72 }, (_, index) => `MG-${String(index + 1).padStart(2, '0')}`));
  });

  it('B10 every breaking MG entry has a migration row and back, MG-01 to MG-72', () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const entries = breakingIds(changelog);
    const rows = migrationIds(migration);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    expect(new Set(entries).size).toBe(entries.length);
    expect(new Set(rows).size).toBe(rows.length);
    expect([...entries].sort()).toEqual([...rows].sort());
    expect(entries.sort()).toEqual(['MG-01', 'MG-02', 'MG-03', 'MG-04', 'MG-05', 'MG-06', 'MG-07', 'MG-08', 'MG-09', 'MG-10', 'MG-11', 'MG-12', 'MG-13', 'MG-14', 'MG-15', 'MG-16', 'MG-17', 'MG-18', 'MG-19', 'MG-20', 'MG-21', 'MG-22', 'MG-23', 'MG-24', 'MG-25', 'MG-26', 'MG-27', 'MG-28', 'MG-29', 'MG-30', 'MG-31', 'MG-32', 'MG-33', 'MG-34', 'MG-35', 'MG-36', 'MG-37', 'MG-38', 'MG-39', 'MG-40', 'MG-41', 'MG-42', 'MG-43', 'MG-44', 'MG-45', 'MG-46', 'MG-47', 'MG-48', 'MG-49', 'MG-50', 'MG-51', 'MG-52', 'MG-53', 'MG-54', 'MG-55', 'MG-56', 'MG-57', 'MG-58', 'MG-59', 'MG-60', 'MG-61', 'MG-62', 'MG-63', 'MG-64', 'MG-65', 'MG-66', 'MG-67', 'MG-68', 'MG-69', 'MG-70', 'MG-71', 'MG-72']);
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

  it('B10 MG-53', async () => {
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
    for (const { label, page, section } of await upgradingPages()) {
      for (const name of named) expect(section, `${label}: the 0.7 section names ${name}`).toContain(name);
      expect(page.indexOf(section), `${label}: above the newest published step`).toBeLessThan(page.indexOf('\n## 0.5 → 0.6\n'));
    }
  });

  it('B10 MG-54', async () => {
    const changelog = read('contributing/release/candidate-changelog.md');
    const migration = read(TABLE);
    const named = ['webpack', 'Rspack', 'stats.hasErrors()'];
    const entry = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-54]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-plugin']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = migration.split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-54)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    for (const { label, section } of await upgradingPages()) {
      for (const name of named) expect(section, `${label}: the 0.7 section names ${name}`).toContain(name);
    }
  });

  it.each([
    ['MG-55', ['linked', 'tokens manifest', 'check', 'tsc'], ['@djodjonx/neosyringe-core']],
    ['MG-56', ['partial', 'container', 'build'], ['@djodjonx/neosyringe-core', '@djodjonx/neosyringe-plugin']],
    ['MG-57', ['type arguments', 'useInterface', 'NEO_DUPLICATE_PROVIDER', 'manifest'], ['@djodjonx/neosyringe-core']],
    ['MG-58', ['type-mismatch', 'const', 'factory', 'provider'], ['@djodjonx/neosyringe-core']],
  ])('B10 %s', async (id, named, packages) => {
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes(`**Breaking** [${id}]`));
    expect(entry).toHaveLength(1);
    for (const name of [...named, ...packages]) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes(`(${id})`));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    for (const { label, section } of await upgradingPages()) {
      for (const name of named) expect(section, `${label}: the 0.7 section names ${name}`).toContain(name);
    }
  });

  it('B10 MG-59', async () => {
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-59]'));
    expect(entry).toHaveLength(1);
    for (const name of ['resolveAll', 'useInterface', 'NEO_MISSING_PROVIDER', '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-59)'));
    expect(row).toHaveLength(1);
    for (const name of ['resolveAll', 'useInterface', 'other-spelling', 'declareContainerTokens']) expect(row[0], `migration row names ${name}`).toContain(name);
    for (const { label, section } of await upgradingPages()) {
      for (const name of ['resolveAll', 'useInterface', 'other-spelling', 'old container', 'register it in this container']) {
        expect(section, `${label}: the 0.7 section names ${name}`).toContain(name);
      }
    }
  });

  it('each change after MG-52 has its action in the 0.7 section', async () => {
    const { missingChanges } = await upgradingScript();
    for (const { label, page } of await upgradingPages()) {
      expect(missingChanges?.(page, read(TABLE), CHANGES), label).toEqual([]);
    }
  });

  it('the MG-55 note gives the three remedies', async () => {
    const { notesOf } = await upgradingScript();
    for (const { label, section } of await upgradingPages()) {
      const notes = (notesOf?.(section) ?? []).filter((note) => note.includes('linked package'));
      expect(notes, `${label}: one note on a linked package`).toHaveLength(1);
      for (const remedy of ['export the typescript source', 'publish a tokens manifest', 'declare the token in the application over the type']) {
        expect(notes[0], `${label}: ${remedy}`).toContain(remedy);
      }
    }
  });

  it('Unreleased is renamed only on a page without 0.6 → 0.7', async () => {
    const { releaseSection, renameUnreleased, missingChanges } = await upgradingScript();
    const open = '# Upgrading\n\n```md\n## 0.6 → 0.7\n```\n\n## Unreleased\n\nnew\n\n## 0.5 → 0.6\n\nold\n';
    const released = open.replace('## Unreleased', '## 0.6 → 0.7');
    expect(renameUnreleased?.(open), 'the heading in the fence does not count').toBe(released);
    expect(renameUnreleased?.(released)).toBe(released);
    const later = released.replace('## 0.6 → 0.7\n\nnew', '## Unreleased\n\nlater\n\n## 0.6 → 0.7\n\nnew');
    expect(renameUnreleased?.(later), 'a later `## Unreleased` keeps its name').toBe(later);

    expect(releaseSection?.(open, '0.7')).toBe('## Unreleased\n\nnew\n');
    expect(releaseSection?.(later, '0.7')).toBe('## 0.6 → 0.7\n\nnew\n');
    expect(releaseSection?.(later, '0.8')).toBe('## Unreleased\n\nlater\n');
    // A page with neither heading has no section, so every change is missing.
    const neither = '## 0.5 → 0.6\n\nold\n';
    expect(releaseSection?.(neither, '0.7')).toBe('');
    expect(missingChanges?.(neither, read(TABLE), CHANGES)).toEqual(CHANGE_IDS);
  });

  it('a later break in the section of 0.8, open or released, passes', async () => {
    const { renameUnreleased, missingChanges } = await upgradingScript();
    const released = renameUnreleased?.(read('docs/guide/upgrading.md')) ?? '';
    // The section of 0.8 is `## Unreleased` until its release pull request renames it: the later note joins it.
    const heading = released.includes('\n## 0.7 → 0.8\n') ? '\n## 0.7 → 0.8\n' : '\n## Unreleased\n';
    const later = released.replace(heading, `${heading}\n\`\`\`text\n# A later break. Do the later action.\n\`\`\`\n`);
    expect(later).not.toBe(released);
    const table = `${read(TABLE)}\n${LATER_ROW}\n`;
    const changes = [...CHANGES, { id: 'MG-73', release: '0.8', phrases: ['Do the later action'] }];
    expect(missingChanges?.(later, table, changes)).toEqual([]);
    // Without its note, the later change is not satisfied by the section of 0.7.
    expect(missingChanges?.(released, table, changes)).toEqual(['MG-73']);
  });

  it('a breaking row with no entry in the list fails with its id', async () => {
    const { missingChanges } = await upgradingScript();
    const page = read('docs/guide/upgrading.md');
    const table = read(TABLE);
    expect(missingChanges?.(page, `${table}\n${LATER_ROW}\n`, CHANGES)).toEqual(['MG-73']);
    expect(missingChanges?.(page, table, [])).toEqual(CHANGE_IDS);

    // A phrase counts when it is in the `what to do` cell of the row and in exactly one note of its section.
    const small = '## Unreleased\n\n```text\n# Do `THE` later\n# action.\n\n# Another note. It is refused.\n```\n';
    const one = (phrase: string): Change[] => [{ id: 'MG-73', release: '0.7', phrases: [phrase] }];
    expect(missingChanges?.(small, LATER_ROW, one('do the later action')), 'case, backticks, `#` and wraps').toEqual([]);
    expect(missingChanges?.(small, LATER_ROW, one('Another note')), 'not in the cell').toEqual(['MG-73']);
    expect(missingChanges?.(small, LATER_ROW, one('It is refused')), 'in another cell').toEqual(['MG-73']);
    expect(missingChanges?.(small, LATER_ROW, one('')), 'an empty phrase').toEqual(['MG-73']);
    const twice = small.replace('# Another note.', '# Do the later action.');
    expect(missingChanges?.(twice, LATER_ROW, one('Do the later action')), 'in two notes').toEqual(['MG-73']);
  });

  it('removing the note of each change in turn gives exactly its id', async () => {
    const { releaseSection, notesOf, missingChanges } = await upgradingScript();
    for (const { label, page } of await upgradingPages()) {
      for (const { id, release, phrases } of CHANGES) {
        const phrase = notesOf?.(phrases[0] ?? '')[0] ?? '';
        const blocks = (releaseSection?.(page, release) ?? '')
          .split(/\n[ \t]*\n/)
          .filter((block) => phrase !== '' && (notesOf?.(block) ?? []).some((note) => note.includes(phrase)));
        expect(blocks, `${label}: the note of ${id}`).toHaveLength(1);
        const block = blocks[0] ?? '';
        // The fence lines of the block stay, so the rest of the page keeps its headings.
        const without = page.replace(block, () => block.split('\n').filter((line) => line.startsWith('```')).join('\n'));
        expect(missingChanges?.(without, read(TABLE), CHANGES), `${label}: without the note of ${id}`).toEqual([id]);
      }
    }
  });

  it('B10 MG-60 both spellings', async () => {
    const named = ['override', 'overrideMany', 'useInterface', 'other-spelling', 'NEO_OVERRIDE_DUPLICATE'];
    const entry = read('contributing/release/candidate-changelog.md').split('\n').filter((line) => line.startsWith('- ') && line.includes('**Breaking** [MG-60]'));
    expect(entry).toHaveLength(1);
    for (const name of [...named, '@djodjonx/neosyringe-core']) expect(entry[0], `changelog names ${name}`).toContain(name);
    const row = read(TABLE).split('\n').filter((line) => line.startsWith('|') && line.includes('(MG-60)'));
    expect(row).toHaveLength(1);
    for (const name of named) expect(row[0], `migration row names ${name}`).toContain(name);
    for (const { label, section } of await upgradingPages()) {
      for (const name of ['override', 'useInterface', 'other-spelling']) expect(section, `${label}: the 0.7 section names ${name}`).toContain(name);
    }
    expect(read('docs/api/container.md')).toContain('one token for `override` and `overrideMany`');
    const errors = read('docs/api/errors.md');
    for (const code of ['NEO_OVERRIDE_MULTI_UNSUPPORTED', 'NEO_OVERRIDE_ALIAS_UNSUPPORTED', 'NEO_OVERRIDE_DUPLICATE']) {
      const start = errors.indexOf(`\n## ${code}\n`);
      const section = errors.slice(start, errors.indexOf('\n## ', start + 1));
      expect(section, `${code} names both spellings`).toContain('useInterface<');
    }
  });

  it('B10 MG-57 accepts both spellings', async () => {
    const lines = (file: string, start: string, id: string): string[] => read(file).split('\n').filter((line) => line.startsWith(start) && line.includes(id));
    const [entry = ''] = lines('contributing/release/candidate-changelog.md', '- ', '**Breaking** [MG-57]');
    const [row = ''] = lines(TABLE, '|', '(MG-57)');
    const [asIs, renamed] = (await upgradingPages()).map((page) => page.section);
    const [registering = ''] = lines('docs/guide/registering.md', 'A class with type parameters', 'useInterface');
    const [usage = ''] = lines('packages/neosyringe/USAGE.md', '- ', 'both spellings');
    const errors = read('docs/api/errors.md');
    const fix = '**Fix** (reason `other-spelling`): Write useInterface\\<T>() here, as the registration does: the container does not read the class or cannot name it. A class it can name is also read from the dependencies of a factory.';

    for (const [page, text] of Object.entries({ entry, row, asIs, renamed, registering })) {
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
