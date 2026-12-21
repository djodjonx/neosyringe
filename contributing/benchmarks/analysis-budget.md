# Analysis budget

CI fails a pull request when the native binding analyses the large project more than `factor` times slower than the classic one.
The check is `scripts/ci/analysis-budget.mjs`, the budget is `ANALYSIS_BUDGET` in `scripts/ci/lib/analysis-budget.mjs`.
It runs in the job `Analysis budget` of `.github/workflows/benchmark.yml`. The job is not a required check and is not `continue-on-error`.

## What it measures

`node tests/bench/analysis-cost.mjs --json` (`pnpm bench:analysis`) prints one row per binding (`typescript-classic`, `typescript-native`)
and per project, with `binding`, `project`, `files`, `analysisMs`, `compilerCalls`, `sessionOpenMs`.
Each row is the median of 5 timed runs after 1 warm-up run. Every run opens a fresh program, because the analyzer keeps its snapshot per program.

- `golden`: the whole golden corpus (`tests/e2e/helpers/golden-corpus.ts`, one view per case). `files` is the sum of the root files of the cases,
  `analysisMs` and `sessionOpenMs` are the sums over the cases (one native process serves the corpus in a run).
- `generated-500`: one project of `REGISTRATIONS_LARGE` = 500 registrations (`tests/bench/lib/analysis-cost.mjs`). The budget reads this row by its exact name.
- `analysisMs`: `extractAll()` then `extractAllErrors()` of `new Analyzer(view, context)` on an open view, the path of `packages/core/tests/compiler/golden.ts`.
- `sessionOpenMs`: classic, `ts.createProgram` and the view. Native, the compiler process, the snapshot and the view.
- `compilerCalls`: every method call on `view.syntax` and `view.semantics`, counted by `tests/bench/lib/counting-view.mjs` in a run of its own.
  Nothing under `packages/*/src` imports the wrapper. On a project with no default library both bindings give the same count; with the library
  the native count is higher by a constant (the two compilers ship different library files).

The bench bundles the bindings, the analyzer and the corpus helpers with esbuild into a temp directory, with `typescript` and `typescript-native`
external (`loadCompilers`). The CLI and the unit tests use the same loader. It needs no `pnpm build`.

## Budget

The budget is `native.analysisMs / classic.analysisMs` on `generated-500`, at most `factor`.
`factor` is the max ratio of the runs below, rounded to hundredths then UP to 0.05 (2.10 stays 2.10, 2.101 becomes 2.15).
It is derived from the stored runs: a test refuses a factor the runs do not give, and a budget with fewer than eight runs fails.
Do not raise it. A change that lowers the ratio records new runs here and in the constant, with a lower factor.

How the runs were collected: the job ran in report-only form (`--report-only` prints `ANALYSIS_RUN {runId, nativeMs, classicMs, ratio}`
and checks nothing), then ran seven more times with `gh run rerun --job <id>` (never `gh workflow run`, never a local run).
The runs and the factor were written, and `--report-only` removed, in the same pull request. A factor above 5 is not accepted.

## Runs

Eight runs of the job `Analysis budget` on pull request #365, all attempts of the workflow run 50647899152 (`Benchmark`, head `aa86eeeb`, on main `f662a2a8`
with the three rounds of grouped port reads), made with `gh run rerun --job <id>`. The `ANALYSIS_RUN` line of each job log prints the shared workflow run id,
so the stored `runId` is the id of the job of each attempt (the `<id>` of `gh run rerun --job`). The numbers are copied from that line, not rounded by hand.
The runs measured before the grouped reads (ratio 8.4 to 12.9) and after the first two rounds (4.4 to 9.0) were discarded.

| Run id (job) | attempt | native ms | classic ms | ratio |
|---|---|---|---|---|
| 156282557484 | 1 | 645.781 | 146.546 | 4.4067 |
| 156283856993 | 2 | 523.766 | 133.827 | 3.9138 |
| 156285198612 | 3 | 440.368 | 113.996 | 3.8631 |
| 156286356506 | 4 | 348.712 | 83.67 | 4.1678 |
| 156287340039 | 5 | 465.144 | 130.702 | 3.5589 |
| 156288457503 | 6 | 342.631 | 99.951 | 3.428 |
| 156289473621 | 7 | 513.278 | 127.636 | 4.0215 |
| 156290689071 | 8 | 606.646 | 157.009 | 3.8638 |

`factor` = max ratio 4.4067, rounded to hundredths (4.41) then UP to 0.05 = **4.45**. The factor is a cap on today's cost, not a goal: lower it when the ratio drops.

## When it fails

The job prints one `ANALYSIS_RUN {runId, nativeMs, classicMs, ratio}` line per measure, then the line
`generated-500 native/classic ratio=<x1>,<x2>,... median=<m> of <n> factor=<y> diff=<m-y>`.
A first measure over the factor is measured again, up to 3 more times (4 measures at most). After each measure the job stops as soon as the median
of the ratios so far is within the factor (early stop), and it fails only when the median is over the factor after the last measure.
The median is the middle ratio, or the mean of the two middle ratios for an even count. The factor and the stored runs do not change.
`--report <file>` is one measure: the median of 1 is its ratio.
Why: sixteen runs of the job gave ratios from 3.53 to 4.94 on the same code, against a factor of 4.45. The verdict was noise of the runner, not a regression:
one measure over the factor failed a pull request that had not changed the cost.
`ANALYSIS_ROW_MISSING`, `ANALYSIS_VALUE_INVALID` and `ANALYSIS_REPORT_INVALID` name a row or a value of the report that cannot be read
(a missing row, a classic `analysisMs` of 0, a value that is not finite). `ANALYSIS_BUDGET_RUNS` and `ANALYSIS_BUDGET_FACTOR` name a budget that is not sound.
