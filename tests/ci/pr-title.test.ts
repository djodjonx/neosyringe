import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'scripts/ci/pr-title.mjs');
const plain = 'fix(core): refuse unreadable configuration shapes';
const breaking = 'feat(core)!: refuse unreadable configuration shapes';
const baseIds = Array.from({ length: 12 }, (_, index) => `MG-${String(index + 1).padStart(2, '0')}`);
/** The file that holds the `MG-nn` rows. The page of the guide that held them before is only read at the base. */
const TABLE = 'contributing/release/breaking-changes.md';
const OLD_TABLE = 'docs/guide/migration.md';
const NO_USER_ROW = `breaking marker without a user row: add an MG-nn row to ${TABLE}, or use a title without "!"\n`;

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

function git(cwd: string, args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function migration(ids: string[], trailer = ''): string {
  const rows = ids.map((id) => `| before | now | (${id}) |`).join('\n');
  return `${rows}\n${trailer}`;
}

function repo(headIds: string[], trailer = ''): { dir: string; base: string; head: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-pr-title-'));
  dirs.push(dir);
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'NeoSyringe Test']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  const file = path.join(dir, TABLE);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, migration(baseIds));
  git(dir, ['add', TABLE]);
  git(dir, ['commit', '-m', 'base']);
  const base = git(dir, ['rev-parse', 'HEAD']);
  writeFileSync(file, migration(headIds, trailer));
  git(dir, ['add', TABLE]);
  git(dir, ['commit', '-m', 'head']);
  const head = git(dir, ['rev-parse', 'HEAD']);
  return { dir, base, head };
}

function runAt(dir: string, base: string, head: string, title: string, extra: string[] = []) {
  return spawnSync(process.execPath, [script, ...extra, '--base', base, '--head', head, '--title', title], {
    cwd: dir,
    encoding: 'utf8',
  });
}

function rangeRepo(subjects: string[], ids: string[] = [...baseIds, 'MG-13']): { dir: string; base: string; head: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-pr-title-'));
  dirs.push(dir);
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'NeoSyringe Test']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  const file = path.join(dir, TABLE);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, migration(baseIds));
  git(dir, ['add', TABLE]);
  git(dir, ['commit', '-m', 'base']);
  const base = git(dir, ['rev-parse', 'HEAD']);
  subjects.forEach((subject, index) => {
    writeFileSync(file, migration(ids, `\nstep ${index}\n`));
    git(dir, ['add', TABLE]);
    git(dir, ['commit', '-m', subject]);
  });
  const head = git(dir, ['rev-parse', 'HEAD']);
  return { dir, base, head };
}

function run(title: string, headIds: string[], trailer = '') {
  const { dir, base, head } = repo(headIds, trailer);
  return runAt(dir, base, head, title);
}

/** A repository whose base holds `baseFile` (or nothing) and whose head holds `headFile` (or nothing), each with its ids. */
function moved(base: { file: string; ids: string[] } | null, head: { file: string; ids: string[] } | null): { dir: string; base: string; head: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-pr-title-'));
  dirs.push(dir);
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'NeoSyringe Test']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  writeFileSync(path.join(dir, 'README.md'), 'start\n');
  if (base !== null) {
    mkdirSync(path.dirname(path.join(dir, base.file)), { recursive: true });
    writeFileSync(path.join(dir, base.file), migration(base.ids));
  }
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-m', 'base']);
  const baseSha = git(dir, ['rev-parse', 'HEAD']);
  if (base !== null) git(dir, ['rm', '-q', base.file]);
  if (head !== null) {
    mkdirSync(path.dirname(path.join(dir, head.file)), { recursive: true });
    writeFileSync(path.join(dir, head.file), migration(head.ids));
  }
  writeFileSync(path.join(dir, 'README.md'), 'moved\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-m', 'head']);
  return { dir, base: baseSha, head: git(dir, ['rev-parse', 'HEAD']) };
}

describe('pr-title', () => {
  it('new path adds MG-31 with a plain title fails', () => {
    const result = run(plain, [...baseIds, 'MG-31']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`breaking marker missing: MG-31 added to ${TABLE}, the title must use "type(scope)!: ..."`);
  });

  it('head without breaking-changes.md fails', () => {
    // The old path is a fallback of the base only: a head that holds the table there and not at the new path fails too.
    for (const left of [null, { file: OLD_TABLE, ids: baseIds }]) {
      const { dir, base, head } = moved({ file: TABLE, ids: baseIds }, left);
      const result = runAt(dir, base, head, plain);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(`cannot read ${TABLE} at ${head}`);
    }
  });

  it('moving the file adds no id', () => {
    const same = moved({ file: OLD_TABLE, ids: baseIds }, { file: TABLE, ids: baseIds });
    const kept = runAt(same.dir, same.base, same.head, plain);
    expect(kept.stderr).toBe('');
    expect(kept.status).toBe(0);
    const grown = moved({ file: OLD_TABLE, ids: baseIds }, { file: TABLE, ids: [...baseIds, 'MG-13'] });
    const caught = runAt(grown.dir, grown.base, grown.head, plain);
    expect(caught.status).toBe(1);
    expect(caught.stderr).toContain(`breaking marker missing: MG-13 added to ${TABLE}`);
  });

  it('no file at base counts every id as added', () => {
    const { dir, base, head } = moved(null, { file: TABLE, ids: ['MG-01', 'MG-02'] });
    const result = runAt(dir, base, head, plain);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`breaking marker missing: MG-01, MG-02 added to ${TABLE}`);
  });

  it('adds MG-13 with a plain title fails and names MG-13', () => {
    const result = run(plain, [...baseIds, 'MG-13']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      `breaking marker missing: MG-13 added to ${TABLE}, the title must use "type(scope)!: ..."`,
    );
  });

  it('adds MG-13 and MG-14 with a plain title fails and names both', () => {
    const result = run(plain, [...baseIds, 'MG-13', 'MG-14']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('MG-13, MG-14');
  });

  it('removes MG-12 with a plain title passes', () => {
    const result = run(plain, baseIds.filter((id) => id !== 'MG-12'));
    expect(result.status).toBe(0);
  });

  it('adds MG-13 with a breaking title passes', () => {
    const result = run(breaking, [...baseIds, 'MG-13']);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });

  it('adds no row with a plain title passes', () => {
    const result = run(plain, baseIds, '\n');
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });

  it('title Global delivery, stages A to G fails as not conventional', () => {
    const result = run('Global delivery, stages A to G', baseIds, '\n');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('title is not a conventional commit: Global delivery, stages A to G');
  });

  it('empty title fails as not conventional', () => {
    const result = run('', baseIds, '\n');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('title is not a conventional commit:');
  });

  it('title feat fails as not conventional', () => {
    const result = run('feat', baseIds, '\n');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('title is not a conventional commit: feat');
  });

  it('bad head sha deadbeef fails', () => {
    const { dir, base } = repo(baseIds, '\n');
    const result = runAt(dir, base, 'deadbeef', plain);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('cannot read revision: deadbeef');
  });

  it('empty base fails', () => {
    const { dir, head } = repo(baseIds, '\n');
    const result = runAt(dir, '', head, plain);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('cannot read revision:');
  });

  it('duplicate MG-13 in prose is named once', () => {
    const result = run(plain, [...baseIds, 'MG-13'], '\nThe id MG-13 is named again.\n');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('breaking marker missing: MG-13 added');
    expect(result.stderr).not.toContain('MG-13, MG-13');
  });

  it('push range with a marked first commit and a plain last subject passes', () => {
    const { dir, base, head } = rangeRepo([breaking, plain]);
    const result = runAt(dir, base, head, plain, ['--push']);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });

  it('push range of unmarked subjects that adds MG-13 fails and names MG-13', () => {
    const { dir, base, head } = rangeRepo([plain, 'fix(docs): reword the guide']);
    const result = runAt(dir, base, head, 'fix(docs): reword the guide', ['--push']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('breaking marker missing: MG-13');
  });

  it('push range with title Global delivery, stages A to G fails as not conventional', () => {
    const { dir, base, head } = rangeRepo([breaking, plain]);
    const result = runAt(dir, base, head, 'Global delivery, stages A to G', ['--push']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('title is not a conventional commit: Global delivery, stages A to G');
  });

  it('no push flag, a range with a marked subject and a plain title fails', () => {
    const { dir, base, head } = rangeRepo([breaking, plain]);
    const result = runAt(dir, base, head, plain);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('breaking marker missing');
  });

  it('an internal row passes with a plain title and fails with a marker', () => {
    const internal = '\n## Internal rows\n\n| Id | Change |\n|----|--------|\n| IN-01 | a change inside the repo |\n';
    const passed = run(plain, baseIds, internal);
    expect(passed.stderr).toBe('');
    expect(passed.status).toBe(0);
    const refused = run(breaking, baseIds, internal);
    expect(refused.stderr).toBe(NO_USER_ROW);
    expect(refused.status).toBe(1);
  });

  it('a marker with no new row fails and asks for a user row or a plain title', () => {
    for (const title of [breaking, 'fix!: refuse unreadable configuration shapes']) {
      const result = run(title, baseIds, '\n');
      expect(result.stderr, title).toBe(NO_USER_ROW);
      expect(result.status, title).toBe(1);
    }
  });

  it('push range with a marked subject and no new user row fails', () => {
    // The marked subject is not the last one, and then it is the title alone.
    for (const [subjects, title] of [
      [[breaking, plain], plain],
      [[plain], breaking],
    ] as const) {
      const { dir, base, head } = rangeRepo([...subjects], baseIds);
      const result = runAt(dir, base, head, title, ['--push']);
      expect(result.stderr, title).toBe(NO_USER_ROW);
      expect(result.status, title).toBe(1);
    }
  });
});
