const { createRequire } = require('node:module');
const path = require('node:path');

// A webpack loader that strips TypeScript with esbuild and hands back a source map that already holds the one of the
// step before it: esbuild reads an inline `sourceMappingURL` of its input and chains it, so the map of the plugin
// transform (enforce 'pre', which runs before this loader) is not lost. webpack does not compose the maps of two loaders.
const pluginRequire = createRequire(path.join(__dirname, '../../package.json'));
const esbuild = pluginRequire('esbuild');

module.exports = function typescriptWithMap(source, inputMap) {
  let input = source;
  if (inputMap) {
    const text = typeof inputMap === 'string' ? inputMap : JSON.stringify(inputMap);
    input = `${source}\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(text).toString('base64')}`;
  }
  const result = esbuild.transformSync(input, { loader: 'ts', format: 'esm', target: 'es2022', sourcemap: true, sourcefile: this.resourcePath });
  this.callback(null, result.code, result.map);
};
