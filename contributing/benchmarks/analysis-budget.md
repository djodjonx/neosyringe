# Analysis budget

The check fails when the native binding analyses the large project more than `factor` times slower than the classic one.
The check is `scripts/ci/analysis-budget.mjs`, the budget is `ANALYSIS_BUDGET` in `scripts/ci/lib/analysis-budget.mjs`.
It runs in `.github/workflows/benchmark.yml`: the jobs `Analysis measure` measure, the job `Analysis budget` gives the verdict.
The verdict job is not a required check and is not `continue-on-error`.

The check runs every night on `main` and by hand (`workflow_dispatch`), not on pull requests.
A slower analysis is seen the next morning, not on the pull request.
For a verdict before a merge, start the workflow with `workflow_dispatch` on the branch. That run gives a verdict only: it does not collect budget runs.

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

CI runs `node tests/bench/analysis-cost.mjs --json --no-golden`, which prints the two `generated-500` rows only: the budget reads no other row,
and the golden rows are most of the time of a process. The by-hand modes of `scripts/ci/analysis-budget.mjs` that run the bench do the same.
Without `--no-golden` (`pnpm bench:analysis`) the four rows are printed.

The bench bundles the bindings, the analyzer and the corpus helpers with esbuild into a temp directory, with `typescript` and `typescript-native`
external (`loadCompilers`). The CLI and the unit tests use the same loader. It needs no `pnpm build`.

## Budget

The budget is `native.analysisMs / classic.analysisMs` on `generated-500`, at most `factor`. CI compares the geometric mean of 80 such ratios
(see "When it fails").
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
These stored runs were made with the golden part in the same process. CI now measures without it. The paired measure of that option shows no clear
shift, and a small drop is not excluded (see "Why 16 x 5, without the golden part"). The factor and the runs stay.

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

## Where the noise comes from

Run 51093749301: the bench unchanged, 24 runners, 3 fresh bench processes each (24 x 3, 72 ratios). The ratio follows the CPU model of the runner.

| CPU | ratio (geometric mean) | runners |
|---|---|---|
| Xeon 6975P-C | 3.55 | 2 |
| EPYC 9V45 | 3.67 | 3 |
| Xeon 8573C | 4.09 | 2 |
| EPYC 9V74 | 4.17 | 7 |
| Xeon 8370C | 4.29 | 2 |
| EPYC 7763 | 4.54 | 8 |

- An EPYC 7763 is over 4.45 by itself: one job on it fails whatever the number of measures it takes.
- Between processes of one runner the ratio moves too: standard deviation 0.081 of its logarithm, from the classic time.

So one verdict takes several machines and several processes. Resampling those 72 ratios, with the planted slowdown "native x 1.2":

| machines x processes | compared value | false red | slowdown missed |
|---|---|---|---|
| 4 x 3 | geometric mean | 7.2 % | 0.7 % |
| 8 x 3 | geometric mean | 1.6 % | 0.02 % |
| 12 x 3 | geometric mean | 0.3 to 0.4 % | 0 % |
| 12 x 3 | median of all | 1.3 % | 0.3 % |

Hence several machines, several processes and the geometric mean. The first design (pull request #423) followed this table with the golden
part in each process. A process took 169 s, a machine job 7 to 10 minutes, and the CI queue of the repository filled up.

## Why 16 x 5, without the golden part

Run 51147585010: 12 runners on main `bdd241d1`. Each runner took 3 processes with the golden part (6 runs and a call count), 6 with one golden run
and 6 with golden configs parsed, not measured, interleaved. Ratio on `generated-500`:

| golden part | ratio (centre) | sd between processes (log) | wall per process | shift, paired by runner |
|---|---|---|---|---|
| 6 runs and a call count | 4.181 | 0.085 | 169 s | - |
| 1 run | 4.000 | 0.070 | 31 s | -4.4 % +- 1.5 % |
| golden configs parsed, not measured | 4.253 | 0.048 | 7 s | +1.7 % +- 1.3 % |

With golden configs parsed, not measured, the noise is nearly halved and a process is 24 times shorter than with 6 runs and a call count.
One golden run lowers the ratio: it would loosen the budget, so it was rejected.

That probe still parsed the golden configs first, so it did not measure the shipped option.
The shipped `--no-golden` was measured in run 51193367333: main `a20dd0f5`, 12 runners, paired.
The ratio is 4.124 with the golden part and 4.066 without it: shift -1.4 % +- 1.3 % (mean +- standard error).
The noise between processes is 0.087 against 0.054 (log sd).
There is no clear shift: the shift is about one standard error, and a small drop is not excluded.

Resampling this probe (golden configs parsed, not measured) for the designs that drop the golden part. A column is the share of EPYC 7763 runners in
the draw; the value is the false red. Every design misses the planted slowdown "native x 1.2" 0 % of the time.

| machines x processes | false red, 20 % | false red, 33 % | false red, 50 % |
|---|---|---|---|
| 12 x 6 | 0.01 % | 0.37 % | 4.1 % |
| 16 x 5 | 0 % | 0.09 % | 2.1 % |
| 20 x 5 | 0 % | 0.01 % | 1.1 % |

Hence 16 x 5. Limit: the value depends on the runners the pool gives. A draw with many EPYC 7763 raises it (the last column).

## When it fails

The 16 machines of the job `Analysis measure` each run the bench 5 times with `--no-golden`, in 5 fresh processes, and upload one report:
`node scripts/ci/analysis-budget.mjs --measure <1..16> --out <file>` writes `{ machine, index, measures }` (CPU model, index, 5 row sets).
The job `Analysis budget` downloads the reports and runs `--reports <dir>` on them. It runs even when a measure job failed.
It compares the geometric mean of the 80 ratios with `factor` and fails only when it is over (equality passes). Every ratio counts,
and the bench runs that many times every night and on each `workflow_dispatch`. The factor and the stored runs do not change.

Output: one line per machine, `machine <index> <model> ratio=<r,r,r,r,r> native=<ms,ms,ms,ms,ms> classic=<ms,ms,ms,ms,ms>`, then
`generated-500 native/classic ratio=<80 ratios> geomean=<value> median=<m> of 80 factor=4.45 diff=<value-factor>`.
`median` is printed for information.

A set of reports that is not complete and usable fails with its code and gives no verdict, never a verdict on fewer measures:

| Code | Cause |
|---|---|
| `ANALYSIS_MACHINE_MISSING` | fewer than 16 machines, or no report directory |
| `ANALYSIS_MACHINE_DUPLICATE` | two reports with the same index |
| `ANALYSIS_MEASURES_MISSING` | a report without exactly 5 measures |
| `ANALYSIS_REPORT_INVALID` | a file that is not JSON, not a report, or an index outside 1..16 |
| `ANALYSIS_ROW_MISSING` | a measure without the row of a binding for `generated-500` |
| `ANALYSIS_VALUE_INVALID` | an `analysisMs`, native or classic, that is not a finite number above 0 |
| `ANALYSIS_BUDGET_RUNS`, `ANALYSIS_BUDGET_INVALID`, `ANALYSIS_BUDGET_FACTOR` | a budget that is not sound |

By hand, one machine gives no verdict of CI: both forms below print `one machine is not the CI verdict`.

- `node scripts/ci/analysis-budget.mjs --report <rows.json>` checks the one ratio of the file against the factor (exit 0 or 1).
- `node scripts/ci/analysis-budget.mjs` runs the bench once and prints the ratio. It checks no budget (exit 0 if the measure can be read).
