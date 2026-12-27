#!/usr/bin/env node
// scripts/ci/pr-title.mjs
// The title must be a conventional commit. A breaking marker in that title and a new MG-nn id in
// contributing/release/breaking-changes.md go together: one without the other fails.
// With --push, a breaking marker on any subject of base..head counts as that marker.
// Then every breaking mark of the title and of the commits starts its text with the [MG-nn] of a table row.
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

// release-please copies the text of each mark into the notes: a marked subject, or a footer.
const markedSubject = /^([a-z]+(?:\([^)]+\))?!: )(.*)$/;
const markedFooter = /^(BREAKING CHANGE:\s*)(.*)$/;

// As release-please 17 reads a body: it cuts the message before each of these subjects, and a marked
// subject of any type also counts in the lines of footers that end such a part.
const nextMessage = /\n\n(?=(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([^)]*\))?: )/;
const footerLine = /^(?:BREAKING CHANGE|[^\s():!]+(?:\([^()]*\))?!?)(?::| #)/;
const footerSubject = /^([^\s():!]+(?:\([^()]*\))?!:\s*)(.*)$/;

// The first line is a subject. A blank or indented line goes on with a footer, any other text ends the block.
function footerBlock(part) {
  let block = [];
  for (const line of part.trim().split('\n').slice(1)) {
    if (footerLine.test(line)) block.push(line);
    else if (!/^(\s|$)/.test(line)) block = [];
  }
  return block;
}

// A marked subject counts on the first line, in a nested block and in a footer block, a footer on any line.
function marksOf(message) {
  const [subject, ...body] = message.split(/\r?\n/);
  const marks = [subject.match(markedSubject)];
  const outside = [subject];
  let nested = false;
  for (const line of body) {
    if (line === 'BEGIN_NESTED_COMMIT') nested = true;
    else if (line === 'END_NESTED_COMMIT') {
      nested = false;
      // The block is cut out of the message around it, and leaves an empty line there.
      outside.push('');
    }
    else {
      marks.push(line.match(markedFooter) ?? (nested ? line.match(markedSubject) : null));
      if (!nested) outside.push(line);
    }
  }
  for (const part of outside.join('\n').split(nextMessage)) {
    marks.push(...footerBlock(part).map((line) => line.match(footerSubject)));
  }
  return marks.filter((mark) => mark !== null);
}

// The head of `pull_request` is a merge commit and its base can lag behind `main`: base..head then holds
// commits of other pull requests. head^1..head^2 is the pull request alone. A push judges all it pushes.
function commitsOf(from, to) {
  const merge = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${to}^2`], { cwd: process.cwd() });
  const range = !push && merge.status === 0 ? `${to}^1..${to}^2` : `${from}..${to}`;
  const logged = spawnSync('git', ['log', '--reverse', '-z', '--format=%h%n%B', range], {
    cwd: process.cwd(),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (logged.status !== 0) {
    console.error(`cannot read the commits of ${range}`);
    process.exit(1);
  }
  return logged.stdout.split('\0').filter((entry) => entry !== '').map((entry) => {
    const end = entry.indexOf('\n');
    return { where: entry.slice(0, end), message: entry.slice(end + 1) };
  });
}

// An id named in the prose of the file is not a row.
function rowIds(sha) {
  const rows = (fileAt(sha, TABLE) ?? '').split('\n').filter((line) => line.startsWith('|'));
  return new Set(idsOf(rows.join('\n')));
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

const rows = rowIds(head);
const problems = [];
for (const { where, message } of [{ where: 'title', message: title }, ...commitsOf(base, head)]) {
  for (const [line, prefix, text] of marksOf(message)) {
    const id = text.match(/^\[(MG-\d+)\]/)?.[1];
    if (id === undefined) {
      problems.push(`no [MG-nn] at the start of the text of ${where}: "${line}". Write: ${prefix.trimEnd()} [MG-nn] ${text || '...'}`);
    } else if (!rows.has(id)) {
      problems.push(`${id} of ${where} is not a row of ${TABLE}: "${line}"`);
    }
  }
}
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
