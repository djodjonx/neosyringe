# Qualify and publish the same archives

The release pipeline starts after CI succeeds on the same source revision. It builds that clean revision, packs its six public packages once, checks those exact archives, and uploads them with the evidence. The npm job downloads that bundle and verifies it before publishing the same bytes. It does not build or pack again. A retry skips an existing npm version only when its integrity equals the qualified archive; a conflicting version stops the whole preflight before the first publication.

## Verification levels

| When | Checks |
|---|---|
| Every PR and push to main | Existing CI: lint, unsafe types, typecheck, unit coverage, E2E, consumer types, distribution and workflow validation. |
| Every release, after successful source CI | `--profile release`: ESM/CJS and bundler consumers, positive/negative consumer types, and the workspace consumer using the exact candidate archives. Archive integrity, package metadata, versions and dependency order are checked before publication. |
| Once per minor release, and before a new performance claim | Explicit `--profile full --run --measure`: all source checks, the 64-case performance plan, 10,000 scope cycles and 1,000 watch edits. |

The release profile does not certify performance or endurance. Its receipt names `profile: "release"`; the full campaign names `profile: "full"`. A release receipt cannot satisfy the full contract. The full campaign is a deliberate engineering check, not an automatic gate on every publication. Historical version 1 receipts still require the complete campaign.

## Prepare a candidate locally

Use an isolated worktree. Finish the version changes and migration notes, review and commit the result before preparing the candidate. Then run `pnpm sync-readme` to generate the ignored package README from that revision. The commit must contain the final source, lockfile and package metadata; `candidate.mjs` refuses a dirty checkout or a stale package README.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm sync-readme
node scripts/ci/candidate.mjs --out /tmp/neosyringe-release/candidate
node scripts/ci/qualify.mjs \
  --candidate /tmp/neosyringe-release/candidate/candidate.json \
  --logs /tmp/neosyringe-release/qualification --profile release --run
```

Locally, confirm that the candidate revision passed CI before using the release profile. The CLI checks the archives; it does not query GitHub for CI results. In the release workflow, the successful CI push is a mandatory prerequisite.

## Run the full campaign explicitly

**Actions → Full qualification** runs every Sunday on the default branch, and on demand with **Run workflow** on the intended branch or tag. It checks out that exact revision and cuts the campaign: one job per slice of `scripts/ci/weekly-matrix-plan.json` for the performance bench, one job `campaign` for the rest of the full profile (`--skip bench-budget`), and a `report` job that reads both. Each job uploads its diagnostics (`weekly-slice-<id>`, `weekly-campaign`). It has read-only repository permissions and no publication step, and a red run blocks no release. See "Weekly full matrix" in [the dossier](./qualification.md).

Or, after preparing a local candidate as above:

```sh
node scripts/ci/prepare-performance-baselines.mjs --out /tmp/neosyringe-baselines
NEOSYRINGE_BASELINES=/tmp/neosyringe-baselines node scripts/ci/qualify.mjs \
  --candidate /tmp/neosyringe-release/candidate/candidate.json \
  --ledger contributing/release/qualification-ledger.json \
  --logs /tmp/neosyringe-release/full-qualification --profile full --run --measure
```

`prepare-performance-baselines.mjs` checks out the exact commits pinned in `scripts/ci/performance-plan.json`, fetches a pinned commit if absent, installs its lockfile and builds it. The baseline worktrees remain available for inspection; remove them with `git worktree remove` when no longer needed. No source dist is swapped between checkouts.

The tracked ledger is a planning document for the full profile. In `--run` mode, that profile derives an executed ledger from this invocation: every mandatory command must pass, every referenced proof must exist and be covered by a command, and every required topic must have evidence. It writes that executed ledger beside the logs without changing the planning document. `--accept-recorded` remains available for inspecting historical evidence, but it cannot produce an executable publication receipt.

Omitting `--profile` keeps the historical `full` behavior. A full run without `--measure` cannot pass: the mandatory performance and soak commands would be missing. The complete campaign may take hours and should run without competing work. Shared CI runners can legitimately give an inconclusive result. Use a controlled runner to investigate such results; do not turn them into successes.

## Full qualification run 49032332363

The full profile is optional evidence. It is not a release gate. The `Release gate` is the gate: the maintainer runs `pnpm release:gate` by hand and its report decides (see the release checklist below). The `Release` workflow runs the `release` profile (`.github/workflows/release.yml:121`): no performance, no endurance. The full profile is run once per minor release, and the run is cited in [the dossier](./qualification.md).

Run `49032332363` (`main@8c988f1`) ended in `failure`:

- `bench-budget` exited 1 with 49 failing rows against `ba192b4`. They are not accepted. They are open in #241 (`destroy`), #242 (`warm-resolve`) and #243 (`import`, `build`, `heapAfterGc`). The groups of sizes 1000 and 5000 were not measured. Since 2026-12-14 the `import` fails of profile `minimal` at size 10 are a residual limit capped at 1.20, and no other fail is accepted ([the dossier](./qualification.md)).
- The full profile refused the empty `proof` of `unit` and `e2e`: `REFUSED: MISSING_EVIDENCE: empty execution contract: unit` (#244). No `ledger.json` was written.

The numbers and the three kept files (`contributing/benchmarks/data/full-qualification-8c988f1/results.json`, `contributing/benchmarks/data/full-qualification-8c988f1/bench-budget.log`, `contributing/benchmarks/data/full-qualification-8c988f1/performance/historical-small/budget.log`) are in [the dossier](./qualification.md).

## Performance contract

The plan preserves the references of the previous campaign:

| Cases | Pinned reference |
|---|---|
| 10 and 100 services, all five shapes and four profile/mode combinations | `ba192b457f0efa13149cc7f64a647c7d9b5c86b3` |
| 1000 services, all five shapes and four combinations | `09f992cf4a9bcf38c04ce1e015f75ac31f988fd8` |
| 5000 services, flat, four combinations | `09f992cf4a9bcf38c04ce1e015f75ac31f988fd8` |

The historical base does not establish a large-graph baseline for every case, so those groups explicitly use the same intermediate reference as the recorded campaign. They are not described as a comparison against `ba192b4`.

Each pair uses the current measurement harness and the same TypeScript, Node, machine, matrix and locked batch sizes. It records the source and harness revisions, dirty flags, lockfile/build hashes, generated module hash and raw samples. The selected compiler modules must actually resolve inside the selected core distribution. The archives must match the candidate build before measurement.

The runner calibrates both variants, takes the union of their batch sizes and measures them sequentially. It requires five process groups and seven samples, including builds at 1000 and 5000. No large build is silently exempted. `--strict` rejects both failing and inconclusive budgets. The qualification also validates complete case coverage and all required metrics. Existing informative comparisons keep their original behavior without `--strict`.

The previously recorded regressions are not declared fixed by changing the publication policy. The full profile must measure them again and fails if they remain outside the unchanged budget. Passing the release profile makes no claim about those regressions.

## Verify without publishing

```sh
node scripts/ci/publish-candidate.mjs \
  --candidate /tmp/neosyringe-release/candidate/candidate.json \
  --qualification /tmp/neosyringe-release/qualification/qualification.json \
  --source <qualified-40-character-source-sha>
```

This command only verifies the local bundle and prints its profile and publication order. The release workflow adds the explicit publication and provenance flags when it is authorized to publish. The verifier checks the source, complete package set, archive bytes, metadata, dependencies and all required command logs. Full receipts additionally require the executed ledger and performance reports. It snapshots the verified archive bytes before passing their paths to npm with lifecycle scripts disabled.

The evidence format is an integrity contract inside the trusted workflow, not a cryptographic attestation of an arbitrary third-party run. A person who controls all files can forge a bundle. The CI upload/download boundary and the trusted job producing the bundle remain part of the trust model. npm provenance is additional evidence, not a substitute for verifying the bundle.

## Release checklist

A release needs, on the released commit:

1. The report of a local `Release gate` run. The maintainer runs `pnpm release:gate` on the head commit of the release pull request, before merging it, on a machine with nothing else running. The report `release-gate-report.md` says `verdict pass`. Its body is posted as a comment on the release pull request (`gh pr comment <n> --body-file <report>`). The released commit has the same tree as the report: `git rev-parse <released sha>^{tree}` equals its `Tree` line. A report with another tree, or another verdict, blocks the release. The `Release gate` workflow (`.github/workflows/release-gate.yml`) is informative: a run of it does not decide a release.
2. The `Release` workflow, as above.

The gate measures a case again, up to 3 re-measures, when one of its gating rows is `inconclusive`. A row still `inconclusive` after the 3rd re-measure fails the gate, a `fail` row is never re-measured, and no budget is lowered ([the rule](./qualification.md)). The report of `pnpm release:gate` is the only performance evidence a release requires. Its rows are listed in [the dossier](./qualification.md). The full qualification alerts and does not block a release.
