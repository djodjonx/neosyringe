#!/usr/bin/env node
// scripts/ci/check-dist.mjs
// Fails when a published package declares an entry that is not on disk.
// Private packages are skipped (the VS Code extension is not an npm publish).
// A package with only a bin, and no main, is still checked.
// A workspace also requires each public manifest to name the root repository.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? process.cwd());

function packageDirs(start) {
  const packagesDir = path.join(start, 'packages');
  if (existsSync(packagesDir) && statSync(packagesDir).isDirectory()) {
    return readdirSync(packagesDir)
      .map((name) => path.join(packagesDir, name))
      .filter((dir) => existsSync(path.join(dir, 'package.json')));
  }
  if (!existsSync(path.join(start, 'package.json'))) {
    console.error(`missing package.json in ${start}`);
    process.exit(1);
  }
  return [start];
}

function collectPaths(node, out) {
  if (typeof node === 'string') {
    if (node.startsWith('.')) out.push(node);
    return;
  }
  if (node && typeof node === 'object') {
    for (const value of Object.values(node)) collectPaths(value, out);
  }
}

function binEntries(pkg) {
  const rels = [];
  if (typeof pkg.bin === 'string') rels.push(pkg.bin);
  else if (pkg.bin && typeof pkg.bin === 'object') {
    for (const value of Object.values(pkg.bin)) {
      if (typeof value === 'string') rels.push(value);
    }
  }
  return rels;
}

function packageEntries(pkg) {
  const rels = [];
  for (const field of ['main', 'module', 'types']) {
    if (typeof pkg[field] === 'string') rels.push(pkg[field]);
  }
  collectPaths(pkg.exports, rels);
  return rels;
}

const missing = [];
const failures = [];

function requireFile(dir, rel) {
  const file = path.join(dir, rel);
  if (!existsSync(file)) missing.push(file);
}

function readWorkspace(start) {
  const packagesDir = path.join(start, 'packages');
  if (!existsSync(packagesDir) || !statSync(packagesDir).isDirectory()) return undefined;
  const rootPkg = JSON.parse(readFileSync(path.join(start, 'package.json'), 'utf8'));
  const rootUrl = rootPkg.repository?.url;
  if (typeof rootUrl !== 'string' || rootUrl === '') failures.push(`${rootPkg.name}: missing repository.url`);
  return { rootUrl };
}

function dotted(pkg, field) {
  let value = pkg;
  for (const key of field.split('.')) {
    if (!value || typeof value !== 'object') return undefined;
    value = value[key];
  }
  return value;
}

const workspace = readWorkspace(root);

for (const dir of packageDirs(root)) {
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  if (pkg.private === true) continue;
  if (workspace) {
    const rel = path.relative(root, dir).split(path.sep).join('/');
    if (pkg.repository?.url !== workspace.rootUrl || pkg.repository?.directory !== rel) {
      failures.push(`${pkg.name}: repository must be ${workspace.rootUrl} with directory ${rel}`);
    }
    for (const field of ['homepage', 'bugs.url', 'engines.node']) {
      const value = dotted(pkg, field);
      if (typeof value !== 'string' || value === '') failures.push(`${pkg.name}: missing ${field}`);
    }
  }
  for (const rel of binEntries(pkg)) requireFile(dir, rel);
  for (const rel of packageEntries(pkg)) requireFile(dir, rel);
  checkExportFormats(pkg);
}

function mismatch(name, entry, condition) {
  return `types of ${name} ${entry} (${condition}) do not match its module format`;
}

function checkExportFormats(pkg) {
  const map = pkg.exports;
  if (!map || typeof map !== 'object') return;
  for (const [entry, node] of Object.entries(map)) {
    if (!node || typeof node !== 'object') continue;
    if (typeof node.types === 'string') {
      if (typeof node.require === 'string' && node.require.endsWith('.cjs') && !node.types.endsWith('.d.cts')) {
        failures.push(mismatch(pkg.name, entry, 'require'));
      }
      if (typeof node.import === 'string' && node.import.endsWith('.mjs') && !node.types.endsWith('.d.mts')) {
        failures.push(mismatch(pkg.name, entry, 'import'));
      }
    }
    for (const condition of ['import', 'require']) {
      const branch = node[condition];
      if (!branch || typeof branch !== 'object' || typeof branch.default !== 'string' || typeof branch.types !== 'string') continue;
      if (branch.default.endsWith('.cjs') && !branch.types.endsWith('.d.cts')) {
        failures.push(mismatch(pkg.name, entry, condition));
      }
      if (branch.default.endsWith('.mjs') && !branch.types.endsWith('.d.mts')) {
        failures.push(mismatch(pkg.name, entry, condition));
      }
    }
  }
}

if (failures.length > 0 || missing.length > 0) {
  for (const line of failures) console.error(line);
  for (const file of missing) console.error(`missing dist entry: ${file}`);
  process.exit(1);
}
