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
  core: ['analyzer', 'generator', 'context', 'app', 'testing'],
  ui: ['serialize'],
  unplugin: ['transformer', 'bun-preload'],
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
  it('typesVersions maps the eight subpaths to the require types', () => {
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

  it('typesVersions maps app to the require types of the app entry', () => {
    const pkg = manifest('core');
    const star = isRecord(pkg.typesVersions) ? pkg.typesVersions['*'] : undefined;
    const require = requireTypes(pkg, './app');
    expect(require, 'exports["./app"].require.types').toBe('./dist/app/index.d.cts');
    expect(isRecord(star) ? star.app : undefined, 'typesVersions["*"].app').toEqual([require]);
    const exported = isRecord(pkg.exports) ? pkg.exports['./app'] : undefined;
    const imported = isRecord(exported) && isRecord(exported.import) ? exported.import : undefined;
    expect(imported?.types, 'exports["./app"].import.types').toBe('./dist/app/index.d.mts');
    expect(imported?.default, 'exports["./app"].import.default').toBe('./dist/app/index.mjs');
    expect(readFileSync(path.join(root, 'packages/core/tsdown.config.ts'), 'utf8')).toContain("'src/app/index.ts'");
    for (const file of ['tsconfig.json', 'tests/e2e/fixtures/tsconfig.harness.json']) {
      const paths = recordOf(readFileSync(path.join(root, file), 'utf8'), file);
      const compiler = isRecord(paths.compilerOptions) ? paths.compilerOptions : {};
      const map = isRecord(compiler.paths) ? compiler.paths : {};
      expect(JSON.stringify(map['@djodjonx/neosyringe-core/app']), `${file} maps the app entry`).toMatch(/packages\/core\/src\/app\/index\.ts/);
    }
  });

  it('typesVersions maps testing to the require types of the testing entry', () => {
    const pkg = manifest('core');
    const star = isRecord(pkg.typesVersions) ? pkg.typesVersions['*'] : undefined;
    const require = requireTypes(pkg, './testing');
    expect(require, 'exports["./testing"].require.types').toBe('./dist/app/testing.d.cts');
    expect(isRecord(star) ? star.testing : undefined, 'typesVersions["*"].testing').toEqual([require]);
    const exported = isRecord(pkg.exports) ? pkg.exports['./testing'] : undefined;
    const imported = isRecord(exported) && isRecord(exported.import) ? exported.import : undefined;
    expect(imported?.types, 'exports["./testing"].import.types').toBe('./dist/app/testing.d.mts');
    expect(imported?.default, 'exports["./testing"].import.default').toBe('./dist/app/testing.mjs');
    // the build emits the entry, and the source maps resolve it for the type checker
    expect(readFileSync(path.join(root, 'packages/core/tsdown.config.ts'), 'utf8')).toContain("'src/app/testing.ts'");
    for (const file of ['tsconfig.json', 'tests/e2e/fixtures/tsconfig.harness.json']) {
      const paths = recordOf(readFileSync(path.join(root, file), 'utf8'), file);
      const compiler = isRecord(paths.compilerOptions) ? paths.compilerOptions : {};
      const map = isRecord(compiler.paths) ? compiler.paths : {};
      expect(JSON.stringify(map['@djodjonx/neosyringe-core/testing']), `${file} maps the testing entry`).toMatch(/packages\/core\/src\/app\/testing\.ts/);
    }
  });
});
