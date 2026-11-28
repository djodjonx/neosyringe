#!/usr/bin/env node
// scripts/ci/qualify.mjs
// The final qualification of a candidate:
//   node scripts/ci/qualify.mjs --candidate <candidate.json> --ledger <ledger.json> --logs <dir> (--run | --accept-recorded) [--measure] [--root <dir>]
// In every mode the tree of `root` must be clean (DIRTY_TREE) and its HEAD must be the candidate's sourceSha (MIXED_SOURCE_SHA).
// --run executes the commands of lib/qualification.mjs in `root`, writes <logs>/<id>.log and <logs>/results.json, and reads
// the results of those very commands. --measure adds the long measures (bench budget, soaks), which run alone on one machine.
// Prints one `REFUSED: <id>: <code>: <why>` per gap and exits 1, or `QUALIFIED <sourceSha> <artifactSet>`.
//
// Trust limit. Nothing authenticates a results.json: its sourceSha and artifactSet come from the public manifest and its
// logSha256 is recomputed by whoever writes the file, so a hand-written results.json with logs passes the log rules. Only a
// `--run` makes the results those of this invocation. Without it the results are refused (RECORDED_RESULTS) unless
// `--accept-recorded` says they are recorded evidence: the tool then prints, after QUALIFIED, a RECORDED EVIDENCE line saying
// it was not a run. A proof `file::title` is checked for existence (a test of that title is in the file), not for having run:
// the ledger is aligned instead so that each proof file is run by one of its row's commands (proofsNobodyRuns), and the tool
// never reads a test report. docs/release/compatibility.md states the same.
import { mkdirSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { artifactSetOf, QualificationRefused, readCandidate, sourceShaOf, verifyCandidate } from './lib/candidate.mjs';
import { assertQualified, COMMANDS, gapsOf, runCommands } from './lib/qualification.mjs';

function option(name) {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
}

const repo = realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const root = realpathSync(path.resolve(option('--root') ?? repo));

function refuse(id, message) {
  console.log(`REFUSED: ${id}: ${message}`);
  process.exit(1);
}

const candidatePath = option('--candidate');
const ledgerPath = option('--ledger');
const logsArg = option('--logs');
if (!candidatePath || !ledgerPath || !logsArg) {
  console.error('usage: node scripts/ci/qualify.mjs --candidate <json> --ledger <json> --logs <dir> (--run | --accept-recorded) [--measure]');
  process.exit(2);
}
const logsDir = path.resolve(logsArg);

try {
  const candidate = readCandidate(candidatePath);
  verifyCandidate(candidate);
  const { sourceSha } = candidate;
  const artifactSet = artifactSetOf(candidate);
  const head = sourceShaOf(root);
  if (head !== sourceSha) {
    throw new QualificationRefused('MIXED_SOURCE_SHA', `mixed source revisions: candidate ${sourceSha}, HEAD ${head}`);
  }
  const run = process.argv.includes('--run');
  if (!run && !process.argv.includes('--accept-recorded')) {
    throw new QualificationRefused(
      'RECORDED_RESULTS',
      'the results were not produced by this invocation: pass --run, or --accept-recorded to accept recorded evidence',
    );
  }
  let results;
  if (run) {
    mkdirSync(logsDir, { recursive: true });
    const groups = process.argv.includes('--measure') ? ['default', 'measure'] : ['default'];
    results = runCommands(COMMANDS.filter((entry) => groups.includes(entry.group)), {
      cwd: root,
      logsDir,
      context: { candidate: path.resolve(candidatePath), logsDir, sourceSha, artifactSet },
    });
  } else {
    const resultsFile = path.join(logsDir, 'results.json');
    results = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')) : [];
  }
  const ledger = JSON.parse(readFileSync(path.resolve(ledgerPath), 'utf8'));
  const input = { ledger, results, logsDir, root, sourceSha, artifactSet };
  const gaps = gapsOf(input);
  for (const gap of gaps) console.log(`REFUSED: ${gap.id}: ${gap.code}: ${gap.message}`);
  if (gaps.length > 0) process.exit(1);
  assertQualified(input);
  console.log(`QUALIFIED ${sourceSha} ${artifactSet}`);
  if (!run) console.log(`RECORDED EVIDENCE: results.json and the logs of ${logsDir} were read, not produced by this invocation`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  refuse(error instanceof QualificationRefused ? error.code : 'candidate', message);
}
