#!/usr/bin/env node
// scripts/ci/core-pin.mjs [root]
// Core promises no compatibility between versions: every package that names it uses
// `workspace:*`, which is published as one exact version.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = '@djodjonx/neosyringe-core';
const FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

const root = process.argv[2] ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const packagesDir = path.join(root, 'packages');
const folders = existsSync(packagesDir) ? readdirSync(packagesDir).sort() : [];

const checked = [];
const loose = [];
for (const folder of folders) {
  const file = path.join(packagesDir, folder, 'package.json');
  if (!existsSync(file)) continue;
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  const ranges = FIELDS.map((field) => manifest[field]?.[CORE]).filter((range) => range !== undefined);
  if (ranges.length === 0) continue;
  checked.push(manifest.name);
  for (const range of ranges) {
    if (range !== 'workspace:*') loose.push(`${manifest.name} depends on ${CORE} by ${range}`);
  }
}

if (checked.length === 0) loose.push(`no package names ${CORE}`);
if (loose.length > 0) {
  console.error(loose.join('\n'));
  process.exit(1);
}
console.log(checked.join('\n'));
