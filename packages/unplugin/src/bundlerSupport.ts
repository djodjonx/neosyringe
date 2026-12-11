/**
 * The bundler plugins NeoSyringe cannot work with. Rollup only: Vite, webpack, Rspack and esbuild read TypeScript in a step
 * that runs after this plugin, or inside the bundler.
 */

/** `@rollup/plugin-typescript` names itself `typescript`. A near-miss such as `typescript-paths` is another plugin. */
const ROLLUP_TYPESCRIPT_PLUGIN = 'typescript';

export function unsupportedBundlerMessage(): string {
  return (
    'NEO_BUNDLER_UNSUPPORTED: @rollup/plugin-typescript compiles TypeScript before NeoSyringe can read it. ' +
    'Replace it with rollup-plugin-esbuild: plugins: [neoSyringePlugin.rollup(), esbuild()].'
  );
}

function pluginNames(plugins: unknown): string[] {
  if (!Array.isArray(plugins)) return [];
  const names: string[] = [];
  for (const entry of plugins as unknown[]) {
    if (Array.isArray(entry)) names.push(...pluginNames(entry));
    else if (typeof entry === 'object' && entry !== null && 'name' in entry && typeof entry.name === 'string') names.push(entry.name);
  }
  return names;
}

/** The message of the refusal for a Rollup build whose input options hold `@rollup/plugin-typescript`, otherwise `undefined`. */
export function unsupportedRollupPlugin(framework: string, inputOptions: unknown): string | undefined {
  if (framework !== 'rollup') return undefined;
  const plugins = typeof inputOptions === 'object' && inputOptions !== null && 'plugins' in inputOptions ? inputOptions.plugins : undefined;
  return pluginNames(plugins).includes(ROLLUP_TYPESCRIPT_PLUGIN) ? unsupportedBundlerMessage() : undefined;
}
