import * as esbuild from 'esbuild';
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

// Browser bundle: the page of the panel
const pageConfig = {
  entryPoints: ['src/map/main.ts'],
  bundle: true,
  outfile: 'media/map.js',
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  minify: true,
  logLevel: 'info',
};

/** The style sheet and the icon font of the page. The font is the one VS Code draws its own icons with. */
function copyPageAssets() {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const to = path.join(root, 'media');
  fs.mkdirSync(to, { recursive: true });
  fs.copyFileSync(path.join(root, 'src/map/map.css'), path.join(to, 'map.css'));
  fs.copyFileSync(createRequire(import.meta.url).resolve('@vscode/codicons/dist/codicon.ttf'), path.join(to, 'codicon.ttf'));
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
  const page = await esbuild.context(pageConfig);
  await Promise.all([extension.watch(), worker.watch(), page.watch()]);
  copyTypeScriptLibs();
  copyPageAssets();
  console.log('Watching...');
} else {
  await Promise.all([
    esbuild.build(extensionConfig),
    esbuild.build(pageConfig),
    esbuild.build(workerConfig),
  ]);
  copyTypeScriptLibs();
  copyPageAssets();
}
