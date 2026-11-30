import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { artifactSetOf, integrityOf } from '../../scripts/ci/lib/candidate.mjs';
import { COMMANDS, executedLedger, LOG_RULES, RELEASE_COMMANDS, REQUIRED_IDS, WATCH_KINDS } from '../../scripts/ci/lib/qualification.mjs';
import { publicationOrder, publishPlan, verifyReleaseBundle } from '../../scripts/ci/lib/release-bundle.mjs';
import { readPerformancePlan, assertMeasuredGroup } from '../../scripts/ci/lib/performance-plan.mjs';
import { loadPackageVersions } from '../../docs/.vitepress/package-versions.data';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scratch = [];
const SHA = 'c'.repeat(40);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2));
afterEach(() => { for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function temporary() {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-closeout-'));
  scratch.push(dir);
  return dir;
}
function passingLog(id) {
  if (id === 'dist-consumer') return 'import and require ok';
  if (id === 'consumer-types') return 'candidate consumer types: source and exact archives passed';
  if (id === 'workspace-consumer') return 'workspace-consumer: archives of the candidate /candidate/candidate.json';
  if (id === 'bench-budget') return 'verdict pass';
  if (id === 'scopes-soak') return JSON.stringify({ kind: 'report', same: true, report: { cycles: 10000 } });
  if (id === 'watch-soak') return [
    { kind: 'soak', edits: 1000, mismatches: 0, kinds: Object.fromEntries(WATCH_KINDS.map(kind => [kind, { steps: 1 }])), heapMb: [10, 10], missingThenPresent: { missingBefore: true, presentSteps: 1, missingSteps: 1 } },
    { kind: 'close', beforeClose: { program: true, session: true, sources: [true, true, true] }, afterClose: { program: false, session: false, sources: [false, false, false] } },
  ].map(value => JSON.stringify(value)).join('\n');
  return 'passed';
}

// Fixture evidence is deliberately synthetic: these tests exercise the verifier, never certify a release.
function bundle(profile) {
  const dir = temporary();
  const archives = path.join(dir, 'archives');
  const logs = path.join(dir, 'qualification');
  mkdirSync(archives); mkdirSync(logs);
  const packages = loadPackageVersions(root).filter(pkg => pkg.name !== 'neosyringe-vscode').map((pkg, index) => {
    const build = path.join(dir, `package-${index}`);
    mkdirSync(path.join(build, 'package'), { recursive: true });
    writeJson(path.join(build, 'package/package.json'), { name: pkg.name, version: pkg.version });
    const file = `archives/${index}.tgz`;
    const packed = spawnSync('tar', ['-czf', path.join(dir, file), '-C', build, 'package'], { encoding: 'utf8' });
    expect(packed.status, packed.stderr).toBe(0);
    return { name: pkg.name, version: pkg.version, sourceSha: SHA, file, integrity: integrityOf(readFileSync(path.join(dir, file))) };
  });
  const candidate = { sourceSha: SHA, packages };
  const artifactSet = artifactSetOf(candidate);
  const candidatePath = path.join(dir, 'candidate.json');
  writeJson(candidatePath, candidate);
  const ledger = { entries: REQUIRED_IDS.map(id => ({ id, status: 'passed', commands: ['test-ci'], proof: ['tests/ci/evidence.test.ts::evidence rejects a missing topic-23'] })) };
  const results = (profile === 'release' ? RELEASE_COMMANDS : COMMANDS).map(command => {
    const log = `${command.id}.log`;
    const text = passingLog(command.id);
    writeFileSync(path.join(logs, log), text);
    return { id: command.id, command: command.id, exitCode: 0, log, logSha256: hash(text), sourceSha: SHA, artifactSet };
  });
  writeJson(path.join(logs, 'ledger.json'), ledger);
  writeJson(path.join(logs, 'results.json'), results);
  const planFile = path.join(root, 'scripts/ci/performance-plan.json');
  const plan = readPerformancePlan(planFile);
  mkdirSync(path.join(logs, 'performance'));
  const groups = plan.groups.map(group => {
    const directory = path.join(logs, 'performance', group.id);
    mkdirSync(directory);
    const report = '{}\n';
    writeFileSync(path.join(directory, 'baseline.json'), report);
    writeFileSync(path.join(directory, 'candidate.json'), report);
    return { id: group.id, verdict: 'pass', baseline: { sourceSha: group.baselineSha }, candidate: { sourceSha: SHA }, baselineReportSha256: hash(report), candidateReportSha256: hash(report) };
  });
  const performance = { sourceSha: SHA, artifactSet, verdict: 'pass', planSha256: hash(readFileSync(planFile)), groups };
  writeJson(path.join(logs, 'performance/qualification.json'), performance);
  const receipt = { schemaVersion: profile ? 2 : 1, ...(profile ? { profile } : {}), mode: 'executed', sourceSha: SHA, artifactSet,
    ledgerSha256: hash(readFileSync(path.join(logs, 'ledger.json'))), resultsSha256: hash(readFileSync(path.join(logs, 'results.json'))),
    performanceSha256: hash(readFileSync(path.join(logs, 'performance/qualification.json'))) };
  if (profile === 'release') {
    delete receipt.ledgerSha256;
    delete receipt.performanceSha256;
    rmSync(path.join(logs, 'ledger.json'));
    rmSync(path.join(logs, 'performance'), { recursive: true });
  }
  const qualificationPath = path.join(logs, 'qualification.json');
  writeJson(qualificationPath, receipt);
  return { dir, logs, candidatePath, qualificationPath, root, sourceSha: SHA, candidate, ledger, results, receipt, performance, artifactSet };
}

describe('qualification and exact release artifacts', () => {
  it('accepts a complete internally consistent execution bundle', () => {
    const fixture = bundle();
    expect(verifyReleaseBundle(fixture).packages).toHaveLength(6);
  });
  it('rejects an archive changed after qualification', () => {
    const fixture = bundle();
    appendFileSync(path.join(fixture.dir, fixture.candidate.packages[0].file), 'changed');
    expect(() => verifyReleaseBundle(fixture)).toThrow('archive changed');
  });
  it('rejects recorded evidence as a publication receipt', () => {
    const fixture = bundle();
    writeJson(fixture.qualificationPath, { ...fixture.receipt, mode: 'recorded' });
    expect(() => verifyReleaseBundle(fixture)).toThrow('identity mismatch');
  });
  it('rejects another source revision', () => {
    expect(() => verifyReleaseBundle({ ...bundle(), sourceSha: 'd'.repeat(40) })).toThrow('identity mismatch');
  });
  it('rejects a missing mandatory command even when no topic row names it', () => {
    const fixture = bundle();
    const file = path.join(fixture.logs, 'results.json');
    writeJson(file, fixture.results.filter(row => row.id !== 'consumer-types'));
    writeJson(fixture.qualificationPath, { ...fixture.receipt, resultsSha256: hash(readFileSync(file)) });
    expect(() => verifyReleaseBundle(fixture)).toThrow('missing log: consumer-types');
  });
  it('rejects inconclusive performance even with a refreshed evidence hash', () => {
    const fixture = bundle();
    const file = path.join(fixture.logs, 'performance/qualification.json');
    writeJson(file, { ...fixture.performance, verdict: 'inconclusive' });
    writeJson(fixture.qualificationPath, { ...fixture.receipt, performanceSha256: hash(readFileSync(file)) });
    expect(() => verifyReleaseBundle(fixture)).toThrow('performance evidence mismatch');
  });
  it('derives execution statuses only after all commands and proofs pass, without changing the planning ledger', () => {
    const fixture = bundle();
    const ledger = { entries: fixture.ledger.entries.map(row => ({ ...row, status: 'pending' })) };
    const input = { ...fixture, logsDir: fixture.logs, ledger };
    expect(executedLedger(input).entries.every(row => row.status === 'passed')).toBe(true);
    expect(ledger.entries.every(row => row.status === 'pending')).toBe(true);
    expect(() => executedLedger({ ...input, results: [] })).toThrow('missing log');
    expect(() => executedLedger({ ...input, ledger: { entries: ledger.entries.map(row => ({ ...row, commands: [] })) } })).toThrow('empty execution contract');
  });
  it('does not accept a zero exit with an inconclusive or repeated verdict', () => {
    expect(LOG_RULES['bench-budget']('verdict pass\nexit 0')).toBeUndefined();
    for (const text of ['verdict inconclusive\nexit 0', 'verdict fail\nexit 0', 'verdict pass\nverdict pass', '']) {
      expect(LOG_RULES['bench-budget'](text)).toContain('exactly one verdict pass');
    }
  });
});

describe('release and full qualification profiles', () => {
  function updateResults(fixture, results) {
    const file = path.join(fixture.logs, 'results.json');
    writeJson(file, results);
    writeJson(fixture.qualificationPath, { ...fixture.receipt, resultsSha256: hash(readFileSync(file)) });
  }

  it('accepts exact archive checks without claiming performance or endurance evidence', () => {
    const fixture = bundle('release');
    const plan = verifyReleaseBundle(fixture);
    expect(plan.profile).toBe('release');
    expect(plan.packages).toHaveLength(6);
    expect(fixture.results.map(row => row.id)).toEqual(['dist-consumer', 'consumer-types', 'workspace-consumer']);
    expect(fixture.receipt).not.toHaveProperty('ledgerSha256');
    expect(fixture.receipt).not.toHaveProperty('performanceSha256');
  });

  for (const id of ['dist-consumer', 'consumer-types', 'workspace-consumer']) {
    it(`refuses a missing ${id} in a release profile`, () => {
      const fixture = bundle('release');
      updateResults(fixture, fixture.results.filter(row => row.id !== id));
      expect(() => verifyReleaseBundle(fixture)).toThrow(`missing log: ${id}`);
    });
    it(`refuses a failed ${id} in a release profile`, () => {
      const fixture = bundle('release');
      updateResults(fixture, fixture.results.map(row => row.id === id ? { ...row, exitCode: 1 } : row));
      expect(() => verifyReleaseBundle(fixture)).toThrow(`command failed: ${id}`);
    });
    it(`refuses a stale or altered ${id} in a release profile`, () => {
      const fixture = bundle('release');
      updateResults(fixture, fixture.results.map(row => row.id === id ? { ...row, sourceSha: 'd'.repeat(40) } : row));
      expect(() => verifyReleaseBundle(fixture)).toThrow(`stale log: ${id}`);
      updateResults(fixture, fixture.results);
      appendFileSync(path.join(fixture.logs, `${id}.log`), 'changed');
      expect(() => verifyReleaseBundle(fixture)).toThrow(`log changed: ${id}`);
    });
  }

  it('refuses duplicate commands and a workspace run that packed new archives', () => {
    const fixture = bundle('release');
    updateResults(fixture, [...fixture.results, fixture.results[0]]);
    expect(() => verifyReleaseBundle(fixture)).toThrow('duplicate release command');
    const file = path.join(fixture.logs, 'workspace-consumer.log');
    writeFileSync(file, 'workspace-consumer: archives packed from the build on disk');
    updateResults(fixture, fixture.results.map(row => row.id === 'workspace-consumer' ? { ...row, logSha256: hash(readFileSync(file)) } : row));
    expect(() => verifyReleaseBundle(fixture)).toThrow('workspace consumer did not install candidate archives');
  });

  it('refuses archives changed after release-profile qualification and recorded receipts', () => {
    const fixture = bundle('release');
    writeJson(fixture.qualificationPath, { ...fixture.receipt, mode: 'recorded' });
    expect(() => verifyReleaseBundle(fixture)).toThrow('identity mismatch');
    writeJson(fixture.qualificationPath, fixture.receipt);
    appendFileSync(path.join(fixture.dir, fixture.candidate.packages[0].file), 'changed');
    expect(() => verifyReleaseBundle(fixture)).toThrow('archive changed');
  });

  it('refuses unknown profiles, old receipts with a profile, and relabelled release evidence', () => {
    const fixture = bundle('release');
    for (const override of [{ profile: 'fast' }, { profile: undefined }, { schemaVersion: 1 }]) {
      writeJson(fixture.qualificationPath, { ...fixture.receipt, ...override });
      expect(() => verifyReleaseBundle(fixture)).toThrow('identity mismatch');
    }
    writeJson(fixture.qualificationPath, { ...fixture.receipt, performanceSha256: 'invented' });
    expect(() => verifyReleaseBundle(fixture)).toThrow('cannot claim full qualification evidence');
    writeJson(fixture.qualificationPath, { ...fixture.receipt, profile: 'full' });
    expect(() => verifyReleaseBundle(fixture)).toThrow();
  });

  it('keeps the complete performance contract for version 2 full receipts', () => {
    const fixture = bundle('full');
    expect(verifyReleaseBundle(fixture).profile).toBe('full');
    const file = path.join(fixture.logs, 'performance/qualification.json');
    writeJson(file, { ...fixture.performance, verdict: 'inconclusive' });
    writeJson(fixture.qualificationPath, { ...fixture.receipt, performanceSha256: hash(readFileSync(file)) });
    expect(() => verifyReleaseBundle(fixture)).toThrow('performance evidence mismatch');
  });

  it('rejects invalid CLI profiles and release measurements before starting commands', () => {
    for (const args of [['--profile', 'fast'], ['--profile'], ['--profile', 'release', '--measure']]) {
      const ran = spawnSync(process.execPath, ['scripts/ci/qualify.mjs', '--candidate', '/missing.json', '--logs', '/missing', '--run', ...args], { cwd: root, encoding: 'utf8' });
      expect(ran.status, ran.stdout + ran.stderr).toBe(2);
      expect(ran.stderr).toContain('usage:');
    }
  });
});

describe('npm publication plan without network calls', () => {
  const one = { name: '@test/one', version: '1.0.0', integrity: 'sha512-one' };
  const two = { name: '@test/two', version: '2.0.0', integrity: 'sha512-two' };
  it('orders dependencies first and rejects cycles and stale dependency ranges', () => {
    const manifests = new Map([[one.name, {}], [two.name, { dependencies: { [one.name]: one.version } }]]);
    expect(publicationOrder([two, one], manifests)).toEqual([one, two]);
    manifests.set(one.name, { dependencies: { [two.name]: two.version } });
    expect(() => publicationOrder([one, two], manifests)).toThrow('cycle');
    manifests.set(one.name, {}); manifests.set(two.name, { dependencies: { [one.name]: '0.9.0' } });
    expect(() => publicationOrder([one, two], manifests)).toThrow('dependency mismatch');
  });
  it('preflights all versions and sends the exact tgz path with provenance and scripts disabled', () => {
    const calls = [];
    const run = args => { calls.push(args); return args[0] === 'view' ? { status: 1, stdout: '', stderr: 'E404' } : { status: 0, stdout: '', stderr: '' }; };
    expect(publishPlan({ packages: [one, two] }, run, pkg => `/verified/${pkg.version}.tgz`)).toEqual(['@test/one@1.0.0', '@test/two@2.0.0']);
    expect(calls.map(args => args[0])).toEqual(['view', 'view', 'publish', 'publish']);
    expect(calls[2]).toEqual(['publish', '/verified/1.0.0.tgz', '--access', 'public', '--provenance', '--ignore-scripts', '--tag', 'latest']);
  });
  it('never publishes after a network error or conflicting already-published bytes', () => {
    for (const response of [{ status: 1, stdout: '', stderr: 'ETIMEDOUT' }, { status: 0, stdout: '"sha512-different"', stderr: '' }]) {
      const calls = [];
      expect(() => publishPlan({ packages: [one, two] }, args => { calls.push(args); return response; }, () => '/unused')).toThrow();
      expect(calls.some(args => args[0] === 'publish')).toBe(false);
    }
  });
  it('skips an already published version only when its integrity is identical', () => {
    const calls = [];
    expect(publishPlan({ packages: [one] }, args => { calls.push(args); return { status: 0, stdout: JSON.stringify(one.integrity), stderr: '' }; }, () => '/unused')).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});

describe('performance and documentation inputs', () => {
  it('a release bump updates the generated versions without editing the documentation', () => {
    const dir = temporary();
    const pkg = path.join(dir, 'packages/example');
    mkdirSync(pkg, { recursive: true });
    writeJson(path.join(pkg, 'package.json'), { name: '@test/example', version: '1.0.0' });
    expect(loadPackageVersions(dir)[0].version).toBe('1.0.0');
    writeJson(path.join(pkg, 'package.json'), { name: '@test/example', version: '2.0.0' });
    expect(loadPackageVersions(dir)[0].version).toBe('2.0.0');
  });
  it('requires full declared coverage and real build process samples', () => {
    const plan = { processes: 5, samples: 7 };
    const group = { sizes: [1000], shapes: ['flat'], profiles: ['full'], modes: ['open'] };
    const identity = { sourceSha: SHA, dirty: false, coreDistSha256: 'a'.repeat(64), lockfileSha256: 'b'.repeat(64) };
    const report = { environment: { sha: SHA, dirty: false }, provenance: { compiler: identity, harnessSha256: 'd'.repeat(64) },
      params: { processes: 5, samples: 7, buildGroups: '5x7; all sizes' }, cases: [{ shape: 'flat', profile: 'full', mode: 'open', size: 1000,
        checksum: 1, module: { sha256: 'e'.repeat(64) }, metrics: Object.fromEntries(['import', 'create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve', 'heapAfterGc', 'build'].map(name => [name, { processes: Array.from({ length: 5 }, () => Array.from({ length: 7 }, () => 100)) }])) }] };
    expect(() => assertMeasuredGroup(report, plan, group, identity)).not.toThrow();
    expect(() => assertMeasuredGroup({ ...report, cases: [] }, plan, group, identity)).toThrow('coverage');
    expect(() => assertMeasuredGroup({ ...report, environment: { sha: SHA, dirty: true } }, plan, group, identity)).toThrow('provenance');
    report.cases[0].metrics.build.processes = [[100, 100, 100, 100, 100, 100, 100]];
    expect(() => assertMeasuredGroup(report, plan, group, identity)).toThrow('invalid samples: build');
  });
  it('strict budget exits nonzero for an inconclusive report', () => {
    const dir = temporary();
    const metric = { processes: [60, 80, 100, 120, 140].map(value => Array.from({ length: 7 }, () => value)) };
    const report = { environment: { node: process.version, typescript: '5.9.3', cpu: 'test', flags: '[]' }, params: {}, cases: [{ shape: 'flat', profile: 'full', mode: 'open', size: 10, metrics: { create: metric } }] };
    const file = path.join(dir, 'report.json');
    writeJson(file, report);
    const args = ['scripts/ci/performance-budget.mjs', '--baseline', file, '--candidate', file];
    const informative = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
    const strict = spawnSync(process.execPath, [...args, '--strict'], { cwd: root, encoding: 'utf8' });
    expect(informative.status, informative.stderr).toBe(0);
    expect(strict.status, strict.stderr).toBe(2);
    expect(strict.stdout).toContain('verdict inconclusive');
  });
});
