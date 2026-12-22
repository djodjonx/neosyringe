// What a breaking marker means, and what core promises.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

describe('breaking marker', () => {
  it('the release guide states who must act and both kinds of row', () => {
    const release = read('RELEASE.md');
    const section = release.slice(release.indexOf('\n## 2.'), release.indexOf('\n## 3.'));
    expect(section).toContain(
      "un projet qui n'importe que les paquets documentés doit changer son code, sa configuration ou sa CI",
    );
    const lines = section.split('\n');
    expect(lines.some((line) => line.includes('`MG-nn`') && line.includes('utilisateur')), 'the user row').toBe(true);
    expect(lines.some((line) => line.includes('`IN-nn`') && line.includes('interne')), 'the internal row').toBe(true);
  });

  it('the breaking-changes file ends with the internal IN rows', () => {
    const text = read('contributing/release/breaking-changes.md');
    const last = text.slice(text.lastIndexOf('\n## ') + 1);
    expect(last.split('\n')[0]).toBe('## Internal rows');
    expect(last).toContain('`IN-nn`');
    expect(last).toContain('\n| Id | Change |\n|');
    // A user id written here would count as a user row.
    expect(last).not.toMatch(/MG-\d/);
  });

  it('the core README and the install page promise no compatibility and name the exact pin', () => {
    const statement = 'No compatibility promise between versions. The packages that use it pin one exact version.';
    expect(read('packages/core/README.md')).toContain(statement);
    const rows = read('docs/guide/installation.md')
      .split('\n')
      .filter((line) => line.startsWith('| `@djodjonx/neosyringe-core` |'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(statement);
  });
});
