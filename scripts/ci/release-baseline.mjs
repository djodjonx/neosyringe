#!/usr/bin/env node
// Prints `tag=` and `sha=` of the highest stable core release of `origin`, the format of $GITHUB_OUTPUT. It reads the tags
// of the remote: a checkout of depth 1 has none. `sha` is the commit, also behind an annotated tag.
import { spawnSync } from 'node:child_process';

const listed = spawnSync('git', ['ls-remote', '--tags', 'origin'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (listed.error) throw listed.error;
if (listed.status !== 0) {
  process.stderr.write(listed.stderr);
  process.exit(1);
}
const releases = new Map();
for (const line of listed.stdout.split('\n')) {
  // Only `X.Y.Z` ends the name: a prerelease does not match. `^{}` is the commit an annotated tag points at.
  const match = /^([a-f0-9]{40})\trefs\/tags\/(neosyringe-core-v(\d+)\.(\d+)\.(\d+))(\^\{\})?$/.exec(line);
  if (!match) continue;
  const [, sha, tag, major, minor, patch, peeled] = match;
  if (peeled || !releases.has(tag)) releases.set(tag, { tag, sha, version: [Number(major), Number(minor), Number(patch)] });
}
const bySemver = (a, b) => a.version[0] - b.version[0] || a.version[1] - b.version[1] || a.version[2] - b.version[2];
const latest = [...releases.values()].sort(bySemver).at(-1);
if (!latest) {
  console.error('no stable neosyringe-core release tag on origin');
  process.exit(1);
}
process.stdout.write(`tag=${latest.tag}\nsha=${latest.sha}\n`);
