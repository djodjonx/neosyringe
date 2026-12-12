import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadPackageVersions } from '../../docs/.vitepress/package-versions.data';

// neosyringe: dossier-test
// T21-A05 and T21-A06: the delivery dossier is checked against the repository.
// It reads contributing/release/qualification.md and the test files it names. No clock, no network.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dossierPath = path.join(root, 'contributing/release/qualification.md');
const BASE_CI_RUN = '42218196764';
const STATUS = /^(local|not executed|remote CI \(run id (\d+)\))$/;
const REQUIRED_COMMANDS = [
  'pnpm build',
  'pnpm lint',
  'pnpm typecheck',
  'pnpm test',
  'pnpm test:e2e',
  'pnpm test:coverage',
  'pnpm docs:build',
  'pnpm test:ci',
  'node scripts/ci/consumer-dist.mjs',
];

/**
 * What is wrong with the status of a row of "Commands run". That table lists runs of the candidate:
 * `remote CI (run id N)` is allowed for a candidate run, never for the base run, which only the text
 * may cite when it labels it as the base.
 */
function statusProblem(status: string): string | undefined {
  const match = STATUS.exec(status);
  if (match === null) return `status "${status}" is not local, not executed or remote CI (run id N)`;
  if (match[2] === BASE_CI_RUN) return `the base run ${BASE_CI_RUN} is not a result of the candidate`;
  return undefined;
}

function dossier(): string {
  return readFileSync(dossierPath, 'utf8');
}

/** The text under `## title`, up to the next level-2 heading. */
function section(text: string, title: string): string {
  const start = text.indexOf(`\n## ${title}\n`);
  expect(start, `missing section "${title}"`).toBeGreaterThanOrEqual(0);
  const body = text.slice(start + 1);
  const next = body.indexOf('\n## ', 4);
  return next < 0 ? body : body.slice(0, next);
}

/** Table rows without the header and the separator, each one as trimmed cells. */
function tableRows(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.slice(1, line.lastIndexOf('|')).split('|').map((cell) => cell.trim()))
    .filter((cells) => !cells.every((cell) => /^-+$/.test(cell)))
    .slice(1);
}

interface Ref {
  file: string;
  title: string;
}

/** Every `file::test name` code span of a text. */
function refsIn(text: string): Ref[] {
  return [...text.matchAll(/`([^`\s][^`]*?\.ts)::([^`]+)`/g)].map((match) => ({
    file: match[1] ?? '',
    title: match[2] ?? '',
  }));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** What is wrong with a reference, or undefined when the file holds a test with exactly that title. */
function problemWith(ref: Ref): string | undefined {
  if (ref.file.includes('..') || path.isAbsolute(ref.file)) return `${ref.file}: path leaves the repository`;
  const full = path.join(root, ref.file);
  if (!existsSync(full)) return `${ref.file}: file does not exist`;
  const source = readFileSync(full, 'utf8');
  const named = new RegExp(`\\b(?:it|test)\\(\\s*(['"\`])${escapeRegExp(ref.title)}\\1`);
  return named.test(source) ? undefined : `${ref.file}: no test is titled "${ref.title}"`;
}

function problemsOf(refs: Ref[]): string[] {
  return refs.map(problemWith).filter((problem): problem is string => problem !== undefined);
}

function nsRows(text: string): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  for (const cells of tableRows(section(text, 'NS001-NS017'))) rows.set(cells[0] ?? '', cells);
  return rows;
}

describe('T21 dossier', () => {
  it('T21-A05 every NS row names an existing file::test name', () => {
    const problems: string[] = [];
    for (const [id, cells] of nsRows(dossier())) {
      const refs = refsIn(cells.join(' '));
      if (refs.length === 0) problems.push(`${id}: no file::test name`);
      for (const problem of problemsOf(refs)) problems.push(`${id}: ${problem}`);
    }
    expect(problems).toEqual([]);
  });

  it('T21-A05 every other file::test name of the dossier exists too', () => {
    const text = dossier();
    const ns = section(text, 'NS001-NS017');
    const outside = refsIn(text.replace(ns, ''));
    expect(outside.length).toBeGreaterThan(0);
    expect(problemsOf(outside)).toEqual([]);
  });

  it('T21-A05 a row that names a missing test or file is reported', () => {
    const table = [
      '| NS | Finding | Tests |',
      '|----|---------|-------|',
      '| NS999 | Made up | `tests/ci/t21-dossier.test.ts::a title nobody wrote` |',
      '| NS998 | Made up | `tests/ci/no-such-file.test.ts::T21-A06 every command row has a status` |',
      '| NS997 | Real | `tests/ci/t21-dossier.test.ts::T21-A05 NS001..NS017 all have a row` |',
    ].join('\n');
    const rows = tableRows(table);
    expect(rows.map((cells) => problemsOf(refsIn(cells.join(' '))))).toEqual([
      ['tests/ci/t21-dossier.test.ts: no test is titled "a title nobody wrote"'],
      ['tests/ci/no-such-file.test.ts: file does not exist'],
      [],
    ]);
  });

  it('T21-A05 NS001..NS017 all have a row', () => {
    const rows = nsRows(dossier());
    const expected = Array.from({ length: 17 }, (_, index) => `NS${String(index + 1).padStart(3, '0')}`);
    expect([...rows.keys()]).toEqual(expected);
  });

  it('T21-A05 versions section names package-versions.data.ts', () => {
    const versions = section(dossier(), 'Versions');
    // The page is read on GitHub, where a Vue component is not rendered: a sentence and a command replace it.
    expect(dossier()).not.toContain('<script setup>');
    expect(versions).not.toContain('<PackageVersions />');
    expect(versions).toContain('docs/.vitepress/package-versions.data.ts');
    expect(versions).toContain(
      "node -e \"import('./docs/.vitepress/package-versions.data.ts').then((m) => console.table(m.loadPackageVersions()))\"",
    );
    const listed = loadPackageVersions().sort((a, b) => a.directory.localeCompare(b.directory));
    const onDisk = readdirSync(path.join(root, 'packages'))
      .filter((name) => existsSync(path.join(root, 'packages', name, 'package.json')))
      .map((name) => {
        const manifest = JSON.parse(readFileSync(path.join(root, 'packages', name, 'package.json'), 'utf8')) as {
          name: string;
          version: string;
        };
        return { name: manifest.name, directory: `packages/${name}`, version: manifest.version };
      })
      .sort((a, b) => a.directory.localeCompare(b.directory));
    expect(listed).toEqual(onDisk);
  });

  it('T21-A06 every command row has a status', () => {
    const rows = tableRows(section(dossier(), 'Commands run'));
    expect(rows.length).toBeGreaterThanOrEqual(REQUIRED_COMMANDS.length);
    const problems: string[] = [];
    for (const cells of rows) {
      const [, command = '', status = '', exit = '', result = ''] = cells;
      const statusError = statusProblem(status);
      if (statusError !== undefined) {
        problems.push(`"${command}": ${statusError}`);
        continue;
      }
      if (status === 'local' && !/^\d+$/.test(exit)) problems.push(`"${command}": local row without an exit code`);
      if (result === '') problems.push(`"${command}": no result`);
    }
    expect(problems).toEqual([]);
    const commands = rows.map((cells) => (cells[1] ?? '').replace(/`/g, ''));
    for (const required of REQUIRED_COMMANDS) {
      expect(commands, `no row for ${required}`).toContain(required);
    }
  });

  it('T21-A06 a command row cannot cite the base run, a candidate run id is allowed', () => {
    expect(statusProblem('local')).toBeUndefined();
    expect(statusProblem('not executed')).toBeUndefined();
    expect(statusProblem('remote CI (run id 99999999999)')).toBeUndefined();
    expect(statusProblem(`remote CI (run id ${BASE_CI_RUN})`)).toBe(
      `the base run ${BASE_CI_RUN} is not a result of the candidate`,
    );
    expect(statusProblem('green')).toBe('status "green" is not local, not executed or remote CI (run id N)');
  });

  it('T21-A06 the base CI run is never presented as the candidate', () => {
    const text = dossier();
    const lines = text.split('\n').filter((line) => line.includes(BASE_CI_RUN));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line, line).toMatch(/base/i);
    expect(text).toContain('`bf23efa`');
    expect(text).toMatch(/pull request body/);
    expect(text).not.toContain('PENDING');
  });
});

const readinessPath = path.join(root, 'contributing/release/production-readiness.md');
const matrixPath = 'packages/core/tests/generator/t00-contract-matrix.test.ts';
const BASE_SHA = '8c988f170fa5def25239213529c279a7814bbbee';
const AXES = {
  profile: ['full', 'minimal'],
  mode: ['open', 'closed'],
  timing: ['sync', 'async'],
  owner: ['root', 'scope', 'parent'],
} as const;

function contractKeys(): string[] {
  const keys: string[] = [];
  for (const profile of AXES.profile) {
    for (const mode of AXES.mode) {
      for (const timing of AXES.timing) {
        for (const owner of AXES.owner) keys.push(`${profile} ${mode} ${timing} ${owner}`);
      }
    }
  }
  return keys;
}

describe('T00 production readiness', () => {
  it('T00 production-readiness table covers every contract cell once', () => {
    const text = readFileSync(readinessPath, 'utf8');
    expect(text).toContain(BASE_SHA);
    expect(text).toContain('missing, stale or failing evidence');
    const rows = tableRows(text);
    const keys = rows.map((cells) => `${cells[0] ?? ''} ${cells[1] ?? ''} ${cells[2] ?? ''} ${cells[3] ?? ''}`);
    expect(keys).toHaveLength(24);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual([...contractKeys()].sort());
    const matrix = readFileSync(path.join(root, matrixPath), 'utf8');
    const problems: string[] = [];
    for (const cells of rows) {
      const key = `${cells[0] ?? ''} ${cells[1] ?? ''} ${cells[2] ?? ''} ${cells[3] ?? ''}`;
      const ref = (cells[4] ?? '').replace(/`/g, '');
      const title = `T00 ${key}`;
      if (ref !== `${matrixPath}::${title}`) problems.push(`${key}: ${ref}`);
      const named = new RegExp(`\\bit\\(\\s*(['"\`])${escapeRegExp(title)}\\1`);
      if (!named.test(matrix)) problems.push(`${matrixPath}: no test is titled "${title}"`);
    }
    expect(problems).toEqual([]);
  });
});

const FQ_RUN = '49032332363';
const FQ_SHORT = '8c988f1';
const FQ_CI_RUN = '49031338073';
const FQ_ARTIFACT = `https://github.com/djodjonx/neosyringe/actions/runs/${FQ_RUN}/artifacts/16644246715`;
const FQ_DIR = 'contributing/benchmarks/data/full-qualification-8c988f1';
const FQ_JOBS = [
  'E2E',
  'Security audit',
  'Distribution (TypeScript 6.0.3)',
  'Distribution (TypeScript 5.9.3)',
  'Test (Node 22)',
  'Test (Node 24)',
  'Test (Node 26)',
  'TypeScript 6 (Node 22)',
  'Consumer types',
  'Windows (Node 22)',
  'Historical migration',
  'Workflow validation',
  'PR title',
  'Framework examples',
  'Docs',
  'Required checks',
];
const FQ_FILES = {
  'results.json': { bytes: 7490, sha256: '9192daa4e779ec1703d29e68effc03bd20f26d2aa490214b0caa51d779cef948' },
  'bench-budget.log': { bytes: 317, sha256: '18de8839b0459c90512f1afb767ba88908bf29db9156586b9edc3abd4ba1ef1e' },
  'performance/historical-small/budget.log': {
    bytes: 31618,
    sha256: 'a44af7574509bbcd4046e959859d8a87a853feedf8ab1162ebcc15d899cf98f1',
  },
} as const;
const FQ_PENDING = [
  'benchmarks',
  'e2e',
  'topic-00',
  'topic-01',
  'topic-03',
  'topic-05',
  'topic-09',
  'topic-13',
  'topic-14',
  'topic-18',
  'topic-23',
  'unit',
];

type LedgerRow = {
  id: string;
  status: string;
  commands: string[];
  missing?: string;
  note: string;
  ci: { run: string; sha: string; workflow: string; jobs: string[] };
};

const ledgerFile = path.join(root, 'contributing/release/qualification-ledger.json');

function ledgerRows(): LedgerRow[] {
  return (JSON.parse(readFileSync(ledgerFile, 'utf8')) as { entries: LedgerRow[] }).entries;
}

function row(id: string): LedgerRow {
  const found = ledgerRows().find((entry) => entry.id === id);
  expect(found, `ledger row ${id}`).toBeDefined();
  return found as LedgerRow;
}

describe('FQ full qualification record, run 49032332363', () => {
  it('FQ1 production-readiness cites the full qualification run, its failure and the artifact', () => {
    const text = readFileSync(readinessPath, 'utf8');
    expect(text.split('\n')[2]).toContain('8c988f170fa5def25239213529c279a7814bbbee');
    expect(text).toContain(FQ_RUN);
    expect(text).toMatch(/`failure`/);
    expect(text).toContain(FQ_ARTIFACT);
    expect(text).toContain('30 days');
  });

  it('FQ2 every ledger note names run 49032332363 and 8c988f1 and none names 9a83cb1 or 30faf790', () => {
    const raw = readFileSync(ledgerFile, 'utf8');
    expect(raw).not.toContain('9a83cb1');
    expect(raw).not.toContain('30faf790');
    const bad = ledgerRows().filter((entry) => !entry.note.includes(FQ_RUN) || !entry.note.includes(FQ_SHORT));
    expect(bad.map((entry) => entry.id)).toEqual([]);
  });

  it('FQ3 every ledger ci is the CI run 49031338073 of 8c988f1 with jobs of that run', () => {
    const problems: string[] = [];
    for (const entry of ledgerRows()) {
      const { run, sha, workflow, jobs } = entry.ci;
      if (run !== FQ_CI_RUN) problems.push(`${entry.id}: run ${run}`);
      if (workflow !== 'CI') problems.push(`${entry.id}: workflow ${workflow}`);
      if (sha !== BASE_SHA) problems.push(`${entry.id}: sha ${sha}`);
      if (jobs.length === 0) problems.push(`${entry.id}: no jobs`);
      for (const job of jobs) if (!FQ_JOBS.includes(job)) problems.push(`${entry.id}: job ${job}`);
    }
    expect(problems).toEqual([]);
  });

  it('FQ4 the statuses, the benchmarks notes and the passed rows match the run', () => {
    const rows = ledgerRows();
    expect(rows.filter((entry) => entry.status === 'passed')).toHaveLength(23);
    expect(
      rows
        .filter((entry) => entry.status === 'pending')
        .map((entry) => entry.id)
        .sort(),
    ).toEqual(FQ_PENDING);
    const wanted = [
      'bench-budget',
      'not accepted',
      '#241 #242 #243',
      'sizes 1000 and 5000 not measured (#244)',
      '1.362 to 2.003',
      '1.721 to 2.092',
      '1.447 to 1.525',
      '1.108 to 1.132',
      '1.109 to 1.111',
      '1.104',
    ];
    for (const id of ['benchmarks', 'topic-05', 'topic-14']) {
      const { note } = row(id);
      for (const phrase of wanted) expect(note, `${id} note holds "${phrase}"`).toContain(phrase);
    }
    expect(row('benchmarks').missing ?? '').not.toContain('params mismatch');
    const results = JSON.parse(readFileSync(path.join(root, FQ_DIR, 'results.json'), 'utf8')) as {
      id: string;
      exitCode: number;
    }[];
    const exits = new Map(results.map((result) => [result.id, result.exitCode]));
    expect(exits.get('bench-budget')).toBe(1);
    for (const entry of rows.filter((candidate) => candidate.status === 'passed')) {
      for (const command of entry.commands) expect(exits.get(command), `${entry.id}: ${command}`).toBe(0);
    }
  });

  it('FQ5 unit and e2e notes name the empty proof refused by the full profile and #244', () => {
    for (const id of ['unit', 'e2e']) {
      const { note } = row(id);
      expect(note, id).toContain('the command exited 0');
      expect(note, id).toContain('the full profile refuses the empty proof');
      expect(note, id).toContain('empty execution contract');
      expect(note, id).toContain('#244');
    }
  });

  it('FQ6 qualification.md and exact-archives.md state the full qualification decision', () => {
    const phrases = [
      FQ_RUN,
      '#241',
      '#242',
      '#243',
      '#244',
      'optional evidence',
      'not a release gate',
      'no performance, no endurance',
      'once per minor release',
      'not accepted',
      'bench-budget',
      'empty execution contract: unit',
    ];
    const qualification = section(dossier(), `Full qualification run ${FQ_RUN}`);
    const archives = readFileSync(path.join(root, 'contributing/release/exact-archives.md'), 'utf8');
    for (const phrase of phrases) {
      expect(qualification, `qualification.md: ${phrase}`).toContain(phrase);
      expect(archives, `exact-archives.md: ${phrase}`).toContain(phrase);
    }
    expect(archives).not.toContain('Before a major release, a substantial engine change');
  });

  it('FQ7 the three files of the run are kept byte for byte and cited', () => {
    const cited = dossier();
    const problems: string[] = [];
    for (const [file, expected] of Object.entries(FQ_FILES)) {
      const target = path.join(root, FQ_DIR, file);
      if (!existsSync(target)) {
        problems.push(`${file}: missing`);
        continue;
      }
      const bytes = readFileSync(target);
      if (bytes.length !== expected.bytes) problems.push(`${file}: ${bytes.length} bytes`);
      if (createHash('sha256').update(bytes).digest('hex') !== expected.sha256) problems.push(`${file}: sha256`);
      if (!cited.includes(`${FQ_DIR}/${file}`)) problems.push(`${file}: not cited in qualification.md`);
    }
    expect(problems).toEqual([]);
  });
});
