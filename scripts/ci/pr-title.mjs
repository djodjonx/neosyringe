#!/usr/bin/env node
// scripts/ci/pr-title.mjs
// The title must be a conventional commit. A breaking marker in that title and a new MG-nn id in
// contributing/release/breaking-changes.md go together: one without the other fails.
// With --push, a breaking marker on any subject of base..head counts as that marker.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const configPath = path.join(repoRoot, 'commitlint.config.cjs');
const commitlintBin = path.join(repoRoot, 'node_modules/@commitlint/cli/cli.js');

function flag(name) {
  const index = process.argv.indexOf(name);
  if (index < 0) return '';
  return process.argv[index + 1] ?? '';
}

function requireRevision(value) {
  if (value === '') {
    console.error(`cannot read revision: ${value}`);
    process.exit(1);
  }
  const verified = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${value}^{commit}`], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  if (verified.status !== 0) {
    console.error(`cannot read revision: ${value}`);
    process.exit(1);
  }
}

const TABLE = 'contributing/release/breaking-changes.md';

function fileAt(sha, file) {
  const shown = spawnSync('git', ['show', `${sha}:${file}`], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  return shown.status === 0 ? shown.stdout : null;
}

function idsOf(text) {
  const ids = [...text.matchAll(/MG-\d+/g)].map((match) => match[0]);
  return [...new Set(ids)];
}

// The head must hold the table. The base may hold it at the path it had before the move, or not at all.
function headIds(sha) {
  const text = fileAt(sha, TABLE);
  if (text === null) {
    console.error(`cannot read ${TABLE} at ${sha}`);
    process.exit(1);
  }
  return idsOf(text);
}

function baseIds(sha) {
  const text = fileAt(sha, TABLE) ?? fileAt(sha, 'docs/guide/migration.md');
  return text === null ? [] : idsOf(text);
}

function rangeSubjects(from, to) {
  const logged = spawnSync('git', ['log', '--format=%s', `${from}..${to}`], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  if (logged.status !== 0) return [];
  return logged.stdout.split('\n').filter((line) => line !== '');
}

const push = process.argv.includes('--push');
const title = flag('--title');
const base = flag('--base');
const head = flag('--head');

requireRevision(base);
requireRevision(head);

const lint = spawnSync(process.execPath, [commitlintBin, '--config', configPath], {
  input: title,
  encoding: 'utf8',
});
const conventional = lint.status === 0;
if (!conventional) {
  console.error(`title is not a conventional commit: ${title}`);
  process.exit(1);
}

const presentAtBase = new Set(baseIds(base));
const added = headIds(head).filter((id) => !presentAtBase.has(id));
const breakingTitle = /^[a-z]+(\([^)]+\))?!: /;
const judged = push ? [title, ...rangeSubjects(base, head)] : [title];
const marked = judged.some((subject) => breakingTitle.test(subject));
if (added.length > 0 && !marked) {
  console.error(`breaking marker missing: ${added.join(', ')} added to ${TABLE}, the title must use "type(scope)!: ..."`);
  process.exit(1);
}
if (marked && added.length === 0) {
  console.error(`breaking marker without a user row: add an MG-nn row to ${TABLE}, or use a title without "!"`);
  process.exit(1);
}
