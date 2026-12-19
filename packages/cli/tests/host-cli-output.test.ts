import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROJECTS, REPO, capture, doctorEnvironment, stored, type Captured, type ProjectName } from './helpers/hostOutput';

// Acceptance line -> test (`describe::test`):
// A6 host cli output::each CLI command prints its stored stdout, stderr and exit code
//
// The stored files are `fixtures/host-output/expected/<project>.<command>.{stdout,stderr,exit}`. They were written by this
// test on the base, before `run` and `probeMarkerBuild` were split (`HOST_OUTPUT_UPDATE=1 pnpm exec vitest run
// tests/host-cli-output.test.ts`). Normalization (the repository path, every version) is in helpers/hostOutput.ts.
// Three projects, each started in its own directory: the golden corpus (many errors), a project with one error, a clean one.
// `doctor` reads no application: it runs in two temporary environments instead, `ok` and `broken` (helpers/hostOutput.ts).

const EXPECTED = path.join(REPO, 'packages/cli/tests/fixtures/host-output/expected');
const UPDATE = process.env.HOST_OUTPUT_UPDATE === '1';
const SLOW = 300_000;

const MANIFEST = ['--tokens-manifest', 'host-output-tokens.json'];
const COMMANDS: Record<string, string[] | ((project: ProjectName) => string[])> = {
  check: [],
  'check-json': ['--json'],
  mermaid: ['--mermaid'],
  graph: ['--graph'],
  'retention-report': ['--retention-report'],
  'tokens-manifest-alone': MANIFEST,
  'tokens-manifest-with-version': [...MANIFEST, '--contract-version', 'contract-seven'],
  'contract-version-alone': ['--contract-version', 'contract-seven'],
  explain: (project) => ['--explain', project === 'corpus' ? 'Greeter' : 'Service'],
};
const DOCTORS: Record<string, string[]> = { doctor: ['doctor'], 'doctor-json': ['doctor', '--json'] };

function check(label: string, base: string, actual: Captured): void {
  if (UPDATE) {
    mkdirSync(EXPECTED, { recursive: true });
    writeFileSync(`${base}.stdout`, actual.stdout);
    writeFileSync(`${base}.stderr`, actual.stderr);
    writeFileSync(`${base}.exit`, `${actual.exitCode}\n`);
    return;
  }
  expect.soft(actual.stdout, `${label}: stdout`).toBe(stored(`${base}.stdout`));
  expect.soft(actual.stderr, `${label}: stderr`).toBe(stored(`${base}.stderr`));
  expect.soft(`${actual.exitCode}\n`, `${label}: exit code`).toBe(stored(`${base}.exit`));
}

describe('host cli output', () => {
  it('each CLI command prints its stored stdout, stderr and exit code', { timeout: SLOW }, async () => {
    for (const project of Object.keys(PROJECTS) as ProjectName[]) {
      for (const [name, command] of Object.entries(COMMANDS)) {
        const argv = typeof command === 'function' ? command(project) : command;
        check(`${project} ${name}`, path.join(EXPECTED, `${project}.${name}`), await capture(PROJECTS[project], argv));
      }
    }
    for (const kind of ['ok', 'broken'] as const) {
      const directory = doctorEnvironment(kind);
      try {
        for (const [name, argv] of Object.entries(DOCTORS)) {
          check(`doctor-${kind} ${name}`, path.join(EXPECTED, `doctor-${kind}.${name}`), await capture(directory, argv));
        }
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });
});
