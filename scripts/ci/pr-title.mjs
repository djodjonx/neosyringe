#!/usr/bin/env node
// scripts/ci/pr-title.mjs
// The title must be a conventional commit. A new MG-nn id in
// docs/guide/migration.md also requires a breaking marker in that title.
// With --push, a breaking marker on any subject of base..head is enough.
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

function migrationIds(sha) {
  const shown = spawnSync('git', ['show', `${sha}:docs/guide/migration.md`], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  if (shown.status !== 0) return [];
  const ids = [...shown.stdout.matchAll(/MG-\d+/g)].map((match) => match[0]);
  return [...new Set(ids)];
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

const presentAtBase = new Set(migrationIds(base));
const added = migrationIds(head).filter((id) => !presentAtBase.has(id));
const breakingTitle = /^[a-z]+(\([^)]+\))?!: /;
const judged = push ? [title, ...rangeSubjects(base, head)] : [title];
if (added.length > 0 && !judged.some((subject) => breakingTitle.test(subject))) {
  console.error(`breaking marker missing: ${added.join(', ')} added to docs/guide/migration.md, the title must use "type(scope)!: ..."`);
  process.exit(1);
}
