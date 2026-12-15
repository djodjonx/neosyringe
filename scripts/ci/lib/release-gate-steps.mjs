import path from 'node:path';

/**
 * The five steps of `.github/workflows/release-gate.yml`, in order, for a run on this machine.
 * `out` replaces `$RUNNER_TEMP` of the workflow, so every file a step writes sits under it:
 *   `<out>/neosyringe-gate/candidate`  the packed candidate (step 3),
 *   `<out>/neosyringe-baselines`       the baseline worktrees (`NEOSYRINGE_BASELINES`, steps 4 and 5),
 *   `<out>/neosyringe-gate/out`        the gate output directory (step 5).
 * A step is `{ name, command, args, env?, cwd }`; `env` is added to the environment of the process. The steps run in `root`.
 * Besides the build outputs, `pnpm sync-readme` writes the ignored `packages/neosyringe/README.md`, and
 * `prepare-performance-baselines.mjs` adds worktrees to `.git/worktrees`: neither shows in `git status --porcelain`.
 */
export function gateSteps({ root, out }) {
  const gate = path.join(out, 'neosyringe-gate');
  const candidate = path.join(gate, 'candidate');
  const baselines = path.join(out, 'neosyringe-baselines');
  const env = { NEOSYRINGE_BASELINES: baselines };
  return [
    { name: 'Build', command: 'pnpm', args: ['build'], cwd: root },
    { name: 'Prepare package README from this revision', command: 'pnpm', args: ['sync-readme'], cwd: root },
    { name: 'Pack candidate once', command: 'node', args: ['scripts/ci/candidate.mjs', '--out', candidate], cwd: root },
    { name: 'Prepare pinned performance baselines', command: 'node', args: ['scripts/ci/prepare-performance-baselines.mjs', '--out', baselines], env, cwd: root },
    {
      name: 'Run the release gate',
      command: 'node',
      args: ['scripts/ci/qualify-performance.mjs', '--gate', '--candidate', path.join(candidate, 'candidate.json'), '--out', path.join(gate, 'out')],
      env,
      cwd: root,
    },
  ];
}

/** The gate output directory of a run: where `qualify-performance.mjs --gate --out` leaves its files. */
export function gateOutputOf(out) {
  return path.join(out, 'neosyringe-gate', 'out');
}
