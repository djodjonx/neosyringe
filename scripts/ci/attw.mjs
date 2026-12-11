// scripts/ci/attw.mjs
// Runs the pinned `@arethetypeswrong/cli` (root devDependencies) on the packed archive of core, ui, plugin, runtime
// and lsp, in the four modes attw checks (node10, node16 CJS, node16 ESM, bundler), and exits 1 on any problem.
// There is no ignore rule and no profile: every problem attw reports counts.
//
//   node scripts/ci/attw.mjs                packs the five packages from the build on disk (does not build), then checks them
//   node scripts/ci/attw.mjs a.tgz b.tgz    checks these archives and packs nothing
//
// One line per problem: `PROBLEM <package> <entrypoint> <mode> <kind>`; one line `ok <package>` per clean archive.
import crossSpawn from 'cross-spawn';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packOnce } from './lib/candidate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** The folders of `packages/` whose archive is checked. The CLI has no `exports`, it is not checked. */
const PACKAGES = ['core', 'ui', 'unplugin', 'neosyringe', 'lsp'];
const attw = path.join(root, 'node_modules/.bin/attw');

class AttwError extends Error {}

/** The problems attw reports for `archive`, as `{ name, problems }`. A run that gives no analysis is a failure. */
function analyse(archive) {
  const ran = crossSpawn.sync(attw, [archive, '--format', 'json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const text = ran.stdout ?? '';
  let report;
  try {
    report = JSON.parse(text);
  } catch {
    throw new AttwError(`no JSON from attw for ${archive} (status ${ran.status})\n${text}\n${ran.stderr ?? ''}`);
  }
  const analysis = report?.analysis;
  if (analysis === undefined || typeof analysis.packageName !== 'string') {
    throw new AttwError(`attw gave no analysis for ${archive}\n${text}\n${ran.stderr ?? ''}`);
  }
  return { name: analysis.packageName, problems: analysis.problems ?? [] };
}

let scratch;
let failure;
try {
  let archives = process.argv.slice(2);
  if (archives.length === 0) {
    scratch = mkdtempSync(path.join(tmpdir(), 'attw-'));
    archives = PACKAGES.map((name) => packOnce(path.join(root, 'packages', name), scratch).tarball);
  }
  let problems = 0;
  for (const archive of archives) {
    const result = analyse(path.resolve(archive));
    for (const problem of result.problems) {
      problems += 1;
      process.stdout.write(`PROBLEM ${result.name} ${problem.entrypoint ?? '.'} ${problem.resolutionKind ?? 'any'} ${problem.kind}\n`);
    }
    if (result.problems.length === 0) process.stdout.write(`ok ${result.name}\n`);
  }
  if (problems > 0) failure = `${problems} problem${problems === 1 ? '' : 's'} in ${archives.length} archives`;
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
} finally {
  if (scratch !== undefined) rmSync(scratch, { recursive: true, force: true });
}
if (failure !== undefined) {
  process.stderr.write(`attw: ${failure}\n`);
  process.exitCode = 1;
}
