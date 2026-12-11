import { describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';

const MESSAGE =
  'NEO_BUNDLER_UNSUPPORTED: @rollup/plugin-typescript compiles TypeScript before NeoSyringe can read it. Replace it with rollup-plugin-esbuild: plugins: [neoSyringePlugin.rollup(), esbuild()].';

/** Runs the `buildStart` hook the way a bundler does: Rollup hands it the input options, whose `plugins` is the list. */
function buildStart(plugin: object, plugins: unknown): void {
  const hook: unknown = Reflect.get(plugin, 'buildStart');
  if (typeof hook !== 'function') throw new Error('buildStart is missing');
  Reflect.apply(hook, { warn: () => {} }, [{ plugins }]);
}

/** The `meta` a bundler gives the factory. Only `framework` is read by the guard; the bundler objects are not needed. */
function meta(framework: 'webpack' | 'rspack'): Parameters<typeof neoSyringePlugin.raw>[1] {
  return { framework } as Parameters<typeof neoSyringePlugin.raw>[1];
}

describe('bundler support', () => {
  it('rollup buildStart throws the exact message for a typescript plugin, vite and others pass', () => {
    const typescript = { name: 'typescript' };
    const esbuild = { name: 'esbuild' };
    // A: the TypeScript plugin before NeoSyringe, B: after it.
    expect(() => buildStart(neoSyringePlugin.rollup(), [typescript, { name: 'neosyringe-plugin' }])).toThrow(MESSAGE);
    expect(() => buildStart(neoSyringePlugin.rollup(), [{ name: 'neosyringe-plugin' }, typescript])).toThrow(MESSAGE);
    // The message names no analysis error.
    for (const text of ['useInterface() must have', 'NEO_UNKNOWN_CONTAINER', "Expected ','"]) {
      expect(MESSAGE).not.toContain(text);
    }
    // Not refused: no other plugin, esbuild, a near-miss name, a falsy or nested entry, no plugin list at all.
    expect(() => buildStart(neoSyringePlugin.rollup(), [{ name: 'neosyringe-plugin' }])).not.toThrow();
    expect(() => buildStart(neoSyringePlugin.rollup(), [{ name: 'neosyringe-plugin' }, esbuild])).not.toThrow();
    expect(() => buildStart(neoSyringePlugin.rollup(), [{ name: 'typescript-paths' }])).not.toThrow();
    expect(() => buildStart(neoSyringePlugin.rollup(), [null, undefined, false, 0, ''])).not.toThrow();
    expect(() => buildStart(neoSyringePlugin.rollup(), undefined)).not.toThrow();
    // Another bundler: a plugin named `typescript` is not refused (Vite runs its own TypeScript step before this plugin).
    expect(() => buildStart(neoSyringePlugin.vite(), [typescript])).not.toThrow();
    // `neoSyringePlugin.webpack()` is a webpack plugin class: `raw` gives the hooks of the plugin as webpack runs them.
    expect(() => buildStart(neoSyringePlugin.raw({}, meta('webpack')), [typescript])).not.toThrow();
    expect(() => buildStart(neoSyringePlugin.raw({}, meta('rspack')), [typescript])).not.toThrow();
  });
});
