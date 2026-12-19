import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';
import { Hooks, NEO, Workspace } from './helpers/session-harness';

// The plugin runs on a real project: a tsconfig on disk, a real program, the real analyzer and generator.

const workspace = new Workspace();
afterEach(() => workspace.release());

describe('neoSyringePlugin', () => {
  const plugin = neoSyringePlugin.vite(); // Using vite flavor for testing

  it('should ignore files that do not contain defineBuilderConfig', () => {
    // @ts-expect-error - testing specific method
    const transform = plugin.transform as (code: string, id: string) => string | undefined;

    const result = transform('const x = 1;', 'file.ts');
    expect(result).toBeUndefined();
  });

  it('should throw if tsconfig is not found', () => {
    // A directory with no tsconfig.json above it: the temporary directory of the system.
    workspace.chdir(workspace.tempDir('neosyringe-no-tsconfig-'));
    const hooks = new Hooks(neoSyringePlugin.vite());

    expect(() => hooks.transform('file.ts', 'defineBuilderConfig({})')).toThrow('[NeoSyringe] Could not find tsconfig.json');
  });

  it('should process files with defineBuilderConfig and valid tsconfig', () => {
    const dir = workspace.tempDir('neosyringe-plugin-valid-');
    workspace.chdir(dir);
    workspace.writeTsconfig(dir);
    workspace.writeFiles(dir, {
      'file.ts': `${NEO}\nclass Service {}\nexport const container = defineBuilderConfig({ injections: [{ token: Service }] });\n`,
      'other.ts': 'export const other = 1;\n',
    });
    const hooks = workspace.vite(path.join(dir, 'tsconfig.json'));

    const output = hooks.transform(path.join(dir, 'file.ts'));

    // The marker call is replaced by the generated container, and a file with no marker stays as it was.
    expect(output).not.toContain('defineBuilderConfig({');
    expect(output).toContain('class NeoContainer');
    expect(output).toContain('new Service()');
    expect(hooks.transform(path.join(dir, 'other.ts'))).toBe('export const other = 1;\n');
  });

  it('should include .ts, .tsx and JavaScript files, and nothing else', () => {
      // @ts-expect-error - testing specific method
      const include = plugin.transformInclude as (id: string) => boolean;

      expect(include('test.ts')).toBe(true);
      expect(include('test.tsx')).toBe(true);
      // JavaScript ids reach transform so that a container there is refused, not shipped (#82).
      expect(include('test.js')).toBe(true);
      expect(include('test.css')).toBe(false);
  });
});
