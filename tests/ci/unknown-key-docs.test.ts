import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// MG-44: an unknown registration key is NEO_CONFIG_UNSUPPORTED. The two pages that list what a registration reads say so.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

describe('unknown registration key, docs', () => {
  it('docs name an unknown registration key', () => {
    const row = read('docs/api/configuration.md').split('\n').filter((line) => line.startsWith('| One registration |'));
    expect(row).toHaveLength(1);
    expect(row[0]).toContain('unknown key');
    expect(row[0]).toContain('lifecyle');

    const errors = read('docs/api/errors.md');
    const section = errors.slice(errors.indexOf('## NEO_CONFIG_UNSUPPORTED'));
    const cause = section.split('\n').filter((line) => line.startsWith('- ') && line.includes('unknown registration key'));
    expect(cause).toHaveLength(1);
    for (const key of ['token', 'useExisting', 'scoped', 'provider', 'useFactory', 'useValue', 'lifecycle', 'ownership', 'multi', 'dependencies']) {
      expect(cause[0]).toContain(`\`${key}\``);
    }
    expect(cause[0]).toContain('Did you mean');
  });
});
