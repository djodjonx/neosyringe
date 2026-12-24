import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { isRecord, recordOf } from './helpers/json';

// The third-party tools of examples/ move once a month, in grouped pull requests of Dependabot. The examples of examples/setup/
// are built with the bundlers of packages/unplugin, so both move together. The packages of the product follow release-please.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILE = '.github/dependabot.yml';

interface Entry {
  ecosystem: string;
  directories: string[];
  interval: string;
  groups: unknown[];
  allow: string[] | undefined;
  ignore: string[];
  prefix: string;
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
const names = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap((item: unknown) => (isRecord(item) && typeof item['dependency-name'] === 'string' ? [item['dependency-name']] : [])) : []);

function entries(): Entry[] {
  const file = path.join(root, FILE);
  const config: unknown = existsSync(file) ? parse(readFileSync(file, 'utf8')) : {};
  const updates = isRecord(config) && Array.isArray(config.updates) ? config.updates.filter(isRecord) : [];
  return updates.map((update) => ({
    ecosystem: String(update['package-ecosystem']),
    directories: strings(update.directories),
    interval: isRecord(update.schedule) ? String(update.schedule.interval) : '',
    groups: isRecord(update.groups) ? Object.values(update.groups) : [],
    allow: update.allow === undefined ? undefined : names(update.allow),
    ignore: names(update.ignore),
    prefix: isRecord(update['commit-message']) ? String(update['commit-message'].prefix) : '',
  }));
}

/** Whether a `directories` pattern names `directory`: a `*` stands for one folder. */
const covers = (pattern: string, directory: string): boolean => new RegExp(`^${pattern.replace(/[.+?]/g, '\\$&').replaceAll('*', '[^/]+')}$`).test(directory);
const matches = (pattern: string, name: string): boolean => new RegExp(`^${pattern.replaceAll('*', '.*')}$`).test(name);

/** The folders of examples/ that hold `manifest`, as Dependabot writes them. */
function folders(manifest: string): string[] {
  return readdirSync(path.join(root, 'examples'), { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep))
    .filter((parts) => parts.at(-1) === manifest && !parts.includes('node_modules'))
    .map((parts) => `/examples/${parts.slice(0, -1).join('/')}`);
}

/** The third-party packages a folder asks for. */
function toolsOf(directory: string): string[] {
  const manifest = recordOf(readFileSync(path.join(root, directory, 'package.json'), 'utf8'), directory);
  return [manifest.dependencies, manifest.devDependencies].flatMap((section) => (isRecord(section) ? Object.keys(section) : [])).filter((name) => !name.startsWith('@djodjonx/'));
}

/** Moved by hand: the supported lines of TypeScript, and the ts-patch each one needs. */
const BY_HAND = ['typescript', 'ts-patch'];

describe('the monthly update of the examples', () => {
  it('every example is in one entry', () => {
    const all = entries();
    for (const [ecosystem, manifest] of [['npm', 'package.json'], ['deno', 'deno.json']] as const) {
      const found = folders(manifest);
      expect(found.length, manifest).toBeGreaterThan(0);
      for (const directory of found) {
        expect(all.filter((entry) => entry.ecosystem === ecosystem && entry.directories.some((pattern) => covers(pattern, directory))), directory).toHaveLength(1);
      }
    }
  });

  it('each entry runs every month and puts everything in one group', () => {
    const all = entries();
    expect(all.length).toBeGreaterThan(0);
    for (const { interval, groups, prefix } of all) {
      expect([interval, prefix]).toEqual(['monthly', 'chore']);
      expect(groups).toEqual([{ patterns: ['*'] }]);
    }
  });

  it('the bundlers of the setup examples move with the ones of the repository', () => {
    const entry = entries().find(({ directories }) => directories.includes('/examples/setup/*'));
    expect(entry?.directories ?? []).toContain('/');
    const tools = new Set(folders('package.json').filter((directory) => directory.startsWith('/examples/setup/')).flatMap(toolsOf));
    for (const tool of tools) expect((entry?.allow ?? []).includes(tool), tool).toBe(!BY_HAND.includes(tool));
  });

  it('every other third-party package of an example is updated too', () => {
    for (const directory of folders('package.json')) {
      const entry = entries().find(({ directories }) => directories.some((pattern) => covers(pattern, directory)));
      for (const tool of toolsOf(directory)) {
        const moved = entry !== undefined && (entry.allow ?? ['*']).some((name) => matches(name, tool)) && !entry.ignore.some((name) => matches(name, tool));
        expect(moved, `${directory}: ${tool}`).toBe(!BY_HAND.includes(tool));
      }
    }
  });

  it('no entry moves a package of the product: release-please does', () => {
    const all = entries();
    expect(all.length).toBeGreaterThan(0);
    for (const { allow, ignore } of all) expect(allow === undefined ? ignore.includes('@djodjonx/*') : allow.every((name) => !name.startsWith('@djodjonx') && name !== '*')).toBe(true);
  });
});
