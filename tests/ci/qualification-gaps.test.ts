import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { artifactSetOf, QualificationRefused, readCandidate } from '../../scripts/ci/lib/candidate.mjs';
import type { CandidatePackage } from '../../scripts/ci/lib/candidate.mjs';
import { COMMANDS, executedLedger, REQUIRED_IDS, runCommands, WATCH_KINDS } from '../../scripts/ci/lib/qualification.mjs';
import type { CommandResult, Ledger, LedgerEntry, QualificationCommand } from '../../scripts/ci/lib/qualification.mjs';

// `qualify --run` names every gap of the run, one line each, and a row whose only command is its own id is its own proof
// (`unit` and `e2e` of the committed ledger). The real functions and the real qualify.mjs process run here: the commands
// of the process are those of COMMANDS, resolved against a committed fixture repository whose package.json scripts and
// stub scripts pass or fail at once.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const qualifyCli = path.join(root, 'scripts/ci/qualify.mjs');
const committedLedgerPath = path.join(root, 'contributing/release/qualification-ledger.json');
const SHA = 'c'.repeat(40);
const SET = `sha512-${'x'.repeat(8)}`;
const TITLE = 'evidence rejects a missing topic-23';
const CI_PROOF = `tests/ci/evidence.test.ts::${TITLE}`;
const E2E_PROOF = `tests/e2e/evidence.test.ts::${TITLE}`;
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** What the log of each command of COMMANDS must hold for LOG_RULES to accept it. */
function passingOutput(id: string): string {
  const soak = {
    kind: 'soak',
    edits: 1000,
    mismatches: 0,
    kinds: Object.fromEntries(WATCH_KINDS.map((kind) => [kind, { steps: 1 }])),
    heapMb: [1, 2],
    missingThenPresent: { missingBefore: true, presentSteps: 1, missingSteps: 1 },
  };
  const close = { kind: 'close', beforeClose: { program: true, session: true, sources: [true] }, afterClose: { program: false, session: false, sources: [false] } };
  switch (id) {
    case 'consumer-types': return 'candidate consumer types: source and exact archives passed';
    case 'bench-budget': return 'verdict pass';
    case 'dist-consumer': return 'import and require ok';
    case 'scopes-soak': return JSON.stringify({ kind: 'report', same: true, report: { cycles: 10_000 } });
    case 'watch-soak': return `${JSON.stringify(soak)}\n${JSON.stringify(close)}`;
    default: return `${id} ok`;
  }
}

/** Every command of COMMANDS, replaced by a node process that exits 0 with the log its rule asks for. */
function passingTable(): QualificationCommand[] {
  return COMMANDS.map((entry) => ({
    id: entry.id,
    group: entry.group,
    command: process.execPath,
    args: () => ['-e', `console.log(${JSON.stringify(passingOutput(entry.id))})`],
  }));
}

function passingResults(): { logsDir: string; results: CommandResult[] } {
  const logsDir = temp('neosyringe-gaps-logs-');
  const results = runCommands(passingTable(), { cwd: root, logsDir, context: { candidate: '', logsDir, sourceSha: SHA, artifactSet: SET } });
  return { logsDir, results };
}

function refusalOf(call: () => unknown): { code: string; message: string } | undefined {
  try {
    call();
  } catch (error) {
    if (error instanceof QualificationRefused) return { code: error.code, message: error.message };
    throw error;
  }
  return undefined;
}

function committedLedger(): Ledger {
  const parsed: { entries: LedgerEntry[] } = JSON.parse(readFileSync(committedLedgerPath, 'utf8'));
  return { entries: parsed.entries };
}

/** The ledger of both fixtures: each row run by `test-ci` with one real proof; `unit` and `e2e` are their own proof. */
function ledgerOf(change: (entry: LedgerEntry) => LedgerEntry = (entry) => entry): Ledger {
  return {
    entries: REQUIRED_IDS.map((id) => {
      const own = id === 'unit' || id === 'e2e';
      return change({ id, status: 'pending', proof: own ? [] : [CI_PROOF], commands: own ? [id] : ['test-ci'] });
    }),
  };
}

describe('executedLedger, the empty execution contract', () => {
  it('the real ledger goes through executedLedger with passing results and unit and e2e are passed', () => {
    const { logsDir, results } = passingResults();
    const ledger = committedLedger();
    let executed: Ledger | undefined;
    const refusal = refusalOf(() => {
      executed = executedLedger({ ledger, results, logsDir, root, sourceSha: SHA, artifactSet: SET });
    });
    expect(refusal).toBeUndefined();
    const status = (id: string) => executed?.entries.find((entry) => entry.id === id)?.status;
    expect(status('unit')).toBe('passed');
    expect(status('e2e')).toBe('passed');
  });

  it('an empty proof is accepted only for a row that names its own id as a command', () => {
    const { logsDir, results } = passingResults();
    const call = (change: (entry: LedgerEntry) => LedgerEntry) =>
      refusalOf(() => executedLedger({ ledger: ledgerOf(change), results, logsDir, root, sourceSha: SHA, artifactSet: SET }));
    // `unit` and `e2e` name themselves: accepted, as the ledger of the fixture holds them.
    expect(call((entry) => entry)).toBeUndefined();
    // a row that does not name its own id: refused, whatever it runs
    expect(call((entry) => (entry.id === 'topic-05' ? { ...entry, proof: [] } : entry))).toEqual({
      code: 'MISSING_EVIDENCE',
      message: 'empty execution contract: topic-05',
    });
    expect(call((entry) => (entry.id === 'unit' ? { ...entry, commands: ['test-ci'] } : entry))).toEqual({
      code: 'MISSING_EVIDENCE',
      message: 'empty execution contract: unit',
    });
    // a row with no command: refused even when its proof exists, and even for `e2e`
    expect(call((entry) => (entry.id === 'topic-05' ? { ...entry, commands: [] } : entry))).toEqual({
      code: 'MISSING_EVIDENCE',
      message: 'empty execution contract: topic-05',
    });
    expect(call((entry) => (entry.id === 'e2e' ? { ...entry, commands: [] } : entry))).toEqual({
      code: 'MISSING_EVIDENCE',
      message: 'empty execution contract: e2e',
    });
  });
});

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  expect(ran.status, `git ${args.join(' ')}\n${ran.stderr}`).toBe(0);
  return ran.stdout.trim();
}

function write(dir: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
}

const PASS = 'node -e ""';
const FAIL = 'node -e "process.exit(1)"';

/**
 * A committed repository for `--root`: the scripts of package.json and the stub scripts that COMMANDS reach, passing but for
 * the ids of `failing`, and the two proof files of the ledgers.
 */
function repoFixture(failing: readonly string[]): { dir: string; sha: string } {
  const dir = realpathSync(temp('neosyringe-gaps-repo-'));
  const script = (id: string) => (failing.includes(id) ? FAIL : PASS);
  write(dir, 'package.json', JSON.stringify({
    name: 'fixture',
    private: true,
    scripts: {
      lint: script('lint'),
      typecheck: script('typecheck'),
      build: script('build'),
      'test:coverage': script('unit'),
      'test:e2e': script('e2e'),
      'test:ci': script('test-ci'),
      'docs:examples': script('docs-examples'),
      'docs:build': script('docs-build'),
    },
  }));
  write(dir, '.gitignore', 'node_modules\n');
  const stub = (file: string, id: string) => write(dir, file, `console.log(${JSON.stringify(passingOutput(id))});\n`);
  stub('scripts/ci/consumer-dist.mjs', 'dist-consumer');
  stub('scripts/ci/no-unsafe-types.mjs', 'no-unsafe');
  stub('scripts/ci/candidate-types.mjs', 'consumer-types');
  stub('tests/bench/scopes-soak.mjs', 'scopes-soak');
  stub('tests/bench/g04-soak.mjs', 'watch-soak');
  write(dir, 'scripts/ci/qualify-performance.mjs', [
    "import { mkdirSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    "const out = process.argv[process.argv.indexOf('--out') + 1];",
    'mkdirSync(out, { recursive: true });',
    "writeFileSync(path.join(out, 'qualification.json'), JSON.stringify({ verdict: 'pass' }));",
    "console.log('verdict pass');",
    '',
  ].join('\n'));
  mkdirSync(path.join(dir, 'tests/ci'), { recursive: true });
  mkdirSync(path.join(dir, 'tests/e2e'), { recursive: true });
  copyFileSync(path.join(root, 'tests/ci/evidence.test.ts'), path.join(dir, 'tests/ci/evidence.test.ts'));
  copyFileSync(path.join(root, 'tests/ci/evidence.test.ts'), path.join(dir, 'tests/e2e/evidence.test.ts'));
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'fixture');
  return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
}

/** A candidate folder with one real archive. */
function candidateFolder(sourceSha: string): { manifest: string; artifactSet: string } {
  const dir = temp('neosyringe-gaps-candidate-');
  const folder = path.join(dir, 'build/package');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: '@acme/one', version: '1.0.0' }));
  mkdirSync(path.join(dir, 'archives'));
  const tar = spawnSync('tar', ['-czf', path.join(dir, 'archives/one.tgz'), '-C', path.dirname(folder), 'package'], { encoding: 'utf8' });
  expect(tar.status, tar.stderr).toBe(0);
  const integrity = `sha512-${createHash('sha512').update(readFileSync(path.join(dir, 'archives/one.tgz'))).digest('base64')}`;
  const pkg: CandidatePackage = { name: '@acme/one', version: '1.0.0', sourceSha, integrity, file: 'archives/one.tgz' };
  const manifest = path.join(dir, 'candidate.json');
  writeFileSync(manifest, JSON.stringify({ sourceSha, packages: [pkg] }));
  return { manifest, artifactSet: artifactSetOf(readCandidate(manifest)) };
}

/** `qualify --profile full --run` on a fixture: the process, its stdout and whether it wrote the receipt. */
function qualifyRun(ledger: Ledger, failing: readonly string[], extra: readonly string[]) {
  const repo = repoFixture(failing);
  const candidate = candidateFolder(repo.sha);
  const logsDir = path.join(temp('neosyringe-gaps-out-'), 'logs');
  const ledgerFile = path.join(temp('neosyringe-gaps-ledger-'), 'ledger.json');
  writeFileSync(ledgerFile, JSON.stringify(ledger));
  const ran = spawnSync(
    process.execPath,
    [qualifyCli, '--candidate', candidate.manifest, '--ledger', ledgerFile, '--logs', logsDir, '--root', repo.dir, '--profile', 'full', '--run', ...extra],
    { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  return {
    status: ran.status,
    stdout: ran.stdout,
    stderr: ran.stderr,
    sha: repo.sha,
    artifactSet: candidate.artifactSet,
    receipt: path.join(logsDir, 'qualification.json'),
    logsDir,
  };
}

describe('qualify.mjs --profile full --run', () => {
  it('qualify --run prints every gap in order, exits 1 and writes no receipt', () => {
    const ledger = ledgerOf((entry) => {
      switch (entry.id) {
        // an empty proof of a row that is not its own proof
        case 'topic-00': return { ...entry, proof: [] };
        // a lint that fails, named by one row
        case 'topic-01': return { ...entry, commands: ['test-ci', 'lint'] };
        // a proof that `test-ci` does not run
        case 'topic-02': return { ...entry, proof: [CI_PROOF, E2E_PROOF] };
        // a docs build that fails, named by one row
        case 'topic-03': return { ...entry, commands: ['test-ci', 'docs-build'] };
        // a proof that names no test: only the row gap says it
        case 'topic-04': return { ...entry, proof: ['tests/ci/evidence.test.ts::a title nobody wrote'] };
        default: return entry;
      }
    });
    const ran = qualifyRun(ledger, ['lint', 'docs-build'], []);
    expect(ran.stdout.trimEnd().split('\n')).toEqual([
      // empty contracts, in the order of the ledger
      'REFUSED: topic-00: MISSING_EVIDENCE: empty execution contract: topic-00',
      // unexecuted proofs, one per ref
      `REFUSED: topic-02: MISSING_EVIDENCE: unexecuted proof: ${E2E_PROOF}`,
      // commands of COMMANDS that fail or have no log, in the order of COMMANDS
      'REFUSED: lint: COMMAND_FAILED: command failed: lint (exit 1)',
      'REFUSED: docs-build: COMMAND_FAILED: command failed: docs-build (exit 1)',
      'REFUSED: bench-budget: MISSING_LOG: missing log: bench-budget',
      'REFUSED: scopes-soak: MISSING_LOG: missing log: scopes-soak',
      'REFUSED: watch-soak: MISSING_LOG: missing log: watch-soak',
      // the gaps of the rows, in the order of REQUIRED_IDS: a failing command shows again for the row that names it
      'REFUSED: topic-01: COMMAND_FAILED: command failed: lint (exit 1)',
      'REFUSED: topic-03: COMMAND_FAILED: command failed: docs-build (exit 1)',
      'REFUSED: topic-04: MISSING_EVIDENCE: topic-04: tests/ci/evidence.test.ts: no test is titled "a title nobody wrote"',
    ]);
    expect(ran.status).toBe(1);
    expect(ran.stderr).toBe('');
    expect(existsSync(ran.receipt)).toBe(false);
  }, 120_000);

  it('qualify --run --measure on a fixture with no gap prints QUALIFIED and writes the receipt', () => {
    const ran = qualifyRun(ledgerOf(), [], ['--measure']);
    expect(ran.stdout).toBe(`QUALIFIED ${ran.sha} ${ran.artifactSet}\nPROFILE full\n`);
    expect(ran.status).toBe(0);
    const receipt: { profile?: string; mode?: string; sourceSha?: string; artifactSet?: string } = JSON.parse(readFileSync(ran.receipt, 'utf8'));
    expect(receipt).toMatchObject({ profile: 'full', mode: 'executed', sourceSha: ran.sha, artifactSet: ran.artifactSet });
  }, 120_000);

  // The weekly campaign: the full profile without `bench-budget`, which its own slices measure. The process runs for real.
  describe('--skip bench-budget', () => {
    /** `topic-05` cites `bench-budget`, as the committed ledger's `benchmarks` row does: a skipped command must not fail the row. */
    const citing = () => ledgerOf((entry) => (entry.id === 'topic-05' ? { ...entry, commands: ['test-ci', 'bench-budget'] } : entry));
    const skipped = ['--measure', '--skip', 'bench-budget'];

    it('qualify --run --measure --skip bench-budget prints PARTIAL, exits 0, runs no bench and writes no receipt', () => {
      const ran = qualifyRun(citing(), [], skipped);
      expect(ran.stdout).toBe(`PARTIAL ${ran.sha}: skipped bench-budget\n`);
      expect(ran.stderr).toBe('');
      expect(ran.status).toBe(0);
      expect(ran.stdout).not.toContain('QUALIFIED');
      // No receipt and no executed ledger: a partial run certifies nothing.
      expect(existsSync(ran.receipt)).toBe(false);
      expect(existsSync(path.join(ran.logsDir, 'ledger.json'))).toBe(false);
      // The other long measures ran; bench-budget did not.
      expect(existsSync(path.join(ran.logsDir, 'scopes-soak.log'))).toBe(true);
      expect(existsSync(path.join(ran.logsDir, 'watch-soak.log'))).toBe(true);
      expect(existsSync(path.join(ran.logsDir, 'bench-budget.log'))).toBe(false);
      expect(existsSync(path.join(ran.logsDir, 'performance'))).toBe(false);
      const results: { id: string }[] = JSON.parse(readFileSync(path.join(ran.logsDir, 'results.json'), 'utf8'));
      expect(results.map((result) => result.id)).not.toContain('bench-budget');
    }, 120_000);

    it('qualify --run --measure --skip bench-budget exits 1 when another command failed, and prints no PARTIAL', () => {
      const ran = qualifyRun(ledgerOf(), ['lint'], skipped);
      expect(ran.stdout).toBe('REFUSED: lint: COMMAND_FAILED: command failed: lint (exit 1)\n');
      expect(ran.status).toBe(1);
      expect(existsSync(ran.receipt)).toBe(false);
      expect(existsSync(path.join(ran.logsDir, 'ledger.json'))).toBe(false);
      expect(existsSync(path.join(ran.logsDir, 'bench-budget.log'))).toBe(false);
    }, 120_000);

    it('qualify --run --measure without --skip still runs bench-budget and qualifies', () => {
      const ran = qualifyRun(citing(), [], ['--measure']);
      expect(ran.stdout).toBe(`QUALIFIED ${ran.sha} ${ran.artifactSet}\nPROFILE full\n`);
      expect(ran.status).toBe(0);
      expect(existsSync(path.join(ran.logsDir, 'bench-budget.log'))).toBe(true);
    }, 120_000);
  });
});
