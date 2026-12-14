// scripts/ci/lib/qualification.mjs
// The final qualification of a candidate: the commands that must pass, a log and an exit code for each, and the
// evidence rows of contributing/release/qualification-ledger.json turned into the checks that assertCandidateReady reads.
// A row is `passed` only when every command it names ran in this run, exited 0, left a log that still hashes to the
// recorded sha256 and satisfies the rule of its command, every test it cites exists, and at least one of them is not a
// test of the dossier itself.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { QualificationRefused } from './candidate.mjs';
import { assertCandidateReady } from './evidence.mjs';

/** The evidence ids assertCandidateReady requires (scripts/ci/lib/evidence.mjs), in its order. */
export const REQUIRED_IDS = [
  ...Array.from({ length: 24 }, (_, id) => `topic-${String(id).padStart(2, '0')}`),
  'types',
  'no-unsafe-types',
  'unit',
  'e2e',
  'dist-esm',
  'dist-cjs',
  'benchmarks',
  'integration-composition',
  'scopes-soak',
  'watch-soak',
  'workspace-consumer',
];

/** The four proofs REVUE-FINALE adds to the topic tests: one missing or pending blocks the qualification. */
export const EXTRA_PROOFS = ['integration-composition', 'scopes-soak', 'watch-soak', 'workspace-consumer'];

/** The kinds of change the watch soak applies, in the order of its cycle. */
export const WATCH_KINDS = [
  'leaf-edit',
  'dependency-type',
  'create-delete',
  'tsconfig-paths',
  'package-exports',
  'rename',
  'missing-then-present',
];

/** The files that the unsafe-type check reads beside the candidate sources (`--candidate-sources`): the sources of this qualification and its tests. */
const UNSAFE_CHECKED = [
  'scripts/ci/candidate-types.mjs',
  'scripts/ci/lib/candidate-types.mjs',
  'scripts/ci/lib/performance-plan.mjs',
  'scripts/ci/lib/release-bundle.mjs',
  'scripts/ci/lib/transformed-consumer-types.mjs',
  'scripts/ci/qualify-performance.mjs',
  'scripts/ci/performance-budget.mjs',
  'scripts/ci/lib/performance-budget.mjs',
  'tests/ci/release-gate.test.ts',
  'scripts/ci/prepare-performance-baselines.mjs',
  'scripts/ci/publish-candidate.mjs',
  'tests/bench/lib/batch-k.mjs',
  'tests/bench/lib/provenance.mjs',
  'tests/ci/release-closeout.test.mjs',
  'packages/unplugin/tests/resolve-generic-safety.test.ts',
  'scripts/ci/lib/candidate.mjs',
  'scripts/ci/lib/archive-audit.mjs',
  'scripts/ci/lib/qualification.mjs',
  'scripts/ci/candidate.mjs',
  'scripts/ci/qualify.mjs',
  'tests/ci/candidate.test.ts',
  'tests/ci/archive-audit.test.ts',
  'tests/ci/qualification.test.ts',
  'tests/ci/workspace-consumer.test.ts',
  'tests/ci/watch-soak.test.ts',
  'tests/ci/docs-version-markers.test.ts',
  'tests/ci/changelog-migration.test.ts',
  'packages/unplugin/tests/t07-sourcemap-bundlers.test.ts',
  'packages/lsp/tests/t07-multi-project.test.ts',
  'tests/ci/t07-install-examples.test.ts',
  'tests/ci/g15-first-build.test.ts',
  'tests/e2e/t07-fix-snippets.test.ts',
  'tests/e2e/t10-two-root-bundle.test.ts',
  'packages/cli/tests/t07-doctor-probe.test.ts',
  'packages/cli/tests/t10-two-root-declarations.test.ts',
  'packages/core/tests/shared/workspaceLink.test.ts',
  'packages/core/tests/shared/t10-unrooted-id.test.ts',
  'packages/core/tests/shared/t10-symlink-root.test.ts',
  'packages/core/tests/generator/t10-line-endings.test.ts',
  'packages/unplugin/tests/t10-symlink-root.test.ts',
  'packages/unplugin/tests/t04-closure-scope.test.ts',
  'packages/unplugin/tests/t04-dev-close.test.ts',
  'packages/unplugin/tests/t04-environments.test.ts',
  'packages/unplugin/tests/t04-rebuild-store.test.ts',
  'packages/unplugin/tests/t04-references.test.ts',
  'packages/unplugin/tests/t04-root-order.test.ts',
];

/**
 * The commands of the qualification. `default` ones run in `qualify --run`, `measure` ones (long, one machine, alone)
 * in `qualify --run --measure`. `args` receives the context ({ candidate, logsDir }); so does `env` when it is a function.
 */
export const COMMANDS = [
  { id: 'lint', group: 'default', command: 'pnpm', args: () => ['lint'] },
  { id: 'typecheck', group: 'default', command: 'pnpm', args: () => ['typecheck'] },
  { id: 'build', group: 'default', command: 'pnpm', args: () => ['build'] },
  { id: 'unit', group: 'default', command: 'pnpm', args: () => ['test:coverage'] },
  { id: 'e2e', group: 'default', command: 'pnpm', args: () => ['test:e2e'] },
  {
    // NEOSYRINGE_CANDIDATE: tests/ci/workspace-consumer.test.ts installs the archives of the candidate, not archives packed again.
    id: 'test-ci',
    group: 'default',
    command: 'pnpm',
    args: () => ['test:ci'],
    env: ({ candidate }) => (candidate ? { NEOSYRINGE_CANDIDATE: candidate } : {}),
  },
  { id: 'docs-examples', group: 'default', command: 'pnpm', args: () => ['docs:examples'] },
  {
    id: 'dist-consumer',
    group: 'default',
    command: 'node',
    args: ({ candidate }) => ['scripts/ci/consumer-dist.mjs', '--candidate', candidate],
  },
  { id: 'docs-build', group: 'default', command: 'pnpm', args: () => ['docs:build'] },
  { id: 'no-unsafe', group: 'default', command: 'node', args: () => ['scripts/ci/no-unsafe-types.mjs', '--candidate-sources', ...UNSAFE_CHECKED] },
  { id: 'consumer-types', group: 'default', command: 'node', args: ({ candidate }) => ['scripts/ci/candidate-types.mjs', '--candidate', candidate] },
  {
    id: 'bench-budget',
    group: 'measure',
    command: 'node',
    args: ({ candidate, logsDir }) => ['scripts/ci/qualify-performance.mjs', '--candidate', candidate, '--out', path.join(logsDir, 'performance')],
  },
  { id: 'scopes-soak', group: 'measure', command: 'node', args: () => ['--expose-gc', 'tests/bench/scopes-soak.mjs'] },
  {
    // The soak (edits, kinds, memory curve) and then the `close` mode of the same script: a Program, three SourceFiles and
    // the session must be unreachable once buildEnd and closeBundle ran (REVUE-FINALE: freed snapshots).
    id: 'watch-soak',
    group: 'measure',
    command: 'sh',
    args: () => [
      '-c',
      'node --expose-gc tests/bench/g04-soak.mjs && NEOSYRINGE_G04_MODE=close node --expose-gc tests/bench/g04-soak.mjs',
    ],
    env: { NEOSYRINGE_G04_MODE: 'soak' },
  },
];

/** The publication checks run after the source revision has passed CI. */
export const RELEASE_COMMANDS = [
  ...COMMANDS.filter(command => ['dist-consumer', 'consumer-types'].includes(command.id)),
  {
    id: 'workspace-consumer',
    group: 'default',
    command: 'pnpm',
    args: () => ['exec', 'vitest', 'run', 'tests/ci/workspace-consumer.test.ts', 'tests/ci/workspace-archives.test.ts', '--maxWorkers=2'],
    env: ({ candidate }) => ({ NEOSYRINGE_CANDIDATE: candidate }),
  },
];

/**
 * The command ids that run a proof file, from its folder: `pnpm test:ci` runs tests/ci, `pnpm test:e2e` tests/e2e,
 * `pnpm test` the tests folder of each package (package.json scripts).
 */
export function commandsRunning(file) {
  if (file.startsWith('tests/ci/')) return ['test-ci'];
  if (file.startsWith('tests/e2e/')) return ['e2e'];
  if (/^packages\/[^/]+\/tests\//.test(file)) return ['unit'];
  return [];
}

/** The rows whose proof file no command of the row runs: `{ id, ref }` each. A proof that no command runs proves nothing. */
export function proofsNobodyRuns(ledger) {
  const found = [];
  for (const entry of ledger.entries) {
    for (const ref of entry.proof) {
      const { file } = parseRef(ref);
      if (!commandsRunning(file).some((id) => entry.commands.includes(id))) found.push({ id: entry.id, ref });
    }
  }
  return found;
}

/**
 * A test file that only reads documents of the repository (the delivery dossier, the changelog, the guides) and runs no
 * product code carries this line in its first lines. It proves the document, not the product: a row whose every proof
 * is such a file is not evidence of a product line (guide 00, closing lines).
 */
export const DOSSIER_MARKER = '// neosyringe: dossier-test';
const MARKER_HEADER_LINES = 30;

/** True when the first lines of the test file `file` (relative to `root`) hold the dossier marker on a line of their own. */
export function isDossierTest(root, file) {
  const full = path.join(root, file);
  if (file.includes('..') || path.isAbsolute(file) || !existsSync(full)) return false;
  return readFileSync(full, 'utf8').split('\n').slice(0, MARKER_HEADER_LINES).some((line) => line.trim() === DOSSIER_MARKER);
}

/** The rows whose every proof sits in a dossier test: `{ id, ref }` of the first proof of each. */
export function dossierOnlyProofs(ledger, root) {
  const found = [];
  for (const entry of ledger.entries) {
    if (entry.proof.length === 0) continue;
    if (entry.proof.every((ref) => isDossierTest(root, parseRef(ref).file))) found.push({ id: entry.id, ref: entry.proof[0] });
  }
  return found;
}

/** What a log must hold, by command id, besides an exit code of 0. Returns a reason, or undefined when it holds it. */
export const LOG_RULES = {
  'workspace-consumer': text => text.includes('workspace-consumer: archives of the candidate') ? undefined : 'workspace consumer did not install candidate archives',
  'consumer-types': text => text.includes('candidate consumer types: source and exact archives passed') ? undefined : 'missing candidate consumer type checks',
  'bench-budget': (text) => {
    const verdicts = text.split(/\r?\n/).filter(line => /^verdict\s/.test(line));
    return verdicts.length === 1 && verdicts[0] === 'verdict pass' ? undefined : 'performance qualification requires exactly one verdict pass';
  },
  'dist-consumer': (text) => (text.includes('import and require ok') ? undefined : 'the log has no "import and require ok" line'),
  'scopes-soak': (text) => {
    const row = jsonRows(text).find((item) => item.kind === 'report');
    if (!row) return 'the log has no report row';
    if (row.same !== true) return 'the counts differ from the expected ones';
    if (!(row.report?.cycles >= 10_000)) return 'fewer than 10000 cycles';
    return undefined;
  },
  'watch-soak': (text) => {
    const row = jsonRows(text).find((item) => item.kind === 'soak');
    if (!row) return 'the log has no soak row';
    if (!(row.edits >= 1000)) return 'fewer than 1000 edits';
    if (row.mismatches !== 0) return `${row.mismatches} outputs differ from a clean build`;
    for (const kind of WATCH_KINDS) {
      if (!(row.kinds?.[kind]?.steps > 0)) return `no step of kind ${kind}`;
    }
    if (!Array.isArray(row.heapMb) || row.heapMb.length < 2) return 'no memory curve (heapMb)';
    const missing = row.missingThenPresent;
    if (missing?.missingBefore !== true) return 'the importer was not seen with its file missing before the first present state';
    if (!(missing.presentSteps > 0 && missing.missingSteps > 0)) return 'the missing-then-present steps never went both ways';
    const close = jsonRows(text).find((item) => item.kind === 'close');
    if (!close) return 'the log has no close row (freed snapshots)';
    const { beforeClose, afterClose } = close;
    if (!(beforeClose?.program === true && beforeClose.session === true && beforeClose.sources?.every((held) => held === true))) {
      return 'the close probe saw nothing held before the close';
    }
    if (afterClose?.program !== false || afterClose.session !== false || !afterClose.sources?.every((held) => held === false)) {
      return 'a Program, a SourceFile or the session is still reachable after the close';
    }
    return undefined;
  },
};

function jsonRows(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // A line that is not JSON is not a row.
    }
  }
  return rows;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Runs the commands of `table` one after the other, each in `cwd`, whatever the previous one gave. The command line,
 * its whole output and its exit code go to `<logsDir>/<id>.log`; `<logsDir>/results.json` holds
 * `{ id, command, exitCode, log, logSha256 }` for each, stamped with the context's `sourceSha` and `artifactSet`
 * when it has them. Returns those rows.
 */
export function runCommands(table, { cwd, logsDir, context = {} }) {
  const results = [];
  for (const entry of table) {
    const args = entry.args(context);
    const logFile = path.join(logsDir, `${entry.id}.log`);
    const fd = openSync(logFile, 'w');
    let exitCode;
    try {
      writeSync(fd, `$ ${[entry.command, ...args].join(' ')}\n`);
      // NEOSYRINGE_CANDIDATE comes from the command's own env only: the test-ci process has it set under `qualify --run`,
      // and a command run by its tests with no candidate must not inherit that value.
      const { NEOSYRINGE_CANDIDATE: _inherited, ...inheritedEnv } = process.env;
      const ran = spawnSync(entry.command, args, {
        cwd,
        stdio: ['ignore', fd, fd],
        env: { ...inheritedEnv, ...(typeof entry.env === 'function' ? entry.env(context) : entry.env) },
      });
      exitCode = ran.status ?? 1;
      writeSync(fd, `\nexit ${exitCode}\n`);
    } finally {
      closeSync(fd);
    }
    results.push({
      id: entry.id,
      command: [entry.command, ...args].join(' '),
      exitCode,
      log: path.basename(logFile),
      logSha256: sha256(readFileSync(logFile)),
      ...(context.sourceSha ? { sourceSha: context.sourceSha, artifactSet: context.artifactSet } : {}),
    });
  }
  writeFileSync(path.join(logsDir, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
  return results;
}

/** The `file::title` references of a row, split. */
function parseRef(ref) {
  const at = ref.indexOf('::');
  return at < 0 ? { file: ref, title: '' } : { file: ref.slice(0, at), title: ref.slice(at + 2) };
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** What is wrong with a `file::title` proof, or undefined when the file holds a test with exactly that title. */
export function proofProblem(root, ref) {
  const { file, title } = parseRef(ref);
  if (file.includes('..') || path.isAbsolute(file)) return `${file}: path leaves the repository`;
  const full = path.join(root, file);
  if (!existsSync(full)) return `${file}: file does not exist`;
  const named = new RegExp(`\\b(?:it|test)\\(\\s*(['"\`])${escapeRegExp(title)}\\1`);
  return named.test(readFileSync(full, 'utf8')) ? undefined : `${file}: no test is titled "${title}"`;
}

/** The first reason a command of this run does not count as passed, or undefined when it does. */
function commandProblem(id, results, logsDir, identity) {
  const result = results.find((row) => row.id === id);
  if (!result) return { code: 'MISSING_LOG', message: `missing log: ${id}` };
  if (identity && (result.sourceSha !== identity.sourceSha || result.artifactSet !== identity.artifactSet)) {
    return { code: 'LOG_MISMATCH', message: `stale log: ${id}` };
  }
  const logFile = path.join(logsDir, result.log ?? `${id}.log`);
  if (!existsSync(logFile)) return { code: 'MISSING_LOG', message: `missing log: ${id}` };
  const bytes = readFileSync(logFile);
  if (sha256(bytes) !== result.logSha256) return { code: 'LOG_MISMATCH', message: `log changed: ${id}` };
  if (result.exitCode !== 0) return { code: 'COMMAND_FAILED', message: `command failed: ${id} (exit ${result.exitCode})` };
  const reason = LOG_RULES[id]?.(bytes.toString('utf8'));
  if (reason !== undefined) return { code: 'COMMAND_FAILED', message: `command failed: ${id} (${reason})` };
  return undefined;
}

/** Validate publication checks without claiming that the long qualification ran. */
export function assertReleaseQualified(input) {
  const ids = input.results.map(result => result.id);
  if (new Set(ids).size !== ids.length || ids.some(id => !RELEASE_COMMANDS.some(command => command.id === id))) {
    throw new QualificationRefused('MISSING_EVIDENCE', 'unexpected or duplicate release command');
  }
  for (const command of RELEASE_COMMANDS) {
    const problem = commandProblem(command.id, input.results, input.logsDir, input);
    if (problem) throw new QualificationRefused(problem.code, problem.message);
  }
}

/**
 * Every gap between the ledger and a qualification of this candidate, for each required id, in order:
 * `{ id, code, message }`. With a `sourceSha`, a log of another revision or archive set is stale. A pending row, a row that is missing, a command without a clean log, a proof that names no
 * test: each is a gap.
 */
export function gapsOf({ ledger, results, logsDir, root, sourceSha, artifactSet }) {
  const identity = sourceSha ? { sourceSha, artifactSet } : undefined;
  const rows = new Map(ledger.entries.map((entry) => [entry.id, entry]));
  const gaps = [];
  const dossierOnly = new Set(dossierOnlyProofs(ledger, root).map((row) => row.id));
  for (const id of REQUIRED_IDS) {
    const entry = rows.get(id);
    if (!entry) {
      gaps.push({ id, code: 'MISSING_EVIDENCE', message: `missing, stale or failing evidence: ${id}` });
      continue;
    }
    if (entry.status !== 'passed') {
      gaps.push({ id, code: 'PENDING_EVIDENCE', message: `pending evidence: ${id}` });
      continue;
    }
    const problem = entry.commands
      .map((command) => commandProblem(command, results, logsDir, identity))
      .find((found) => found !== undefined);
    if (problem) {
      gaps.push({ id, ...problem });
      continue;
    }
    const missing = entry.proof.map((ref) => proofProblem(root, ref)).find((found) => found !== undefined);
    if (missing) {
      gaps.push({ id, code: 'MISSING_EVIDENCE', message: `${id}: ${missing}` });
      continue;
    }
    if (dossierOnly.has(id)) {
      gaps.push({ id, code: 'DOSSIER_ONLY_PROOF', message: `${id}: every proof is a dossier test, which proves the document and not the product` });
    }
  }
  return gaps;
}

/**
 * The checks of assertCandidateReady: one per ledger row, `passed` and stamped with this run's `sourceSha` and
 * `artifactSet` only when the row has no gap, `pending` otherwise (a stale stamp is never read from the ledger).
 */
export function evidenceFrom({ ledger, results, logsDir, root, sourceSha, artifactSet }) {
  const gapped = new Set(gapsOf({ ledger, results, logsDir, root, sourceSha, artifactSet }).map((gap) => gap.id));
  return ledger.entries.map((entry) => ({
    id: entry.id,
    status: gapped.has(entry.id) ? 'pending' : 'passed',
    sourceSha,
    artifactSet,
  }));
}

/** Throws a QualificationRefused for the first gap, then applies assertCandidateReady to the stamped checks. */
export function assertQualified({ ledger, results, logsDir, root, sourceSha, artifactSet }) {
  const [gap] = gapsOf({ ledger, results, logsDir, root, sourceSha, artifactSet });
  if (gap) throw new QualificationRefused(gap.code, gap.message);
  assertCandidateReady(
    sourceSha,
    artifactSet,
    evidenceFrom({ ledger, results, logsDir, root, sourceSha, artifactSet }),
  );
}

/**
 * Derives the execution status from this run, without editing the planning ledger in the checkout, and lists every gap
 * of the run: `{ ledger, gaps }`, each gap `{ id, code, message }`. In order: the rows with an empty execution contract
 * (no command, or no proof and no command of its own id: a row is its own proof when its id is one of its commands),
 * the proofs no command of their row runs (one per ref, id of the row), the commands of COMMANDS that failed or left no
 * log (id of the command; all of them stay mandatory even if no row names one), then every gap of `gapsOf`.
 */
export function executedGaps(input) {
  const { skip = [], commands = COMMANDS, ...rest } = input;
  const entries = rest.ledger.entries.map(entry => ({ ...entry, status: 'passed' }));
  const ledger = { entries };
  const gaps = [];
  for (const entry of entries) {
    if (!entry.commands.length || (!entry.proof.length && !entry.commands.includes(entry.id))) {
      gaps.push({ id: entry.id, code: 'MISSING_EVIDENCE', message: `empty execution contract: ${entry.id}` });
    }
  }
  for (const { id, ref } of proofsNobodyRuns(ledger)) gaps.push({ id, code: 'MISSING_EVIDENCE', message: `unexecuted proof: ${ref}` });
  for (const command of commands) {
    if (skip.includes(command.id)) continue;
    const problem = commandProblem(command.id, rest.results, rest.logsDir, rest);
    if (problem) gaps.push({ id: command.id, ...problem });
  }
  // A skipped command did not run: the rows that cite it are judged on the commands they cite that did run.
  const kept = { entries: entries.map(entry => ({ ...entry, commands: entry.commands.filter(id => !skip.includes(id)) })) };
  gaps.push(...gapsOf({ ...rest, ledger: kept }));
  return { ledger, gaps };
}

/** What `qualify.mjs --skip` may skip, and under which options; throws a QualificationRefused `skip` otherwise. */
export function assertSkip(skip, { profile, run, measure }) {
  const refuse = message => { throw new QualificationRefused('skip', message); };
  if (!skip.length) refuse('--skip needs a command id');
  for (const id of skip) if (!COMMANDS.some(command => command.id === id)) refuse(`unknown command ${id}`);
  if (profile !== 'full') refuse('--skip needs --profile full');
  if (!measure) refuse('--skip needs --measure');
  if (!run) refuse('--skip needs --run');
}

/**
 * The exit code and the lines of a run with `--skip`: a `REFUSED` line per gap and 1, or `PARTIAL <sha>: skipped <ids>`
 * and 0. Never `QUALIFIED`: the skipped commands were not measured here.
 */
export function partialOutcome({ gaps, sourceSha, skip }) {
  if (gaps.length) return { exitCode: 1, lines: gaps.map(gap => `REFUSED: ${gap.id}: ${gap.code}: ${gap.message}`) };
  return { exitCode: 0, lines: [`PARTIAL ${sourceSha}: skipped ${skip.join(', ')}`] };
}

/** Derives the execution status from this run; throws a QualificationRefused for the first gap of `executedGaps`. */
export function executedLedger(input) {
  const { ledger, gaps: [gap] } = executedGaps(input);
  if (gap) throw new QualificationRefused(gap.code, gap.message);
  assertQualified({ ...input, ledger });
  return ledger;
}
