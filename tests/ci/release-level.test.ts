// A breaking core must not reach a caret range of CLI or LSP through a patch.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { satisfies } from './helpers/ranges';
import { newestSection, releaseLevelFailures } from './helpers/release-level';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

const BREAK = '### ⚠ BREAKING CHANGES\n\n* **core:** a registration that passed is now refused.\n';
const FIX = '### Bug Fixes\n\n* **core:** a correction\n';

/** A section as release-please writes it: `##` for a minor or a major, `###` for a patch. */
function section(version: string, ...blocks: string[]): string {
  const marks = version.endsWith('.0') ? '##' : '###';
  return `${marks} [${version}](https://example.test/compare) (2027-01-02)\n\n\n${blocks.join('\n\n')}\n`;
}

function changelog(...sections: string[]): string {
  return `# Changelog\n\n${sections.join('\n')}`;
}

function bumped(core: string): string {
  return `### Dependencies\n\n* The following workspace dependencies were updated\n  * dependencies\n    * @djodjonx/neosyringe-core bumped to ${core}\n`;
}

const breakingCore = changelog(section('4.3.0', BREAK), section('4.2.0', FIX));
const released = (version: string, previous: string, core = '4.3.0'): string =>
  changelog(section(version, FIX, bumped(core)), section(previous, FIX));

const refusal = (name: string, version: string, previous: string, core = '4.3.0'): string =>
  `neosyringe-${name} ${version} after ${previous}: ^${previous} takes it, and neosyringe-core ${core} breaks`;

describe('release level of CLI and LSP', () => {
  it('a patch of cli and lsp on a breaking core is refused', () => {
    const failures = releaseLevelFailures({
      core: breakingCore,
      cli: released('0.7.1', '0.7.0'),
      lsp: released('0.7.1', '0.7.0'),
    });
    expect(failures).toEqual([refusal('cli', '0.7.1', '0.7.0'), refusal('lsp', '0.7.1', '0.7.0')]);
  });

  it('only the package that a caret takes on a breaking core is refused', () => {
    const minor = released('0.8.0', '0.7.0');
    const patch = released('0.7.1', '0.7.0');
    expect(releaseLevelFailures({ core: breakingCore, cli: patch, lsp: minor })).toEqual([
      refusal('cli', '0.7.1', '0.7.0'),
    ]);
    expect(releaseLevelFailures({ core: breakingCore, cli: minor, lsp: patch })).toEqual([
      refusal('lsp', '0.7.1', '0.7.0'),
    ]);
    expect(releaseLevelFailures({ core: breakingCore, cli: minor, lsp: minor })).toEqual([]);

    const calmCore = changelog(section('4.3.0', FIX), section('4.2.0', BREAK));
    expect(releaseLevelFailures({ core: calmCore, cli: patch, lsp: patch }), 'no break').toEqual([]);

    const older = released('0.7.1', '0.7.0', '4.2.0');
    expect(releaseLevelFailures({ core: breakingCore, cli: older, lsp: older }), 'an older core').toEqual([]);
    const longer = released('0.7.1', '0.7.0', '4.3.10');
    const shorter = changelog(section('4.3.1', BREAK), section('4.3.0', FIX));
    expect(releaseLevelFailures({ core: shorter, cli: longer, lsp: longer }), 'a longer version').toEqual([]);

    const fromOne = releaseLevelFailures({
      core: breakingCore,
      cli: released('1.1.0', '1.0.0'),
      lsp: released('2.0.0', '1.4.0'),
    });
    expect(fromOne, 'from 1.0').toEqual([refusal('cli', '1.1.0', '1.0.0')]);

    const first = changelog(section('0.1.0', FIX, bumped('4.3.0')));
    expect(releaseLevelFailures({ core: breakingCore, cli: first, lsp: first }), 'a first release').toEqual([]);

    const empty = changelog();
    expect(releaseLevelFailures({ core: empty, cli: patch, lsp: patch })).toEqual([
      'neosyringe-core: the changelog has no version section',
    ]);
    expect(releaseLevelFailures({ core: breakingCore, cli: empty, lsp: empty })).toEqual([
      'neosyringe-cli: the changelog has no version section',
      'neosyringe-lsp: the changelog has no version section',
    ]);
  });

  it('the real changelogs are read and pass, and no caret takes the next minor', () => {
    const manifest = JSON.parse(read('.release-please-manifest.json')) as Record<string, string>;
    const changelogs = {
      core: read('packages/core/CHANGELOG.md'),
      cli: read('packages/cli/CHANGELOG.md'),
      lsp: read('packages/lsp/CHANGELOG.md'),
    };
    for (const name of ['core', 'cli', 'lsp'] as const) {
      expect(newestSection(changelogs[name])?.version, name).toBe(manifest[`packages/${name}`]);
    }
    expect(releaseLevelFailures(changelogs)).toEqual([]);
    for (const name of ['cli', 'lsp']) {
      const current = manifest[`packages/${name}`] ?? '';
      const [major, minor] = current.split('.').map(Number);
      // The next version that may break: the minor on 0.x, the major from 1.0.
      const next = major === 0 ? `0.${(minor ?? 0) + 1}.0` : `${(major ?? 0) + 1}.0.0`;
      expect(satisfies(next, `^${current}`), `${name}: ^${current} and ${next}`).toBe(false);
    }
  });

  it('the release guide states the version of CLI and LSP on a break', () => {
    const release = read('RELEASE.md');
    const guide = release.slice(release.indexOf('\n## 3.'), release.indexOf('\n## 4.'));
    expect(guide).toContain(
      "Sur une rupture de l'analyse, CLI et LSP prennent une version mineure (majeure à partir de `1.0`).",
    );
    expect(guide).toContain('Le commit de rupture change un fichier des deux paquets.');
    expect(guide).toContain('`BEGIN_NESTED_COMMIT`');
    expect(guide).toContain('`tests/ci/release-level.test.ts` refuse un correctif');
    expect(guide).toContain("`release-as` n'est pas le moyen");
  });

  it('the READMEs of CLI and LSP say what a minor version can do', () => {
    const statement = 'A minor version can refuse code that the previous one accepted; a patch version does not.';
    expect(read('packages/cli/README.md')).toContain(statement);
    expect(read('packages/lsp/README.md')).toContain(statement);
  });
});
