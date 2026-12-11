import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isRecord, recordOf } from './helpers/json';

// A1: `moduleResolution: node10` ignores `exports`. core, ui and the plugin map their subpaths through `typesVersions`,
// each to the `.d.cts` that `exports[subpath].require.types` names.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** folder of packages/ -> the subpaths of `exports` that need a `typesVersions` key (the root `.` is not one). */
const SUBPATHS: Readonly<Record<string, readonly string[]>> = {
  core: ['analyzer', 'generator', 'context'],
  ui: ['serialize'],
  unplugin: ['transformer'],
};

function manifest(folder: string): Record<string, unknown> {
  return recordOf(readFileSync(path.join(root, 'packages', folder, 'package.json'), 'utf8'), `packages/${folder}/package.json`);
}

/** `exports[subpath].require.types` of a manifest, or undefined. */
function requireTypes(pkg: Record<string, unknown>, subpath: string): string | undefined {
  const exported = isRecord(pkg.exports) ? pkg.exports[subpath] : undefined;
  const required = isRecord(exported) ? exported.require : undefined;
  const types = isRecord(required) ? required.types : undefined;
  return typeof types === 'string' ? types : undefined;
}

describe('typesVersions', () => {
  it('typesVersions maps the five subpaths to the require types', () => {
    const found: Record<string, unknown> = {};
    for (const [folder, subpaths] of Object.entries(SUBPATHS)) {
      const pkg = manifest(folder);
      const star = isRecord(pkg.typesVersions) ? pkg.typesVersions['*'] : undefined;
      found[folder] = star;
      expect(isRecord(star), `packages/${folder}/package.json declares typesVersions["*"]`).toBe(true);
      if (!isRecord(star)) continue;
      // exactly the subpath keys, plus a `*` catch-all that only a package with a root entry may carry
      const rootTypes = requireTypes(pkg, '.');
      const allowed = rootTypes === undefined ? [...subpaths] : [...subpaths, '*'];
      const keys = Object.keys(star).sort();
      expect(keys.filter((key) => key !== '*'), `${folder} subpath keys`).toEqual([...subpaths].sort());
      for (const key of keys) expect(allowed, `${folder} key ${key}`).toContain(key);
      for (const subpath of subpaths) {
        const target = requireTypes(pkg, `./${subpath}`);
        expect(target, `exports["./${subpath}"].require.types of ${folder}`).toMatch(/\.d\.cts$/);
        expect(star[subpath], `${folder} typesVersions["*"].${subpath}`).toEqual([target]);
      }
      if ('*' in star) expect(star['*'], `${folder} catch-all`).toEqual([rootTypes]);
    }
    expect(Object.keys(found).sort()).toEqual(['core', 'ui', 'unplugin']);
  });
});
