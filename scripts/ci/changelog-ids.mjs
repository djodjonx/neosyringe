#!/usr/bin/env node
// scripts/ci/changelog-ids.mjs
// Gives the breaking lines of a release pull request their [MG-nn], from the list of corrections of this repository.
// Run it in a checkout of the release branch: it rewrites the newest section of each packages/*/CHANGELOG.md
// and, with --body <file>, the body of the pull request. It exits 1 while a breaking line has no id.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const listPath = path.join(repoRoot, 'contributing/release/changelog-corrections.json');
const corrections = new Map(JSON.parse(readFileSync(listPath, 'utf8')).map((entry) => [entry.old, entry.new]));

// `* ` and the scope, the text, then the link of the commit with what follows it, and the `\r` of a CRLF file.
const bullet = /^(\* (?:\*\*[^*]+:\*\* )?)(.*?)((?: \(\[[0-9a-f]+\]\([^)]*\/commit\/[0-9a-f]+\)\).*)?\r?)$/;
const bare = [];

function apply(text, file) {
  let breaking = false;
  return text.split('\n').map((line) => {
    if (/^(#|<\/details>)/.test(line)) breaking = line.startsWith('### ⚠ BREAKING CHANGES');
    const parts = line.match(bullet);
    if (parts === null) return line;
    const [, start, words, end] = parts;
    const corrected = corrections.get(words) ?? words;
    const result = `${start}${corrected}${end}`;
    if (breaking && !/^\[MG-\d+\]/.test(corrected)) {
      bare.push(`${file}: no [MG-nn] on the breaking line "${result.trimEnd()}"`);
    }
    return result;
  }).join('\n');
}

// The sections under the newest one are published: they stay.
function applyToNewest(text, file) {
  const [newest, older] = [...text.matchAll(/^## /gm)].map((match) => match.index);
  if (newest === undefined) return text;
  const end = older ?? text.length;
  return text.slice(0, newest) + apply(text.slice(newest, end), file) + text.slice(end);
}

function rewrite(file, text, corrected) {
  if (corrected !== text) writeFileSync(file, corrected);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const changelogs = (existsSync('packages') ? readdirSync('packages').sort() : [])
  .map((name) => `packages/${name}/CHANGELOG.md`)
  .filter((file) => existsSync(file));
if (changelogs.length === 0) fail(`no packages/*/CHANGELOG.md under ${process.cwd()}`);

// The body is read before anything is written: a wrong path changes nothing.
const option = process.argv.indexOf('--body');
const bodyFile = option < 0 ? null : (process.argv[option + 1] ?? '');
let body = '';
if (bodyFile !== null) {
  try {
    body = readFileSync(bodyFile, 'utf8');
  } catch (error) {
    fail(`cannot read the body file: ${error.message}`);
  }
}

for (const file of changelogs) {
  const text = readFileSync(file, 'utf8');
  rewrite(file, text, applyToNewest(text, file));
}
if (bodyFile !== null) rewrite(bodyFile, body, apply(body, bodyFile));
if (bare.length > 0) fail(bare.join('\n'));
