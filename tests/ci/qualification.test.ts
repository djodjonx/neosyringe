import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { artifactSetOf, QualificationRefused, readCandidate } from '../../scripts/ci/lib/candidate.mjs';
import type { CandidatePackage } from '../../scripts/ci/lib/candidate.mjs';
import { assertCandidateReady } from '../../scripts/ci/lib/evidence.mjs';
import {
  assertQualified,
  COMMANDS,
  commandsRunning,
  dossierOnlyProofs,
  EXTRA_PROOFS,
  evidenceFrom,
  gapsOf,
  proofProblem,
  proofsNobodyRuns,
  REQUIRED_IDS,
  runCommands,
  WATCH_KINDS,
} from '../../scripts/ci/lib/qualification.mjs';
import type { CommandResult, Ledger, LedgerEntry, QualificationCommand } from '../../scripts/ci/lib/qualification.mjs';
import { isRecord, listField, parseJson, recordOf, stringField, stringsOf } from './helpers/json';

// B1, B3, B4 (topic 08): the qualification refuses a candidate that is missing a topic, a command without a real log, an
// edited log, a non-zero exit, a pending proof, a dirty tree, a HEAD that is not the candidate's commit, and results that
// this invocation did not produce. The runner is exercised with an injected command table and fixture ledgers:
// `qualify --run` itself (pnpm lint, pnpm build, the soaks) is never started from a test (the one `--run` below is refused
// before it runs anything), and no test pins the outcome of the committed ledger, which the orchestrator flips after the
// final measurements.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const qualifyCli = path.join(root, 'scripts/ci/qualify.mjs');
const ledgerPath = path.join(root, 'contributing/release/qualification-ledger.json');
const SHA = 'c'.repeat(40);
const SET = `sha512-${'x'.repeat(8)}`;
const EXISTING_PROOF = 'tests/ci/evidence.test.ts::evidence rejects a missing topic-23';
const scratch: string[] = [];
/** The ids of evidence that assertCandidateReady requires (scripts/ci/lib/evidence.mjs), written out. */
const REQUIRED = [
  ...Array.from({ length: 24 }, (_, id) => `topic-${String(id).padStart(2, '0')}`),
  'types', 'no-unsafe-types', 'unit', 'e2e', 'dist-esm', 'dist-cjs', 'benchmarks',
  'integration-composition', 'scopes-soak', 'watch-soak', 'workspace-consumer',
];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function node(id: string, script: string): QualificationCommand {
  return { id, group: 'default', command: process.execPath, args: () => ['-e', script] };
}

/** One passing command, `unit`, whose log is real. */
const PASSING: QualificationCommand[] = [node('unit', 'console.log("unit ok")')];

/** Every row passed with a real proof; only `topic-05` names `commands`, so a gap of a command shows once. */
function ledgerOf(commands: string[] = [], change: (entry: LedgerEntry) => LedgerEntry = (entry) => entry): Ledger {
  return {
    entries: REQUIRED_IDS.map((id) =>
      change({ id, status: 'passed', proof: [EXISTING_PROOF], commands: id === 'topic-05' ? commands : [], note: '' })),
  };
}

interface Run {
  logsDir: string;
  results: CommandResult[];
}

function run(table: QualificationCommand[] = PASSING): Run {
  const logsDir = temp('neosyringe-qualification-logs-');
  const results = runCommands(table, { cwd: root, logsDir, context: { candidate: '', logsDir, sourceSha: SHA, artifactSet: SET } });
  return { logsDir, results };
}

function input(ledger: Ledger, ran: Run) {
  return { ledger, results: ran.results, logsDir: ran.logsDir, root, sourceSha: SHA, artifactSet: SET };
}

function refusalOf(call: () => unknown): { code: string; message: string } {
  try {
    call();
  } catch (error) {
    if (error instanceof QualificationRefused) return { code: error.code, message: error.message };
    throw error;
  }
  return expect.unreachable('the call did not throw');
}

describe('B1 required evidence', () => {
  it('B1 the required ids are exactly the ones assertCandidateReady reads, topic-00 to topic-23 and the 11 others', () => {
    expect([...REQUIRED_IDS]).toEqual(REQUIRED);
    const passing = REQUIRED_IDS.map((id) => ({ id, status: 'passed' as const, sourceSha: SHA, artifactSet: SET }));
    expect(() => assertCandidateReady(SHA, SET, passing)).not.toThrow();
    for (const id of REQUIRED_IDS) {
      const without = passing.filter((check) => check.id !== id);
      expect(() => assertCandidateReady(SHA, SET, without), id).toThrow(`missing, stale or failing evidence: ${id}`);
    }
  });

  it('B1 a candidate without topic-17 is refused', () => {
    const ran = run();
    const ledger = ledgerOf(['unit']);
    expect(() => assertQualified(input(ledger, ran))).not.toThrow();
    const without = { entries: ledger.entries.filter((entry) => entry.id !== 'topic-17') };
    expect(refusalOf(() => assertQualified(input(without, ran)))).toEqual({
      code: 'MISSING_EVIDENCE',
      message: 'missing, stale or failing evidence: topic-17',
    });
  });

  it('B1 the evidence is stamped with this run, whatever the ledger says', () => {
    const ran = run();
    const stale = ledgerOf(['unit'], (entry) => ({ ...entry, sourceSha: 'd'.repeat(40), artifactSet: 'sha512-old' }) as LedgerEntry);
    const checks = evidenceFrom(input(stale, ran));
    expect(checks.map((check) => check.id)).toEqual(REQUIRED);
    expect(checks.every((check) => check.status === 'passed' && check.sourceSha === SHA && check.artifactSet === SET)).toBe(true);
  });

  it('B1 a qualification of a malformed source SHA is refused', () => {
    const ran = run();
    expect(() => assertQualified({ ...input(ledgerOf(), ran), sourceSha: 'not-a-sha' })).toThrow('invalid candidate identity');
  });

  it('B1 the commands cover every command id the ledger rows name and the three measures stay out of the default group', () => {
    const ids = COMMANDS.map((command) => command.id);
    expect(ids).toEqual([
      'lint', 'typecheck', 'build', 'unit', 'e2e', 'test-ci', 'docs-examples', 'dist-consumer', 'docs-build', 'no-unsafe',
      'consumer-types', 'bench-budget', 'scopes-soak', 'watch-soak',
    ]);
    expect(COMMANDS.filter((command) => command.group === 'measure').map((command) => command.id)).toEqual([
      'bench-budget', 'scopes-soak', 'watch-soak',
    ]);
    // G9: the watch-soak command also runs the `close` mode of the script, which gives the freed-snapshots row its rule reads.
    const watch = COMMANDS.find((command) => command.id === 'watch-soak');
    expect(watch?.args({ candidate: '/c/candidate.json', logsDir: '/l' }).join(' ')).toContain('NEOSYRINGE_G04_MODE=close node --expose-gc tests/bench/g04-soak.mjs');
    const unsafe = COMMANDS.find((command) => command.id === 'no-unsafe');
    expect(unsafe?.args({ candidate: '/c/candidate.json', logsDir: '/l' })).toContain('--candidate-sources');
    const consumer = COMMANDS.find((command) => command.id === 'dist-consumer');
    expect(consumer?.args({ candidate: '/c/candidate.json', logsDir: '/l' })).toEqual(['scripts/ci/consumer-dist.mjs', '--candidate', '/c/candidate.json']);
  });
});

describe('B3 logs and exit codes', () => {
  it('B3 runCommands records the real exit code and a log file', () => {
    const table = [node('unit', 'console.log("hello from unit")'), node('e2e', 'console.error("boom"); process.exit(3)')];
    const { logsDir, results } = run(table);
    expect(results.map((row) => [row.id, row.exitCode])).toEqual([['unit', 0], ['e2e', 3]]);
    const unitLog = readFileSync(path.join(logsDir, 'unit.log'), 'utf8');
    expect(unitLog).toContain('hello from unit');
    expect(unitLog).toContain('exit 0');
    const e2eLog = readFileSync(path.join(logsDir, 'e2e.log'), 'utf8');
    expect(e2eLog).toContain('boom');
    expect(e2eLog).toContain('exit 3');
    expect(results.map((row) => row.logSha256)).toEqual([
      sha256(readFileSync(path.join(logsDir, 'unit.log'))),
      sha256(readFileSync(path.join(logsDir, 'e2e.log'))),
    ]);
    expect(parseJson(readFileSync(path.join(logsDir, 'results.json'), 'utf8'))).toEqual(results);
    expect(results.every((row) => row.sourceSha === SHA && row.artifactSet === SET)).toBe(true);
  });

  it('G12 the test-ci command hands the candidate manifest to the tests as NEOSYRINGE_CANDIDATE, and only when there is one', () => {
    const testCi = COMMANDS.find((command) => command.id === 'test-ci');
    const context = { candidate: '/c/candidate.json', logsDir: '/l' };
    const env = typeof testCi?.env === 'function' ? testCi.env : () => ({});
    expect(env(context)).toEqual({ NEOSYRINGE_CANDIDATE: '/c/candidate.json' });
    expect(env({ candidate: '', logsDir: '/l' })).toEqual({});
    const echo = { ...node('unit', 'console.log("candidate=" + process.env.NEOSYRINGE_CANDIDATE)'), env: env };
    const { logsDir } = run([echo]);
    expect(readFileSync(path.join(logsDir, 'unit.log'), 'utf8')).toContain('candidate=undefined\n');
    const logs = temp('neosyringe-qualification-env-');
    runCommands([echo], { cwd: root, logsDir: logs, context });
    expect(readFileSync(path.join(logs, 'unit.log'), 'utf8')).toContain('candidate=/c/candidate.json\n');
  });

  it('B3 an inherited NEOSYRINGE_CANDIDATE never reaches a command: only the env of the command itself can set it', () => {
    // Inside `qualify --run`, the test-ci process has NEOSYRINGE_CANDIDATE set (scripts/ci/lib/qualification.mjs, COMMANDS test-ci),
    // and the tests it runs call runCommands with a candidate-less context: the stale value must not leak into the commands.
    const testCi = COMMANDS.find((command) => command.id === 'test-ci');
    const env = typeof testCi?.env === 'function' ? testCi.env : () => ({});
    const echo = (id: string): QualificationCommand => ({ ...node(id, 'console.log("candidate=" + process.env.NEOSYRINGE_CANDIDATE)'), env });
    const plain = node('plain', 'console.log("candidate=" + process.env.NEOSYRINGE_CANDIDATE)');
    const inherited = process.env.NEOSYRINGE_CANDIDATE;
    process.env.NEOSYRINGE_CANDIDATE = '/stale/candidate.json';
    try {
      const { logsDir } = run([echo('unit'), plain]);
      expect(readFileSync(path.join(logsDir, 'unit.log'), 'utf8')).toContain('candidate=undefined\n');
      expect(readFileSync(path.join(logsDir, 'plain.log'), 'utf8')).toContain('candidate=undefined\n');
      const logs = temp('neosyringe-qualification-stale-');
      runCommands([echo('unit'), plain], { cwd: root, logsDir: logs, context: { candidate: '/c/candidate.json', logsDir: logs } });
      expect(readFileSync(path.join(logs, 'unit.log'), 'utf8')).toContain('candidate=/c/candidate.json\n');
      expect(readFileSync(path.join(logs, 'plain.log'), 'utf8')).toContain('candidate=undefined\n');
    } finally {
      if (inherited === undefined) delete process.env.NEOSYRINGE_CANDIDATE;
      else process.env.NEOSYRINGE_CANDIDATE = inherited;
    }
  });

  it('B3 a pass without log is refused (missing log)', () => {
    const ran = run();
    const ledger = ledgerOf(['unit']);
    expect(existsSync(path.join(ran.logsDir, 'unit.log'))).toBe(true);
    unlinkSync(path.join(ran.logsDir, 'unit.log'));
    expect(gapsOf(input(ledger, ran))).toEqual([{ id: 'topic-05', code: 'MISSING_LOG', message: 'missing log: unit' }]);
    expect(refusalOf(() => assertQualified(input(ledger, ran)))).toEqual({ code: 'MISSING_LOG', message: 'missing log: unit' });
    expect(gapsOf(input(ledger, { ...ran, results: [] }))).toEqual([{ id: 'topic-05', code: 'MISSING_LOG', message: 'missing log: unit' }]);
  });

  it('B3 an edited log is refused (sha256)', () => {
    const ran = run();
    appendFileSync(path.join(ran.logsDir, 'unit.log'), 'everything passed\n');
    expect(gapsOf(input(ledgerOf(['unit']), ran))).toEqual([{ id: 'topic-05', code: 'LOG_MISMATCH', message: 'log changed: unit' }]);
  });

  it('B3 an exit code other than 0 is refused', () => {
    const ran = run([node('unit', 'console.log("unit ran"); process.exit(3)')]);
    expect(gapsOf(input(ledgerOf(['unit']), ran))).toEqual([{ id: 'topic-05', code: 'COMMAND_FAILED', message: 'command failed: unit (exit 3)' }]);
    expect(refusalOf(() => assertQualified(input(ledgerOf(['unit']), ran))).code).toBe('COMMAND_FAILED');
  });

  it('B3 a result of another revision or another archive set is refused as stale', () => {
    const ran = run();
    const other = { ...input(ledgerOf(['unit']), ran), sourceSha: 'e'.repeat(40) };
    expect(gapsOf(other)).toEqual([{ id: 'topic-05', code: 'LOG_MISMATCH', message: 'stale log: unit' }]);
    const otherSet = { ...input(ledgerOf(['unit']), ran), artifactSet: 'sha512-other' };
    expect(gapsOf(otherSet)).toEqual([{ id: 'topic-05', code: 'LOG_MISMATCH', message: 'stale log: unit' }]);
  });

  it('B3 the dist-consumer log must hold the import and require line, the soak logs their verdict rows', () => {
    const ledger = ledgerOf(['dist-consumer']);
    const silent = run([node('dist-consumer', 'console.log("installed")')]);
    expect(gapsOf(input(ledger, silent)).map((gap) => gap.message)).toEqual(['command failed: dist-consumer (the log has no "import and require ok" line)']);
    const ok = run([node('dist-consumer', 'console.log("consumer-dist: import and require ok")')]);
    expect(gapsOf(input(ledger, ok))).toEqual([]);

    const kinds = Object.fromEntries(WATCH_KINDS.map((kind) => [kind, { steps: 3, mismatches: 0 }]));
    const good = { kind: 'soak', edits: 1000, mismatches: 0, kinds, heapMb: [1, 2], missingThenPresent: { missingBefore: true, presentSteps: 3, missingSteps: 3 } };
    const closed = { kind: 'close', beforeClose: { program: true, sources: [true, true, true], session: true }, afterClose: { program: false, sources: [false, false, false], session: false } };
    const print = (row: object) => `console.log(${JSON.stringify(JSON.stringify(row))})`;
    const verdict = (row: object, close: object | null = closed) =>
      gapsOf(input(ledgerOf(['watch-soak']), run([node('watch-soak', [print(row), ...(close === null ? [] : [print(close)])].join(';'))]))).map((gap) => gap.message)[0];
    expect(verdict(good)).toBeUndefined();
    expect(verdict({ ...good, edits: 999 })).toBe('command failed: watch-soak (fewer than 1000 edits)');
    expect(verdict({ ...good, mismatches: 2 })).toBe('command failed: watch-soak (2 outputs differ from a clean build)');
    expect(verdict({ ...good, kinds: { ...kinds, rename: { steps: 0, mismatches: 0 } } })).toBe('command failed: watch-soak (no step of kind rename)');
    expect(verdict({ ...good, heapMb: undefined })).toBe('command failed: watch-soak (no memory curve (heapMb))');
    expect(verdict({ ...good, heapMb: [1] })).toBe('command failed: watch-soak (no memory curve (heapMb))');
    // G3: the importer must have been seen with its file missing before the first present state, and go both ways.
    const unseen = 'command failed: watch-soak (the importer was not seen with its file missing before the first present state)';
    expect(verdict({ ...good, missingThenPresent: { missingBefore: false, presentSteps: 3, missingSteps: 3 } })).toBe(unseen);
    expect(verdict({ ...good, missingThenPresent: undefined })).toBe(unseen);
    const oneWay = 'command failed: watch-soak (the missing-then-present steps never went both ways)';
    expect(verdict({ ...good, missingThenPresent: { missingBefore: true, presentSteps: 0, missingSteps: 3 } })).toBe(oneWay);
    expect(verdict({ ...good, missingThenPresent: { missingBefore: true, presentSteps: 3, missingSteps: 0 } })).toBe(oneWay);
    // G9: freed snapshots, from the `close` mode of the same script.
    expect(verdict(good, null)).toBe('command failed: watch-soak (the log has no close row (freed snapshots))');
    const nothingHeld = 'command failed: watch-soak (the close probe saw nothing held before the close)';
    expect(verdict(good, { ...closed, beforeClose: { ...closed.beforeClose, program: false } })).toBe(nothingHeld);
    expect(verdict(good, { ...closed, beforeClose: { ...closed.beforeClose, sources: [true, false, true] } })).toBe(nothingHeld);
    expect(verdict(good, { ...closed, beforeClose: undefined })).toBe(nothingHeld);
    const retained = 'command failed: watch-soak (a Program, a SourceFile or the session is still reachable after the close)';
    expect(verdict(good, { ...closed, afterClose: { ...closed.afterClose, program: true } })).toBe(retained);
    expect(verdict(good, { ...closed, afterClose: { ...closed.afterClose, sources: [false, true, false] } })).toBe(retained);
    expect(verdict(good, { ...closed, afterClose: { ...closed.afterClose, session: true } })).toBe(retained);
    expect(verdict(good, { ...closed, afterClose: undefined })).toBe(retained);
    const soak = (row: object) => gapsOf(input(ledgerOf(['scopes-soak']), run([node('scopes-soak', `console.log(${JSON.stringify(JSON.stringify(row))})`)]))).map((gap) => gap.message)[0];
    expect(soak({ kind: 'report', same: true, report: { cycles: 10000 } })).toBeUndefined();
    expect(soak({ kind: 'report', same: false, report: { cycles: 10000 } })).toBe('command failed: scopes-soak (the counts differ from the expected ones)');
    expect(soak({ kind: 'report', same: true, report: { cycles: 9999 } })).toBe('command failed: scopes-soak (fewer than 10000 cycles)');
  });
});

describe('B4 the four extra proofs', () => {
  function pendingRefuses(id: string): void {
    const ran = run();
    const ledger = ledgerOf([], (entry) => (entry.id === id ? { ...entry, status: 'pending' } : entry));
    expect(gapsOf(input(ledger, ran))).toEqual([{ id, code: 'PENDING_EVIDENCE', message: `pending evidence: ${id}` }]);
    expect(refusalOf(() => assertQualified(input(ledger, ran)))).toEqual({ code: 'PENDING_EVIDENCE', message: `pending evidence: ${id}` });
  }

  function withoutRunRefuses(id: string): void {
    const ran = run();
    const ledger = ledgerOf([], (entry) => (entry.id === id ? { ...entry, commands: ['soak-that-never-ran'] } : entry));
    expect(gapsOf(input(ledger, ran))).toEqual([{ id, code: 'MISSING_LOG', message: 'missing log: soak-that-never-ran' }]);
  }

  function missingRowRefuses(id: string): void {
    const ran = run();
    const ledger = { entries: ledgerOf().entries.filter((entry) => entry.id !== id) };
    expect(gapsOf(input(ledger, ran))).toEqual([{ id, code: 'MISSING_EVIDENCE', message: `missing, stale or failing evidence: ${id}` }]);
  }

  // One named test per extra proof: each one alone, with the three others passed, refuses the final qualification.
  it('B4 integration-composition pending in the ledger refuses the final qualification', () => pendingRefuses('integration-composition'));
  it('B4 scopes-soak pending in the ledger refuses the final qualification', () => pendingRefuses('scopes-soak'));
  it('B4 watch-soak pending in the ledger refuses the final qualification', () => pendingRefuses('watch-soak'));
  it('B4 workspace-consumer pending in the ledger refuses the final qualification', () => pendingRefuses('workspace-consumer'));

  it('B4 integration-composition without a passing command run is refused', () => withoutRunRefuses('integration-composition'));
  it('B4 scopes-soak without a passing command run is refused', () => withoutRunRefuses('scopes-soak'));
  it('B4 watch-soak without a passing command run is refused', () => withoutRunRefuses('watch-soak'));
  it('B4 workspace-consumer without a passing command run is refused', () => withoutRunRefuses('workspace-consumer'));

  it('B4 integration-composition missing from the ledger is refused', () => missingRowRefuses('integration-composition'));
  it('B4 scopes-soak missing from the ledger is refused', () => missingRowRefuses('scopes-soak'));
  it('B4 watch-soak missing from the ledger is refused', () => missingRowRefuses('watch-soak'));
  it('B4 workspace-consumer missing from the ledger is refused', () => missingRowRefuses('workspace-consumer'));

  it('B4 a proof that names a missing file or test is refused, one that names a real test is not', () => {
    expect(proofProblem(root, EXISTING_PROOF)).toBeUndefined();
    expect(proofProblem(root, 'tests/ci/evidence.test.ts::a title nobody wrote')).toBe('tests/ci/evidence.test.ts: no test is titled "a title nobody wrote"');
    expect(proofProblem(root, 'tests/ci/no-such-file.test.ts::x')).toBe('tests/ci/no-such-file.test.ts: file does not exist');
    expect(proofProblem(root, '../outside.test.ts::x')).toBe('../outside.test.ts: path leaves the repository');
    const ran = run();
    const ledger = ledgerOf([], (entry) => (entry.id === 'topic-02' ? { ...entry, proof: ['tests/ci/no-such-file.test.ts::x'] } : entry));
    expect(gapsOf(input(ledger, ran))).toEqual([
      { id: 'topic-02', code: 'MISSING_EVIDENCE', message: 'topic-02: tests/ci/no-such-file.test.ts: file does not exist' },
    ]);
  });

  it('B4 the committed ledger lists exactly the required ids', () => {
    expect(committedLedger().entries.map((entry) => entry.id)).toEqual(REQUIRED);
  });

  it('B4 every proof of the committed ledger names an existing test and every command a known id', () => {
    const ledger = committedLedger();
    expect(ledger.entries.length).toBeGreaterThan(0);
    const commandIds = new Set(COMMANDS.map((command) => command.id));
    const problems: string[] = [];
    expect(ledger.entries.flatMap((entry) => entry.proof).length).toBeGreaterThan(0);
    for (const entry of ledger.entries) {
      for (const ref of entry.proof) {
        // A reference without `::` or with an empty title names no test.
        if (!ref.includes('::') || ref.endsWith('::')) problems.push(`${entry.id}: ${ref} is not file::title`);
        const problem = proofProblem(root, ref);
        if (problem !== undefined) problems.push(`${entry.id}: ${problem}`);
      }
      for (const command of entry.commands) {
        if (!commandIds.has(command)) problems.push(`${entry.id}: unknown command ${command}`);
      }
    }
    expect(problems).toEqual([]);
    for (const id of EXTRA_PROOFS) {
      const entry = ledger.entries.find((row) => row.id === id);
      expect(entry?.proof.length, id).toBeGreaterThan(0);
    }
  });

  it('G2 the folder of a proof file says which command runs it, and a row whose commands run none of its proofs is named', () => {
    expect(commandsRunning('tests/ci/x.test.ts')).toEqual(['test-ci']);
    expect(commandsRunning('tests/e2e/x.test.ts')).toEqual(['e2e']);
    expect(commandsRunning('packages/core/tests/x.test.ts')).toEqual(['unit']);
    expect(commandsRunning('scripts/ci/x.test.ts')).toEqual([]);
    const row = (commands: string[]): Ledger => ({
      entries: [{ id: 'topic-05', status: 'passed', proof: ['tests/ci/x.test.ts::a title', 'tests/e2e/y.test.ts::b title'], commands }],
    });
    expect(proofsNobodyRuns(row(['test-ci', 'e2e']))).toEqual([]);
    expect(proofsNobodyRuns(row(['test-ci']))).toEqual([{ id: 'topic-05', ref: 'tests/e2e/y.test.ts::b title' }]);
    expect(proofsNobodyRuns(row(['bench-budget']))).toEqual([
      { id: 'topic-05', ref: 'tests/ci/x.test.ts::a title' },
      { id: 'topic-05', ref: 'tests/e2e/y.test.ts::b title' },
    ]);
  });

  it('G2 every proof file of the committed ledger is run by one of the commands of its row', () => {
    expect(proofsNobodyRuns(committedLedger())).toEqual([]);
  });
});

describe('T00 dossier tests are not product proof', () => {
  it('T00-3 a passed row whose proofs are all dossier tests is refused', () => {
    // t21-dossier.test.ts reads contributing/release/qualification.md: it proves the document, not the product.
    const dossierProof = 'tests/ci/t21-dossier.test.ts::T21-A05 every NS row names an existing file::test name';
    const ran = run();
    const only = ledgerOf([], (entry) => (entry.id === 'topic-21' ? { ...entry, proof: [dossierProof] } : entry));
    expect(gapsOf(input(only, ran))).toEqual([
      { id: 'topic-21', code: 'DOSSIER_ONLY_PROOF', message: 'topic-21: every proof is a dossier test, which proves the document and not the product' },
    ]);
    // one product proof beside the dossier test is enough
    const mixed = ledgerOf([], (entry) => (entry.id === 'topic-21' ? { ...entry, proof: [dossierProof, EXISTING_PROOF] } : entry));
    expect(gapsOf(input(mixed, ran))).toEqual([]);
  });

  it('T00-3 no committed row rests on dossier tests alone', () => {
    expect(dossierOnlyProofs(committedLedger(), root)).toEqual([]);
  });

  it('T00-4 a row whose proofs are only files marked as dossier tests is refused, a row with an unmarked product test is not', () => {
    const fixture = temp('neosyringe-dossier-marker-');
    mkdirSync(path.join(fixture, 'tests'));
    const body = "import { it } from 'vitest';\nit('reads a page', () => {});\n";
    writeFileSync(path.join(fixture, 'tests/doc.test.ts'), `// neosyringe: dossier-test\n${body}`);
    writeFileSync(path.join(fixture, 'tests/other-doc.test.ts'), `// B10: reads the docs.\n// neosyringe: dossier-test\n${body}`);
    writeFileSync(path.join(fixture, 'tests/product.test.ts'), body);
    // a marker far below the header is text in the body, not a mark of the file
    writeFileSync(path.join(fixture, 'tests/late.test.ts'), `${'// header\n'.repeat(40)}// neosyringe: dossier-test\n${body}`);
    const row = (id: string, proof: string[]): LedgerEntry => ({ id, status: 'passed', proof, commands: [], note: '' });
    const ledger: Ledger = {
      entries: [
        row('marked-only', ['tests/doc.test.ts::reads a page', 'tests/other-doc.test.ts::reads a page']),
        row('marked-and-product', ['tests/doc.test.ts::reads a page', 'tests/product.test.ts::reads a page']),
        row('product-only', ['tests/product.test.ts::reads a page']),
        row('late-marker', ['tests/late.test.ts::reads a page']),
        row('no-proof', []),
      ],
    };
    expect(dossierOnlyProofs(ledger, fixture)).toEqual([{ id: 'marked-only', ref: 'tests/doc.test.ts::reads a page' }]);
  });

  it('T00-4 the dossier tests of the repository carry the marker', () => {
    const marked = ['tests/ci/t21-dossier.test.ts', 'tests/ci/docs-version-markers.test.ts', 'tests/ci/changelog-migration.test.ts'];
    const ledger: Ledger = { entries: marked.map((file, index) => ({ id: `row-${index}`, status: 'passed', proof: [`${file}::x`], commands: [], note: '' })) };
    expect(dossierOnlyProofs(ledger, root).map((found) => found.id)).toEqual(['row-0', 'row-1', 'row-2']);
  });
});

function committedLedger(): Ledger {
  if (!existsSync(ledgerPath)) return { entries: [] };
  const parsed = recordOf(readFileSync(ledgerPath, 'utf8'), 'the committed ledger');
  const entries = listField(parsed, 'entries', (entry): LedgerEntry | undefined => {
    if (!isRecord(entry)) return undefined;
    const status = entry.status;
    if (status !== 'passed' && status !== 'pending') return undefined;
    return { id: stringField(entry, 'id'), status, proof: stringsOf(entry.proof), commands: stringsOf(entry.commands) };
  });
  return { entries };
}

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  expect(ran.status, `git ${args.join(' ')}\n${ran.stderr}`).toBe(0);
  return ran.stdout.trim();
}

/** A committed git repository that holds the one proof file of the fixture ledger: the `--root` of the CLI. */
function repoFixture(): { dir: string; sha: string } {
  const dir = realpathSync(temp('neosyringe-qualify-repo-'));
  mkdirSync(path.join(dir, 'tests/ci'), { recursive: true });
  copyFileSync(path.join(root, 'tests/ci/evidence.test.ts'), path.join(dir, 'tests/ci/evidence.test.ts'));
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'fixture');
  return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
}

/** A candidate folder with one real archive, for the CLI. */
function candidateFolder(sourceSha: string): { manifest: string; sourceSha: string; artifactSet: string } {
  const dir = temp('neosyringe-qualify-candidate-');
  const folder = path.join(dir, 'build/package');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: '@acme/one', version: '1.0.0' }));
  mkdirSync(path.join(dir, 'archives'));
  const tar = spawnSync('tar', ['-czf', path.join(dir, 'archives/one.tgz'), '-C', path.dirname(folder), 'package'], { encoding: 'utf8' });
  expect(tar.status, tar.stderr).toBe(0);
  const integrity = `sha512-${createHash('sha512').update(readFileSync(path.join(dir, 'archives/one.tgz'))).digest('base64')}`;
  const pkg: CandidatePackage = { name: '@acme/one', version: '1.0.0', sourceSha, integrity, file: 'archives/one.tgz' };
  writeFileSync(path.join(dir, 'candidate.json'), JSON.stringify({ sourceSha, packages: [pkg] }));
  const manifest = path.join(dir, 'candidate.json');
  return { manifest, sourceSha, artifactSet: artifactSetOf(readCandidate(manifest)) };
}

function qualify(args: readonly string[]) {
  const ran = spawnSync(process.execPath, [qualifyCli, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr, output: `${ran.stdout}\n${ran.stderr}` };
}

/**
 * A clean repository (`--root`), a candidate of its HEAD (or of `sourceSha`), the logs of a real passing `unit` run stamped
 * with that candidate, and a ledger file made by `change`. Never `--run`; `args` holds `--accept-recorded`.
 */
function qualifyFixture(change: (entry: LedgerEntry) => LedgerEntry, commands: string[], sourceSha?: string) {
  const repo = repoFixture();
  const candidate = candidateFolder(sourceSha ?? repo.sha);
  const logsDir = temp('neosyringe-qualify-logs-');
  runCommands(PASSING, {
    cwd: root,
    logsDir,
    context: { candidate: candidate.manifest, logsDir, sourceSha: candidate.sourceSha, artifactSet: candidate.artifactSet },
  });
  const ledgerFile = path.join(temp('neosyringe-qualify-ledger-'), 'ledger.json');
  writeFileSync(ledgerFile, JSON.stringify(ledgerOf(commands, change)));
  const base = ['--candidate', candidate.manifest, '--ledger', ledgerFile, '--logs', logsDir, '--root', repo.dir];
  return { repo, candidate, logsDir, base, args: [...base, '--accept-recorded'] };
}

describe('B4 qualify.mjs', () => {
  it('B4 qualify.mjs exits 1 and prints one REFUSED line per pending proof, and nothing else, while evidence is pending', () => {
    const pending = new Set(['watch-soak', 'workspace-consumer']);
    const { args } = qualifyFixture((entry) => (pending.has(entry.id) ? { ...entry, status: 'pending' } : entry), []);
    const refused = qualify(args);
    expect(refused.status).toBe(1);
    // Exactly the gaps, in the order of the required ids, each with its code (G7): a second REFUSED line (from the final
    // assertion) or a QUALIFIED line fails this.
    expect(refused.stdout.trimEnd().split('\n')).toEqual([
      'REFUSED: watch-soak: PENDING_EVIDENCE: pending evidence: watch-soak',
      'REFUSED: workspace-consumer: PENDING_EVIDENCE: pending evidence: workspace-consumer',
    ]);
    expect(refused.stderr).toBe('');
  });

  it('B4 qualify.mjs exits 1 and prints REFUSED for evidence missing from the ledger', () => {
    const { args } = qualifyFixture((entry) => entry, ['soak-that-never-ran']);
    const refused = qualify(args);
    expect(refused.status).toBe(1);
    expect(refused.stdout.trimEnd().split('\n')).toEqual(['REFUSED: topic-05: MISSING_LOG: missing log: soak-that-never-ran']);
  });

  it('B4 qualify.mjs exits 0 and prints QUALIFIED <sourceSha> <artifactSet>, then says the results are recorded evidence, with --accept-recorded', () => {
    const { candidate, logsDir, args } = qualifyFixture((entry) => entry, ['unit']);
    const accepted = qualify(args);
    expect(accepted.status, accepted.output).toBe(0);
    expect(accepted.stdout).toBe(
      `QUALIFIED ${candidate.sourceSha} ${candidate.artifactSet}\n`
      + 'PROFILE full\n'
      + `RECORDED EVIDENCE: results.json and the logs of ${logsDir} were read, not produced by this invocation\n`,
    );
    expect(accepted.stderr).toBe('');
  });

  it('G2 qualify.mjs refuses results that this invocation did not produce unless --accept-recorded is given', () => {
    const { base } = qualifyFixture((entry) => entry, ['unit']);
    const refused = qualify(base);
    expect(refused.status).toBe(1);
    expect(refused.stdout).toBe(
      'REFUSED: RECORDED_RESULTS: the results were not produced by this invocation: pass --run, or --accept-recorded to accept recorded evidence\n',
    );
  });

  it('G1 qualify.mjs refuses a dirty tree without --run', () => {
    const { repo, args } = qualifyFixture((entry) => entry, ['unit']);
    writeFileSync(path.join(repo.dir, 'untracked.txt'), 'a change that is not committed\n');
    const refused = qualify(args);
    expect(refused.status).toBe(1);
    expect(refused.stdout).toBe('REFUSED: DIRTY_TREE: worktree is dirty\n');
  });

  it('G1 qualify.mjs refuses a candidate whose commit is not the HEAD of the root', () => {
    const { repo, args } = qualifyFixture((entry) => entry, ['unit'], 'c'.repeat(40));
    const refused = qualify(args);
    expect(refused.status).toBe(1);
    expect(refused.stdout).toBe(`REFUSED: MIXED_SOURCE_SHA: mixed source revisions: candidate ${'c'.repeat(40)}, HEAD ${repo.sha}\n`);
  });

  it('G1 qualify.mjs --run on a dirty tree is refused before it runs any command', () => {
    const { repo, logsDir, base } = qualifyFixture((entry) => entry, ['unit']);
    unlinkSync(path.join(logsDir, 'results.json'));
    writeFileSync(path.join(repo.dir, 'untracked.txt'), 'a change that is not committed\n');
    const refused = qualify([...base, '--run']);
    expect(refused.status).toBe(1);
    expect(refused.stdout).toBe('REFUSED: DIRTY_TREE: worktree is dirty\n');
    expect(existsSync(path.join(logsDir, 'results.json'))).toBe(false);
  });

  it('B4 qualify.mjs refuses a candidate whose archive changed, before it reads any ledger', () => {
    const candidate = candidateFolder('c'.repeat(40));
    appendFileSync(path.join(path.dirname(candidate.manifest), 'archives/one.tgz'), 'x');
    const ledgerFile = path.join(temp('neosyringe-qualify-ledger-'), 'ledger.json');
    writeFileSync(ledgerFile, JSON.stringify(ledgerOf(['unit'])));
    const ran = qualify(['--candidate', candidate.manifest, '--ledger', ledgerFile, '--logs', temp('neosyringe-qualify-logs-'), '--accept-recorded']);
    expect(ran.status).toBe(1);
    expect(ran.stdout).toBe('REFUSED: ARCHIVE_CHANGED: archive changed: @acme/one\n');
  });
});

// A weekly campaign measures the performance in slices of its own, so it runs the full profile without `bench-budget`.
// The functions that `qualify.mjs --skip` calls (the gaps of a run without a command, the outcome it prints) and the
// refusals, read from the CLI, are tested here. The process itself, `--run --measure --skip bench-budget` on a fixture
// repository, is in qualification-gaps.test.ts.
describe('B4 qualify.mjs --skip', () => {
  interface SkipModule {
    executedGaps?(args: ReturnType<typeof input> & { skip?: readonly string[]; commands?: readonly QualificationCommand[] }): { gaps: { id: string; code: string; message: string }[] };
    partialOutcome?(args: { gaps: readonly { id: string; code: string; message: string }[]; sourceSha: string; skip: readonly string[] }): { exitCode: number; lines: string[] };
  }
  let lib: SkipModule;
  beforeAll(async () => {
    lib = (await import(/* @vite-ignore */ pathToFileURL(path.join(root, 'scripts/ci/lib/qualification.mjs')).href)) as SkipModule;
  });

  /** Every row runs `test-ci`, which runs the proof file; `topic-05` also cites `bench-budget`. */
  const cited = (entry: LedgerEntry): LedgerEntry => ({ ...entry, commands: entry.id === 'topic-05' ? ['test-ci', 'bench-budget'] : ['test-ci'] });

  function outcome(table: QualificationCommand[], skip: string[]) {
    expect(typeof lib.executedGaps, 'executedGaps is exported').toBe('function');
    expect(typeof lib.partialOutcome, 'partialOutcome is exported').toBe('function');
    const ran = run(table);
    const { gaps } = lib.executedGaps!({ ...input(ledgerOf([], cited), ran), skip, commands: table });
    return { gaps, ...lib.partialOutcome!({ gaps, sourceSha: SHA, skip }) };
  }

  const green = node('test-ci', 'console.log("test-ci ok")');

  it('B4 --skip exit codes', () => {
    // bench-budget is skipped, so it did not run: neither its own gap nor the row that cites it counts.
    const partial = outcome([green], ['bench-budget']);
    expect(partial.gaps).toEqual([]);
    expect(partial.exitCode).toBe(0);
    expect(partial.lines).toEqual([`PARTIAL ${SHA}: skipped bench-budget`]);
    // Without --skip, a bench-budget that ran and failed is a gap of its own and of the row that cites it.
    const whole = outcome([green, node('bench-budget', 'process.exit(1)')], []);
    expect(whole.exitCode).toBe(1);
    expect(whole.gaps.map(gap => gap.id)).toEqual(['bench-budget', 'topic-05']);
    // A command that ran and failed still fails the run, skip or not.
    const failed = outcome([node('test-ci', 'process.exit(1)')], ['bench-budget']);
    expect(failed.exitCode).toBe(1);
    expect(failed.gaps.map(gap => gap.id)).toContain('test-ci');
    expect(failed.lines.every(line => line.startsWith('REFUSED: '))).toBe(true);
  });

  it('B4 --skip refused', () => {
    const base = ['--candidate', 'candidate.json', '--ledger', 'ledger.json', '--logs', 'logs'];
    const refused = (...args: string[]) => {
      const ran = qualify([...base, ...args]);
      return { status: ran.status, stdout: ran.stdout };
    };
    expect(refused('--profile', 'full', '--run', '--measure', '--skip', 'no-such-command'))
      .toEqual({ status: 1, stdout: 'REFUSED: skip: unknown command no-such-command\n' });
    expect(refused('--profile', 'release', '--run', '--measure', '--skip', 'bench-budget'))
      .toEqual({ status: 1, stdout: 'REFUSED: skip: --skip needs --profile full\n' });
    expect(refused('--profile', 'full', '--run', '--skip', 'bench-budget'))
      .toEqual({ status: 1, stdout: 'REFUSED: skip: --skip needs --measure\n' });
    expect(refused('--profile', 'full', '--accept-recorded', '--measure', '--skip', 'bench-budget'))
      .toEqual({ status: 1, stdout: 'REFUSED: skip: --skip needs --run\n' });
  });
});
