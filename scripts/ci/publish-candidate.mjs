#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceShaOf } from './lib/candidate.mjs';
import { publishPlan, verifyReleaseBundle } from './lib/release-bundle.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function option(name) {
  const at = process.argv.indexOf(name);
  if (at < 0 || !process.argv[at + 1]) throw new Error(`missing ${name}`);
  return process.argv[at + 1];
}
let scratch;
try {
  const sourceSha = option('--source');
  if (sourceShaOf(root) !== sourceSha) throw new Error('publication checkout is not the qualified revision');
  const plan = verifyReleaseBundle({ candidatePath: option('--candidate'), qualificationPath: option('--qualification'), root, sourceSha });
  console.log(JSON.stringify({ sourceSha, artifactSet: plan.artifactSet, profile: plan.profile, packages: plan.packages.map(({ name, version, integrity }) => ({ name, version, integrity })) }, null, 2));
  if (process.argv.includes('--publish')) {
    if (!process.argv.includes('--provenance')) throw new Error('publication requires --provenance');
    scratch = mkdtempSync(path.join(tmpdir(), 'neosyringe-publish-'));
    const paths = new Map();
    // Snapshot the verified bytes. No build, lifecycle script or second packaging operation occurs.
    plan.packages.forEach((pkg, index) => {
      const file = path.join(scratch, `${index}.tgz`);
      writeFileSync(file, pkg.bytes);
      paths.set(pkg.name, file);
    });
    const run = args => {
      const result = spawnSync('npm', args, { cwd: scratch, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      if (result.error) throw result.error;
      return result;
    };
    const tag = process.argv.includes('--tag') ? option('--tag') : 'latest';
    const published = publishPlan(plan, run, pkg => paths.get(pkg.name), tag);
    console.log(`published: ${published.join(', ') || 'all identical versions already present'}`);
  } else console.log('verified; publication not requested');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
}
