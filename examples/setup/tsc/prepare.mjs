// Patches TypeScript 5.9 and 6 for `tsc`. TypeScript 7 is native: there is nothing to patch.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { version } = require('typescript/package.json');

if (Number.parseInt(version, 10) >= 7) {
  console.log(`TypeScript ${version}: ts-patch skipped, build with "npm run build:ts7".`);
} else {
  const tsPatch = path.join(path.dirname(require.resolve('ts-patch/package.json')), 'bin/ts-patch.js');
  // FORCE_COLOR=0: with colours, the file names of `check` are wrapped in escape codes.
  const run = (...args) =>
    spawnSync(process.execPath, [tsPatch, ...args], { cwd: project, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' } });
  const installed = run('install', '-s');
  const checked = installed.status === 0 ? run('check') : installed;
  const output = `${checked.stdout}${checked.stderr}`;
  // ts-patch exits 0 when it fails, so `check` has to say that both files are patched.
  if (checked.status !== 0 || !output.includes('tsc.js is patched') || !output.includes('typescript.js is patched')) {
    console.error(`${output}\nts-patch did not patch TypeScript ${version}.`);
    process.exitCode = 1;
  }
}
