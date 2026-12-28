import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { planExample } from './helpers/framework-examples';
import { archiveSpec } from './helpers/workspace-install';

// The workspace versions are 0.3.0 (neosyringe), 0.4.1 (cli), 0.4.6 (lsp), 0.6.1 (plugin): the pins of the examples equal them,
// so a version can never tell an archive from the registry. The plan has to force the archive whatever the pin says.
const ARCHIVES: Record<string, string> = {
  '@djodjonx/neosyringe': '/a/djodjonx-neosyringe-0.3.0.tgz',
  '@djodjonx/neosyringe-cli': '/a/djodjonx-neosyringe-cli-0.4.1.tgz',
  '@djodjonx/neosyringe-core': '/a/djodjonx-neosyringe-core-3.2.0.tgz',
  '@djodjonx/neosyringe-lsp': '/a/djodjonx-neosyringe-lsp-0.4.6.tgz',
  '@djodjonx/neosyringe-plugin': '/a/djodjonx-neosyringe-plugin-0.6.1.tgz',
  '@djodjonx/neosyringe-ui': '/a/djodjonx-neosyringe-ui-0.2.1.tgz',
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface LintReport {
  diagnostics: { filename: string; message: string }[];
  number_of_files: number;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`not an object: ${JSON.stringify(value)}`);
  return Object.fromEntries(Object.entries(value));
}

describe('framework examples install plan', () => {
  it('plan forces every djodjonx dependency and override to the archive of the commit', () => {
    const pkg = {
      name: 'example',
      dependencies: { '@djodjonx/neosyringe': '0.3.0', nuxt: '^4.2.2' },
      // Older than the workspace (0.4.6), and equal to it (0.6.1).
      devDependencies: { '@djodjonx/neosyringe-lsp': '0.1.0', '@djodjonx/neosyringe-plugin': '0.6.1', typescript: '^5.9.3' },
      // An override that already holds a pin equal to the workspace version.
      overrides: { '@djodjonx/neosyringe-core': '3.2.0' },
    };
    const plan = planExample(pkg, ARCHIVES);
    const every = Object.fromEntries(Object.entries(ARCHIVES).map(([name, file]) => [name, archiveSpec(file)]));
    expect(plan.overrides).toEqual(every);
    expect(record(plan.packageJson.overrides)).toEqual(every);
    expect(record(plan.packageJson.dependencies)).toEqual({ '@djodjonx/neosyringe': archiveSpec(ARCHIVES['@djodjonx/neosyringe']!), nuxt: '^4.2.2' });
    expect(record(plan.packageJson.devDependencies)).toEqual({
      '@djodjonx/neosyringe-lsp': archiveSpec(ARCHIVES['@djodjonx/neosyringe-lsp']!),
      '@djodjonx/neosyringe-plugin': archiveSpec(ARCHIVES['@djodjonx/neosyringe-plugin']!),
      typescript: '^5.9.3',
    });
    // The input is not changed: the example on disk keeps its pins.
    expect(pkg.dependencies['@djodjonx/neosyringe']).toBe('0.3.0');
  });

  it('plan refuses an example with no djodjonx dependency', () => {
    expect(() => planExample({ name: 'example', dependencies: { nuxt: '^4.2.2' } }, ARCHIVES)).toThrow(/no @djodjonx\/\* dependency/);
    expect(() => planExample({ name: 'example' }, ARCHIVES)).toThrow(/no @djodjonx\/\* dependency/);
  });

  it('plan refuses a package with no archive and names it', () => {
    const { ['@djodjonx/neosyringe-plugin']: _plugin, ...without } = ARCHIVES;
    const pkg = { name: 'example', devDependencies: { '@djodjonx/neosyringe': '0.3.0', '@djodjonx/neosyringe-plugin': '0.6.1' } };
    expect(() => planExample(pkg, without)).toThrow(/@djodjonx\/neosyringe-plugin/);
    expect(() => planExample(pkg, without)).toThrow(/no archive/);
  });
});

describe('the NestJS recipe', () => {
  // `nest new` lints its sources: a reader who copies the recipe gets no report. A warning exits 0, so the report is read.
  it('the files of the NestJS recipe hold no unused import', () => {
    const page = readFileSync(path.join(root, 'docs/recipes/nestjs.md'), 'utf8');
    const recipe = [...page.matchAll(/^<<<\s+@\/\.\.\/examples\/nestjs\/([^\s#{]+\.ts)/gm)].map((match) => match[1] ?? '');
    expect(recipe, 'the recipe includes TypeScript files').not.toEqual([]);
    const golden = 'tests/golden/sources/nestjs-src-di-container';
    const files = [
      ...recipe.map((file) => `examples/nestjs/${file}`),
      ...recipe.map((file) => `tests/templates/pinned/nest/${file}`),
      ...readdirSync(path.join(root, golden), { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.ts'))
        .map((file) => `${golden}/${file.replaceAll('\\', '/')}`),
    ];

    const ran = spawnSync(
      process.execPath,
      [path.join(root, 'node_modules/oxlint/bin/oxlint'), '-c', 'tests/templates/pinned/nest/.oxlintrc.json', '--disable-nested-config', '--format=json', ...files],
      { cwd: root, encoding: 'utf8' },
    );

    const report = JSON.parse(ran.stdout) as LintReport;
    expect(report.number_of_files, 'every file is linted').toBe(files.length);
    expect(report.diagnostics.map(({ filename, message }) => `${filename}: ${message}`)).toEqual([]);
  });
});
