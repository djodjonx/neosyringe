const { neoSyringePlugin } = require('@djodjonx/neosyringe-plugin');

module.exports = {
  mode: 'production',
  target: 'node',
  entry: './src/main.ts',
  output: { filename: 'main.js' },
  resolve: { extensions: ['.ts', '.js'] },
  module: {
    rules: [{ test: /\.ts$/, loader: 'esbuild-loader' }]
  },
  plugins: [neoSyringePlugin.webpack()]
};
