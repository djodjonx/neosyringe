import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isRecord, listField, recordOf, stringField } from './helpers/json';
import { satisfies } from './helpers/ranges';

// The NeoSyringe pins of examples/ follow .release-please-manifest.json, and release-please moves them with each release
// through the `extra-files` of release-please-config.json. The examples are found on disk, never listed here.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SECTIONS = ['dependencies', 'devDependencies'] as const;
/** The files of an example that pin packages: a `package.json`, or the `deno.json` of a Deno project. */
const MANIFESTS = ['package.json', 'deno.json'];

interface Pin {
  /** The `package.json` or `deno.json`, relative to the root of the repository. */
  file: string;
  section: (typeof SECTIONS)[number] | 'imports';
  name: string;
  range: string;
  /** In a `deno.json`, the key of the import that names the package. */
  key?: string;
}

/** One entry of `packages` of release-please-config.json. */
interface Component {
  dir: string;
  name: string;
  extraFiles: readonly unknown[];
}

/** Each `package.json` and `deno.json` under `examples/` of `base`, outside `node_modules`. */
function exampleFiles(base: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(path.join(base, dir), { withFileTypes: true })) {
      const file = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(file);
      } else if (MANIFESTS.includes(entry.name)) found.push(file);
    }
  };
  walk('examples');
  return found.sort();
}

/**
 * The imports `npm:<name>@<range>` of a `deno.json`. An import of the product written another way keeps its whole text as the
 * range, which the checks refuse.
 */
function importPins(file: string, imports: unknown): Pin[] {
  if (!isRecord(imports)) return [];
  return Object.keys(imports).flatMap((key): Pin[] => {
    const value = stringField(imports, key);
    const name = /^npm:\/?(@djodjonx\/neosyringe[\w-]*)/.exec(value)?.[1];
    if (name === undefined) return [];
    const prefix = `npm:${name}@`;
    return [{ file, section: 'imports', name, range: value.startsWith(prefix) ? value.slice(prefix.length) : value, key }];
  });
}

function pinsOf(file: string, text: string): Pin[] {
  const manifest = recordOf(text, file);
  if (path.posix.basename(file) === 'deno.json') return importPins(file, manifest.imports);
  return SECTIONS.flatMap((section) => {
    const ranges = manifest[section];
    if (!isRecord(ranges)) return [];
    return Object.keys(ranges)
      .filter((name) => name.startsWith('@djodjonx/neosyringe'))
      .map((name) => ({ file, section, name, range: stringField(ranges, name) }));
  });
}

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

function repositoryPins(): Pin[] {
  return exampleFiles(root).flatMap((file) => pinsOf(file, read(file)));
}

function components(): Component[] {
  const config = recordOf(read('release-please-config.json'), 'release-please-config.json');
  if (!isRecord(config.packages)) throw new Error('packages is not an object');
  return Object.entries(config.packages).map(([dir, entry]) => {
    if (!isRecord(entry)) throw new Error(`${dir} is not an object`);
    const extraFiles = entry['extra-files'] === undefined ? [] : listField(entry, 'extra-files', (item) => item);
    return { dir, name: stringField(entry, 'package-name'), extraFiles };
  });
}

/** The version of each package in the release manifest, by the `package-name` of its config entry. */
function manifestVersions(): Record<string, string> {
  const manifest = recordOf(read('.release-please-manifest.json'), '.release-please-manifest.json');
  return Object.fromEntries(components().map(({ dir, name }) => [name, stringField(manifest, dir)]));
}

// ---------------------------------------------------------------- the checks, each one a function of pins and data

/** The pins that do not admit the version of their package. */
function rangeProblems(pins: readonly Pin[], versions: Readonly<Record<string, string>>): string[] {
  return pins.flatMap(({ file, name, range }) => {
    const version = versions[name];
    if (version === undefined) return [`${file}: ${name} is not a package of the release manifest`];
    const ok = satisfies(version, range);
    if (ok === undefined) return [`${file}: ${name} range "${range}" is not x.y.z, ^x.y.z or ~x.y.z`];
    return ok ? [] : [`${file}: ${name} ${version} is outside "${range}"`];
  });
}

/** The pins that are not written as their example writes them: a caret for a setup example, exact for an application. */
function writtenProblems(pins: readonly Pin[], versions: Readonly<Record<string, string>>): string[] {
  return pins.flatMap(({ file, name, range }) => {
    const expected = `${file.startsWith('examples/setup/') ? '^' : ''}${versions[name]}`;
    return range === expected ? [] : [`${file}: ${name} is "${range}", not "${expected}"`];
  });
}

function jsonpathOf({ section, name, key }: Pin): string {
  return `$.${section}['${key ?? name}']`;
}

/** Whether `entry` is the `extra-files` entry that updates `pin`. */
function updates(entry: unknown, pin: Pin): boolean {
  return isRecord(entry) && entry.type === 'json' && entry.path === `/${pin.file}` && entry.jsonpath === jsonpathOf(pin);
}

/** The pins without their entry in the config of their package, and the `/examples/` entries that update no such pin. */
function extraFilesProblems(pins: readonly Pin[], config: readonly Component[]): string[] {
  const problems: string[] = [];
  for (const pin of pins) {
    const own = config.find((component) => component.name === pin.name);
    if (own === undefined) problems.push(`${pin.file}: ${pin.name} has no config entry`);
    else if (!own.extraFiles.some((entry) => updates(entry, pin))) {
      problems.push(`${own.dir}: missing extra-files entry /${pin.file} ${jsonpathOf(pin)}`);
    }
  }
  for (const { dir, name, extraFiles } of config) {
    for (const entry of extraFiles) {
      const file = isRecord(entry) ? String(entry.path) : String(entry);
      if (!file.startsWith('/examples/')) continue;
      if (pins.some((pin) => pin.name === name && updates(entry, pin))) continue;
      problems.push(`${dir}: stale extra-files entry ${file} ${isRecord(entry) ? String(entry.jsonpath) : ''}`);
    }
  }
  return problems;
}

/** The release updater writes a JSON file back with `JSON.stringify`: any other form changes more than the versions. */
function formProblems(file: string, text: string): string[] {
  return text === `${JSON.stringify(recordOf(text, file), null, 2)}\n` ? [] : [`${file}: not in the form the release updater writes`];
}

// ---------------------------------------------------------------- the tests

describe('example pins', () => {
  it('every example pin admits the version of the release manifest', () => {
    const versions = { '@djodjonx/neosyringe': '0.4.0', '@djodjonx/neosyringe-plugin': '0.7.0' };
    const check = (file: string, devDependencies: Record<string, string>): string[] =>
      rangeProblems(pinsOf(file, JSON.stringify({ devDependencies })), versions);
    expect(check('examples/x/package.json', { '@djodjonx/neosyringe': '^0.4.0', '@djodjonx/neosyringe-plugin': '~0.7.0', vite: '*' })).toEqual([]);
    expect(check('examples/x/package.json', { '@djodjonx/neosyringe': '^0.3.0' })).toEqual([
      'examples/x/package.json: @djodjonx/neosyringe 0.4.0 is outside "^0.3.0"',
    ]);
    for (const range of ['>=0.4.0', 'workspace:*', 'latest', '^0.4']) {
      expect(check('examples/x/package.json', { '@djodjonx/neosyringe': range })).toEqual([
        `examples/x/package.json: @djodjonx/neosyringe range "${range}" is not x.y.z, ^x.y.z or ~x.y.z`,
      ]);
    }
    expect(check('examples/x/package.json', { '@djodjonx/neosyringe-nope': '0.4.0' })).toEqual([
      'examples/x/package.json: @djodjonx/neosyringe-nope is not a package of the release manifest',
    ]);

    // The walk reads every depth and skips the installed packages.
    const scratch = mkdtempSync(path.join(tmpdir(), 'example-pins-'));
    try {
      for (const dir of ['examples/a', 'examples/b/c', 'examples/a/node_modules/d']) {
        mkdirSync(path.join(scratch, dir), { recursive: true });
        writeFileSync(path.join(scratch, dir, 'package.json'), '{}\n');
      }
      expect(exampleFiles(scratch)).toEqual(['examples/a/package.json', 'examples/b/c/package.json']);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }

    const pins = repositoryPins();
    expect(pins.length).toBeGreaterThan(0);
    expect(rangeProblems(pins, manifestVersions())).toEqual([]);
  });

  it('setup examples pin a caret and nestjs and nuxt an exact version of the manifest', () => {
    const versions = { '@djodjonx/neosyringe': '0.4.0' };
    const pin = (file: string, range: string): Pin => ({ file, section: 'dependencies', name: '@djodjonx/neosyringe', range });
    expect(writtenProblems([pin('examples/setup/x/package.json', '^0.4.0'), pin('examples/nuxt/package.json', '0.4.0')], versions)).toEqual([]);
    expect(writtenProblems([pin('examples/setup/x/package.json', '0.4.0'), pin('examples/nuxt/package.json', '^0.4.0')], versions)).toEqual([
      'examples/setup/x/package.json: @djodjonx/neosyringe is "0.4.0", not "^0.4.0"',
      'examples/nuxt/package.json: @djodjonx/neosyringe is "^0.4.0", not "0.4.0"',
    ]);

    const pins = repositoryPins();
    expect(pins.some(({ file }) => file.startsWith('examples/setup/'))).toBe(true);
    for (const application of ['examples/nestjs/package.json', 'examples/nuxt/package.json']) {
      expect(pins.some(({ file }) => file === application), application).toBe(true);
    }
    expect(writtenProblems(pins, manifestVersions())).toEqual([]);
  });

  it('each pin has its extra-files entry and no entry is stale', () => {
    const file = 'examples/x/package.json';
    const pins = pinsOf(file, JSON.stringify({ dependencies: { '@djodjonx/neosyringe': '0.4.0' }, devDependencies: { '@djodjonx/neosyringe-plugin': '0.7.0' } }));
    const runtime = { type: 'json', path: `/${file}`, jsonpath: "$.dependencies['@djodjonx/neosyringe']" };
    const plugin = { type: 'json', path: `/${file}`, jsonpath: "$.devDependencies['@djodjonx/neosyringe-plugin']" };
    const config = (extra: { runtime?: unknown[]; plugin?: unknown[]; cli?: unknown[] }): Component[] => [
      { dir: 'packages/neosyringe', name: '@djodjonx/neosyringe', extraFiles: extra.runtime ?? [runtime] },
      { dir: 'packages/unplugin', name: '@djodjonx/neosyringe-plugin', extraFiles: extra.plugin ?? [plugin] },
      { dir: 'packages/cli', name: '@djodjonx/neosyringe-cli', extraFiles: extra.cli ?? [] },
    ];
    expect(extraFilesProblems(pins, config({}))).toEqual([]);
    expect(extraFilesProblems(pins, config({ plugin: [] }))).toEqual([
      `packages/unplugin: missing extra-files entry /${file} $.devDependencies['@djodjonx/neosyringe-plugin']`,
    ]);
    // An absent file, then a package the file does not hold.
    const absent = { ...plugin, path: '/examples/gone/package.json' };
    expect(extraFilesProblems(pins, config({ plugin: [plugin, absent] }))).toEqual([
      `packages/unplugin: stale extra-files entry /examples/gone/package.json ${plugin.jsonpath}`,
    ]);
    const unheld = { ...plugin, jsonpath: "$.devDependencies['@djodjonx/neosyringe-cli']" };
    expect(extraFilesProblems(pins, config({ cli: [unheld] }))).toEqual([`packages/cli: stale extra-files entry /${file} ${unheld.jsonpath}`]);
    // Under the config of another package, instead of the right one and beside it.
    const elsewhere = `packages/cli: stale extra-files entry /${file} ${plugin.jsonpath}`;
    expect(extraFilesProblems(pins, config({ plugin: [], cli: [plugin] }))).toEqual([
      `packages/unplugin: missing extra-files entry /${file} ${plugin.jsonpath}`,
      elsewhere,
    ]);
    expect(extraFilesProblems(pins, config({ cli: [plugin] }))).toEqual([elsewhere]);

    const found = repositoryPins();
    expect(found.length).toBeGreaterThan(0);
    expect(extraFilesProblems(found, components())).toEqual([]);
  });

  it('a deno.json npm import is a pin of its example', () => {
    const file = 'examples/setup/x/deno.json';
    const imports = {
      '@djodjonx/neosyringe': 'npm:@djodjonx/neosyringe@^0.4.0',
      plugin: 'npm:@djodjonx/neosyringe-plugin@^0.6.0',
      esbuild: 'npm:esbuild@0.27.2',
    };
    const pins = pinsOf(file, JSON.stringify({ imports }));
    const versions = { '@djodjonx/neosyringe': '0.4.0', '@djodjonx/neosyringe-plugin': '0.7.0' };
    expect(rangeProblems(pins, versions)).toEqual([`${file}: @djodjonx/neosyringe-plugin 0.7.0 is outside "^0.6.0"`]);
    expect(pins.map(jsonpathOf)).toEqual(["$.imports['@djodjonx/neosyringe']", "$.imports['plugin']"]);
    // Another way to write the import is a problem, not an import that is no pin.
    for (const value of ['npm:@djodjonx/neosyringe', 'npm:/@djodjonx/neosyringe@^0.4.0', 'npm:@djodjonx/neosyringe@^0.4.0/x']) {
      expect(rangeProblems(pinsOf(file, JSON.stringify({ imports: { a: value } })), versions), value).toHaveLength(1);
    }

    const scratch = mkdtempSync(path.join(tmpdir(), 'example-pins-'));
    try {
      mkdirSync(path.join(scratch, 'examples/a'), { recursive: true });
      writeFileSync(path.join(scratch, 'examples/a/deno.json'), '{}\n');
      expect(exampleFiles(scratch)).toEqual(['examples/a/deno.json']);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }

    const found = repositoryPins().filter((pin) => pin.file === 'examples/setup/deno/deno.json');
    expect(found.map((pin) => pin.name)).toEqual(['@djodjonx/neosyringe', '@djodjonx/neosyringe-plugin']);
    expect(writtenProblems(found, manifestVersions())).toEqual([]);
    expect(extraFilesProblems(found, components()).filter((problem) => problem.includes('missing extra-files'))).toEqual([]);
  });

  it('every example package.json is in the form the release updater writes', () => {
    expect(formProblems('x', '{\n  "a": 1\n}\n')).toEqual([]);
    for (const text of ['{\n  "a": 1,\n  \n  "b": 2\n}\n', '{ "a": 1 }\n', '{\n  "a": 1\n}']) {
      expect(formProblems('x', text)).toEqual(['x: not in the form the release updater writes']);
    }

    const files = exampleFiles(root);
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap((file) => formProblems(file, read(file)))).toEqual([]);
  });
});
