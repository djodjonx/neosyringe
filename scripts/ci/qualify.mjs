#!/usr/bin/env node
// scripts/ci/qualify.mjs
// Candidate qualification: --profile release checks exact archives after CI; --profile full (default) also requires
// the ledger and all long measurements. Only --run writes a publication receipt, labelled with its profile.
//   node scripts/ci/qualify.mjs --candidate <candidate.json> --logs <dir> --profile release --run
//   node scripts/ci/qualify.mjs --candidate <candidate.json> --ledger <ledger.json> --logs <dir> --profile full --run --measure
// In every mode the tree of `root` must be clean (DIRTY_TREE) and its HEAD must be the candidate's sourceSha (MIXED_SOURCE_SHA).
// --run executes the commands of lib/qualification.mjs in `root`, writes <logs>/<id>.log and <logs>/results.json, and reads
// the results of those very commands. It derives an executed ledger without changing the planning file and writes a publication receipt. --measure adds the long measures (bench budget, soaks), which run alone on one machine.
// Prints one `REFUSED: <id>: <code>: <why>` per gap and exits 1, or `QUALIFIED <sourceSha> <artifactSet>`.
//
// Trust limit. Nothing authenticates a results.json: its sourceSha and artifactSet come from the public manifest and its
// logSha256 is recomputed by whoever writes the file, so a hand-written results.json with logs passes the log rules. Only a
// `--run` makes the results those of this invocation. Without it the results are refused (RECORDED_RESULTS) unless
// `--accept-recorded` says they are recorded evidence: the tool then prints, after QUALIFIED, a RECORDED EVIDENCE line saying
// it was not a run. A proof `file::title` is checked for existence (a test of that title is in the file), not for having run:
// the ledger is aligned instead so that each proof file is run by one of its row's commands (proofsNobodyRuns), and the tool
// never reads a test report. contributing/release/compatibility.md states the same.
import { mkdirSync, readFileSync, existsSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { artifactSetOf, QualificationRefused, readCandidate, sourceShaOf, verifyCandidate } from './lib/candidate.mjs';
import { assertQualified, assertReleaseQualified, assertSkip, COMMANDS, executedGaps, gapsOf, partialOutcome, RELEASE_COMMANDS, runCommands } from './lib/qualification.mjs';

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

// `--skip <id>[,<id>]` (full profile, --run --measure only): the weekly campaign runs without the commands that its slices measure.
const skip = (option('--skip') ?? '').split(',').filter(Boolean);
if (process.argv.includes('--skip')) {
  try {
    assertSkip(skip, { profile: process.argv.includes('--profile') ? option('--profile') : 'full', run: process.argv.includes('--run'), measure: process.argv.includes('--measure') });
  } catch (error) {
    refuse(error instanceof QualificationRefused ? error.code : 'skip', error instanceof Error ? error.message : String(error));
  }
}
const candidatePath = option('--candidate');
const ledgerPath = option('--ledger');
const logsArg = option('--logs');
const profile = process.argv.includes('--profile') ? option('--profile') : 'full';
if (!['release', 'full'].includes(profile) || !candidatePath || !logsArg || (profile === 'full' && !ledgerPath)
  || (profile === 'release' && process.argv.includes('--measure'))) {
  console.error('usage: node scripts/ci/qualify.mjs --candidate <json> --logs <dir> --profile release|full (--run | --accept-recorded) [--ledger <json> --measure (full only)]');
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
    results = runCommands(profile === 'release' ? RELEASE_COMMANDS : COMMANDS.filter((entry) => groups.includes(entry.group) && !skip.includes(entry.id)), {
      cwd: root,
      logsDir,
      context: { candidate: path.resolve(candidatePath), logsDir, sourceSha, artifactSet },
    });
  } else {
    const resultsFile = path.join(logsDir, 'results.json');
    results = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')) : [];
  }
  const input = { results, logsDir, root, sourceSha, artifactSet };
  let ledger;
  if (profile === 'release') {
    assertReleaseQualified(input);
  } else {
    ledger = JSON.parse(readFileSync(path.resolve(ledgerPath), 'utf8'));
    let gaps;
    if (run) ({ ledger, gaps } = executedGaps({ ...input, ledger, skip }));
    else gaps = gapsOf({ ...input, ledger });
    for (const gap of gaps) console.log(`REFUSED: ${gap.id}: ${gap.code}: ${gap.message}`);
    if (gaps.length > 0) process.exit(1);
    if (!skip.length) assertQualified({ ...input, ledger });
  }
  if (run) {
    // Recheck the source and the bytes after all commands. A check cannot replace the candidate it certifies.
    const finalCandidate = readCandidate(candidatePath);
    verifyCandidate(finalCandidate);
    if (sourceShaOf(root) !== sourceSha || artifactSetOf(finalCandidate) !== artifactSet) throw new Error('candidate changed during qualification');
    const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
    if (skip.length) {
      // A run without some commands is no qualification: no ledger, no receipt, and a line that says so.
      for (const line of partialOutcome({ gaps: [], sourceSha, skip }).lines) console.log(line);
      process.exit(0);
    }
    if (profile === 'full') writeFileSync(path.join(logsDir, 'ledger.json'), `${JSON.stringify(ledger, null, 2)}\n`);
    writeFileSync(path.join(logsDir, 'qualification.json'), `${JSON.stringify({
      schemaVersion: 2, profile, mode: 'executed', sourceSha, artifactSet,
      resultsSha256: hash(path.join(logsDir, 'results.json')),
      ...(profile === 'full' ? {
        ledgerSha256: hash(path.join(logsDir, 'ledger.json')),
        performanceSha256: hash(path.join(logsDir, 'performance/qualification.json')),
      } : {}),
    }, null, 2)}\n`);
  }
  console.log(`QUALIFIED ${sourceSha} ${artifactSet}`);
  console.log(`PROFILE ${profile}${profile === 'release' ? ': performance and endurance not measured' : ''}`);
  if (!run) console.log(`RECORDED EVIDENCE: results.json and the logs of ${logsDir} were read, not produced by this invocation`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  refuse(error instanceof QualificationRefused ? error.code : 'candidate', message);
}
