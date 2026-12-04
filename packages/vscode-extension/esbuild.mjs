import * as esbuild from 'esbuild';
import { buildWebviewScript } from '@djodjonx/neosyringe-ui';
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const isWatch = process.argv.includes('--watch');

const extensionConfig = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  platform: 'node',
  format: 'cjs',
  external: ['vscode'],
  minify: true,
  sourcemap: true,
  logLevel: 'info',
};

const workerConfig = {
  entryPoints: ['src/analysisWorker.ts'],
  bundle: true,
  outfile: 'dist/analysisWorker.js',
  platform: 'node',
  format: 'cjs',
  minify: true,
  sourcemap: true,
  logLevel: 'info',
};

// Browser bundle: cytoscape + dagre + cytoscape-dagre for the WebView
const cytoscapeConfig = {
  entryPoints: ['src/cytoscape-bundle.js'],
  bundle: true,
  outfile: 'media/cytoscape.js',
  platform: 'browser',
  format: 'iife',
  minify: true,
  logLevel: 'info',
};

/** Ships the panel script with the extension so a load never writes it. */
function writeWebviewScript() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'media');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'webview.js');
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, buildWebviewScript(), 'utf8');
}

/** The bundled compiler looks for `lib.*.d.ts` next to the file it runs from. */
function copyTypeScriptLibs() {
  const require = createRequire(import.meta.url);
  const from = path.dirname(require.resolve('typescript'));
  const to = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    if (!/^lib\..*\.d\.ts$/.test(name)) continue;
    fs.copyFileSync(path.join(from, name), path.join(to, name));
  }
}

if (isWatch) {
  const extension = await esbuild.context(extensionConfig);
  const worker = await esbuild.context(workerConfig);
  await Promise.all([extension.watch(), worker.watch()]);
  copyTypeScriptLibs();
  writeWebviewScript();
  console.log('Watching...');
} else {
  await Promise.all([
    esbuild.build(extensionConfig),
    esbuild.build(cytoscapeConfig),
    esbuild.build(workerConfig),
  ]);
  copyTypeScriptLibs();
  writeWebviewScript();
}
