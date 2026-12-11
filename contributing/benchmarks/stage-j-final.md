# Stage J final campaign

This page records the stage J measures. A number on this page is copied from a file under `contributing/benchmarks/data/stage-j/`. A ratio and a noise figure are the cells `scripts/ci/performance-budget.mjs` already printed with three decimal digits (`scripts/ci/performance-budget.mjs:79`). A median copied from a JSON `median` field is printed with `JSON.stringify`, which is the number stored in that field. The budget rule is unchanged: fail when the ratio is above 1.1 and the absolute delta is above the noise, inconclusive when the noise is above one tenth of the baseline median, otherwise pass (`scripts/ci/lib/performance-budget.mjs:20-26`). The noise is twice the sum of the two median absolute deviations. Build at size 1000 and at size 5000 is `exempt`: those sizes keep one group of 7 parent compiles (`scripts/ci/performance-budget.mjs:59-66`, `scripts/ci/lib/performance-budget.mjs:64-66`). The summary line is `verdict pass`, `verdict fail` or `verdict inconclusive`, and the process exits 1 only on fail (`scripts/ci/performance-budget.mjs:87-88`).

Import time is nanoseconds: the worker stores `(performance.now() - started) * 1e6` (`tests/bench/runtime-worker.mjs:18`). Build time is milliseconds: the parent stores `performance.now() - started` (`tests/bench/runtime-cost.mjs:828-830`).

## Machine, dates and load

The final campaign log is `contributing/benchmarks/data/stage-j/final/log`. It starts at `2026-11-30 01:03:45` with 1-minute load `2.31`, 5-minute `8.70`, 15-minute `10.87`, and it ends at `2026-11-30 02:21:08` with `2.25`, `1.98`, `2.04`. After `cal-cand-s10` the 1-minute load is `31.39`. The log then waits until `2026-11-30 01:10:46`, 1-minute load `3.15`, before `rt-ba192b4-s10`.

The runtime reports name the machine. From `contributing/benchmarks/data/stage-j/final/rt-cand-s10.json`: Node `v22.23.2`, TypeScript `5.9.3`, CPU `Apple M4 Max`, 16 cores, memory `68719476736` bytes, OS `Darwin 27.2.0 darwin`, `dirty` false, `sha` `c6bc9a59e5ff35145badb752271ba5ede4d0ef5f`. `flags` is the string `["--expose-gc"]`. `timerResolutionNs` is 83.00000000005525. That `sha` is `git rev-parse HEAD` of the tree that ran the script (`tests/bench/runtime-cost.mjs:979`). It is the same on the `ba192b4` and `09f992c` reports of this campaign: the file name and the log step name the dist, and the bench loads `Analyzer` and `Generator` from the built core package (`tests/bench/runtime-cost.mjs:24-26`). The shell that pointed each step at a dist is not in this data folder. The log records the step name, the exit and the load. It does not record the argv.

`contributing/benchmarks/data/stage-j/part1-log.txt` is an earlier start on `2026-11-29 18:34:34`, Node `v22.23.2`, CPU `Apple M4 Max`, head `921eb38`. It is context. It is not the final campaign.

`contributing/benchmarks/data/stage-j/s5000/log` is the earlier campaign, `2026-11-29 21:23:10` through `2026-11-30 00:23:14`, on tree `09ae7ae6e8293508a1df5ac3ab23ae811426abcd` (`contributing/benchmarks/data/stage-j/s5000/rt-cand-s5000.json`). Its exits for size 10, size 100, the pilot and `compile-1000-da6641b` are that earlier run. The final campaign replaces them. This page uses that log for size 5000 and for the earlier size-1000 budget only.

## Commands the reports come from

- Calibrate: `NEOSYRINGE_BENCH_CALIBRATE_ONLY=1` (`tests/bench/runtime-cost.mjs:46`). Each `cal-*.out` prints `calibrate-only`.
- Union of the batch sizes: `node tests/bench/union-k.mjs` (`tests/bench/union-k.mjs:2`). The log step is `union-k`, exit 0 at sizes 10, 100, 1000 and 5000. A locked k is `NEOSYRINGE_BENCH_K_FROM` (`tests/bench/runtime-cost.mjs:775`, `tests/bench/runtime-cost.mjs:929`).
- Measure: `node tests/bench/runtime-cost.mjs`. The final size-10 report uses sizes `[10]`, shapes `flat`, `chain`, `diamond`, `multi`, `parent`, profiles `full` and `minimal`, modes `open` and `closed`, 5 processes, 7 samples, `resolveCount` 100000, `resolveBatches` 7, `sampleMinimumNs` 1000000, `caseOrder` `process-outer, reverse-odd`, `buildGroups` `5x7; size>=1000 is 1x7`, `multiResolveCount` `max(256, floor(50000 / size))`.
- Budget: `node scripts/ci/performance-budget.mjs --baseline <report> --candidate <report>` (`scripts/ci/performance-budget.mjs:7`).

The size-5000 reports use shapes `["flat"]` and sizes `[5000]` (`contributing/benchmarks/data/stage-j/s5000/rt-cand-s5000.json`).

## Size 10

Against `ba192b4`. File `contributing/benchmarks/data/stage-j/final/budget-ba192b4-s10.txt`. 180 data rows: pass 165, fail 0, inconclusive 15, exempt 0. The last line is `verdict inconclusive`. Every fail row and every inconclusive row, cells copied from that file:

| shape | profile | mode | size | metric | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flat | full | open | 10 | build | 70.03050000000007 | 73.84724999999992 | 1.055 | 7.915 | inconclusive |
| flat | full | closed | 10 | warm-resolve | 33.22375000000008 | 32.041249999999906 | 0.964 | 6.312 | inconclusive |
| flat | minimal | closed | 10 | warm-resolve | 33.47583999999998 | 30.56291999999999 | 0.913 | 7.631 | inconclusive |
| chain | full | closed | 10 | import | 515250 | 474750.00000000023 | 0.921 | 68500.000 | inconclusive |
| chain | full | closed | 10 | warm-resolve | 35.86083000000002 | 30.9225 | 0.862 | 5.102 | inconclusive |
| chain | minimal | closed | 10 | warm-resolve | 31.34124999999997 | 30.215420000000037 | 0.964 | 5.068 | inconclusive |
| diamond | full | closed | 10 | warm-resolve | 33.85125000000002 | 31.613749999999925 | 0.934 | 4.452 | inconclusive |
| diamond | minimal | closed | 10 | warm-resolve | 34.131670000000014 | 29.777500000000003 | 0.872 | 5.714 | inconclusive |
| multi | full | open | 10 | import | 473125.00000000134 | 450915.9999999994 | 0.953 | 64000.000 | inconclusive |
| multi | full | closed | 10 | warm-resolve | 10.820166 | 10.34129200000001 | 0.956 | 1.570 | inconclusive |
| multi | minimal | open | 10 | warm-resolve | 7.345291999999986 | 7.489249999999998 | 1.020 | 1.789 | inconclusive |
| multi | minimal | closed | 10 | import | 421915.99999999953 | 459332.9999999991 | 1.089 | 55914.000 | inconclusive |
| multi | minimal | closed | 10 | create | 224.6554199999997 | 144.21667000000014 | 0.642 | 22.535 | inconclusive |
| multi | minimal | closed | 10 | warm-resolve | 8.590874999999997 | 7.7996669999999995 | 0.908 | 0.912 | inconclusive |
| parent | full | closed | 10 | warm-resolve | 36.435829999999996 | 35.227080000000086 | 0.967 | 3.682 | inconclusive |

Against `09f992c`. File `contributing/benchmarks/data/stage-j/final/budget-09f992c-s10.txt`. 180 data rows: pass 170, fail 0, inconclusive 10, exempt 0. The last line is `verdict inconclusive`. Every fail row and every inconclusive row, cells copied from that file:

| shape | profile | mode | size | metric | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flat | full | closed | 10 | warm-resolve | 32.00541999999999 | 32.041249999999906 | 1.001 | 6.218 | inconclusive |
| flat | minimal | closed | 10 | warm-resolve | 32.80667000000008 | 30.56291999999999 | 0.932 | 4.844 | inconclusive |
| chain | full | closed | 10 | warm-resolve | 31.570000000000036 | 30.9225 | 0.979 | 5.993 | inconclusive |
| chain | minimal | closed | 10 | warm-resolve | 34.03666000000001 | 30.215420000000037 | 0.888 | 4.890 | inconclusive |
| diamond | minimal | closed | 10 | warm-resolve | 30.598329999999976 | 29.777500000000003 | 0.973 | 3.834 | inconclusive |
| multi | full | open | 10 | warm-resolve | 10.455417000000011 | 9.929417 | 0.950 | 2.077 | inconclusive |
| multi | full | closed | 10 | warm-resolve | 10.661292000000003 | 10.34129200000001 | 0.970 | 1.425 | inconclusive |
| multi | minimal | open | 10 | warm-resolve | 7.454042000000001 | 7.489249999999998 | 1.005 | 1.541 | inconclusive |
| multi | minimal | closed | 10 | import | 497249.9999999993 | 459332.9999999991 | 0.924 | 55666.000 | inconclusive |
| multi | minimal | closed | 10 | warm-resolve | 7.776499999999999 | 7.7996669999999995 | 1.003 | 1.390 | inconclusive |

The log exits are `budget ba192b4-s10 exit 0` and `budget 09f992c-s10 exit 0`. There is no fail against `ba192b4` at size 10.

## Size 100

Against `ba192b4`. File `contributing/benchmarks/data/stage-j/final/budget-ba192b4-s100.txt`. 180 data rows: pass 175, fail 2, inconclusive 3, exempt 0. The last line is `verdict fail`. Every fail row and every inconclusive row, cells copied from that file:

| shape | profile | mode | size | metric | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flat | full | open | 100 | build | 105.87954200000013 | 102.69849999999997 | 0.970 | 11.361 | inconclusive |
| chain | minimal | open | 100 | build | 95.72670799999833 | 102.53325000000041 | 1.071 | 10.090 | inconclusive |
| diamond | minimal | open | 100 | build | 90.76075000000128 | 105.1549159999995 | 1.159 | 5.198 | fail |
| multi | minimal | open | 100 | cold-resolve | 4693.959000000006 | 4262.2499999999945 | 0.908 | 471.166 | inconclusive |
| multi | minimal | closed | 100 | cold-resolve | 4338.583 | 5062.2500000000055 | 1.167 | 182.166 | fail |

Against `09f992c`. File `contributing/benchmarks/data/stage-j/final/budget-09f992c-s100.txt`. 180 data rows: pass 173, fail 0, inconclusive 7, exempt 0. The last line is `verdict inconclusive`. Every fail row and every inconclusive row, cells copied from that file:

| shape | profile | mode | size | metric | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chain | full | closed | 100 | cold-resolve | 4779.708000000028 | 4934.458000000007 | 1.032 | 831.330 | inconclusive |
| chain | full | closed | 100 | build | 99.4575410000034 | 105.42712499999834 | 1.060 | 10.167 | inconclusive |
| multi | full | open | 100 | warm-resolve | 27.70083999999997 | 27.950000000000017 | 1.009 | 2.818 | inconclusive |
| multi | full | closed | 100 | build | 96.55145799999445 | 96.205667000002 | 0.996 | 9.905 | inconclusive |
| multi | minimal | open | 100 | cold-resolve | 4731.624999999979 | 4262.2499999999945 | 0.901 | 927.332 | inconclusive |
| multi | minimal | closed | 100 | cold-resolve | 4671.958000000018 | 5062.2500000000055 | 1.084 | 525.166 | inconclusive |
| parent | minimal | open | 100 | build | 96.47470800000156 | 94.00029199999699 | 0.974 | 10.395 | inconclusive |

The log exits are `budget ba192b4-s100 exit 1` and `budget 09f992c-s100 exit 0`. Two rows fail against `ba192b4`.

## Size 1000, final campaign

No `ba192b4` report was kept for size 1000. The comparison is the candidate dist against the `09f992c` dist, both measured on tree `c6bc9a59e5ff35145badb752271ba5ede4d0ef5f`.

Against `09f992c`. File `contributing/benchmarks/data/stage-j/final/budget-09f992c-s1000.txt`. 180 data rows: pass 152, fail 7, inconclusive 1, exempt 20. The last line is `verdict fail`. Every fail row and every inconclusive row, cells copied from that file:

| shape | profile | mode | size | metric | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chain | minimal | open | 1000 | create | 91.92999999999984 | 102.6966699999997 | 1.117 | 1.704 | fail |
| chain | minimal | closed | 1000 | create | 97.82041000000048 | 110.37791999999968 | 1.128 | 5.822 | fail |
| diamond | minimal | open | 1000 | create | 91.90791999999874 | 102.76624999999966 | 1.118 | 3.188 | fail |
| diamond | minimal | open | 1000 | createScope | 99.05291000000034 | 109.51749999999721 | 1.106 | 4.445 | fail |
| diamond | minimal | closed | 1000 | create | 96.68583000000126 | 108.1429100000014 | 1.118 | 1.891 | fail |
| multi | minimal | open | 1000 | create | 91.11291999999993 | 101.74457999999959 | 1.117 | 2.596 | fail |
| multi | minimal | closed | 1000 | create | 30.837500000001228 | 42.083299999995916 | 1.365 | 0.433 | fail |
| parent | full | open | 1000 | cold-resolve | 91.33339999999635 | 91.6208000000097 | 1.003 | 12.408 | inconclusive |

The log exit is `budget 09f992c-s1000 exit 1`. The fail rows are the minimal profile. One of them is `createScope`, the others are `create`.

The same `09f992c` dist, compared in the earlier campaign, does not sit on the same baseline. Chain, minimal, open, `create`:

| campaign | file | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- |
| final, tree c6bc9a5 | `contributing/benchmarks/data/stage-j/final/budget-09f992c-s1000.txt` | 91.92999999999984 | 102.6966699999997 | 1.117 | 1.704 | fail |
| earlier, tree 09ae7ae | `contributing/benchmarks/data/stage-j/s5000/budget-09f992c-s1000.txt` | 28.454200000004448 | 33.287500000000136 | 1.170 | 0.608 | fail |

The size-1000 `create` metric is bimodal across these two campaigns. Both rows fail. The final fail is not dropped because the earlier baseline was lower.

## Size 1000, earlier campaign

Candidate tree `09ae7ae6e8293508a1df5ac3ab23ae811426abcd`, dist named by the file, against the `09f992c` dist.

 File `contributing/benchmarks/data/stage-j/s5000/budget-09f992c-s1000.txt`. 180 data rows: pass 153, fail 2, inconclusive 5, exempt 20. The last line is `verdict fail`. Every fail row and every inconclusive row, cells copied from that file:

| shape | profile | mode | size | metric | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flat | full | open | 1000 | create | 166.3091699999859 | 165.24874999999156 | 0.994 | 20.767 | inconclusive |
| flat | full | open | 1000 | cold-resolve | 64.76291999999376 | 60.65209000000322 | 0.937 | 7.093 | inconclusive |
| flat | minimal | closed | 1000 | create | 163.09166999999434 | 103.53290999999444 | 0.635 | 27.908 | inconclusive |
| chain | full | closed | 1000 | createScope | 276.2662499999999 | 263.66750000000025 | 0.954 | 31.496 | inconclusive |
| chain | minimal | open | 1000 | create | 28.454200000004448 | 33.287500000000136 | 1.170 | 0.608 | fail |
| chain | minimal | closed | 1000 | create | 35.079200000001265 | 39.78749999999991 | 1.134 | 1.567 | fail |
| parent | minimal | open | 1000 | cold-resolve | 165.9249999999929 | 88.39170000001104 | 0.533 | 17.233 | inconclusive |

## Size 5000

Flat only. Candidate tree `09ae7ae6e8293508a1df5ac3ab23ae811426abcd` (`dirty` false), `09f992c` report sha `09ae7ae6e8293508a1df5ac3ab23ae811426abcd`. The log step `rt-09f992c-s5000` ran 3065 seconds and `rt-cand-s5000` ran 3041 seconds. `budget 09f992c-s5000 exit 0`.

Between `09ae7ae` and `c6bc9a5`, `a4ddb9e` initialises the shared life fields in the container constructor and the shared life class adds no constructor (`packages/core/tests/generator/l4c-create-chain.test.ts:62`, `packages/core/src/generator/LifecycleEmitter.ts:947`). Later commits fix bench scripts. `c6bc9a5` only refreshes the life-class notes. The size-5000 numbers are the `09ae7ae` tree, not a re-run of `c6bc9a5`.

 File `contributing/benchmarks/data/stage-j/s5000/budget-09f992c-s5000.txt`. 36 data rows: pass 30, fail 0, inconclusive 2, exempt 4. The last line is `verdict inconclusive`. Every fail row and every inconclusive row, cells copied from that file:

| shape | profile | mode | size | metric | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flat | full | open | 5000 | destroy | 860291.9999975711 | 851291.9999775477 | 0.990 | 95668.000 | inconclusive |
| flat | minimal | closed | 5000 | warm-resolve | 231.7375000000004 | 224.59791999999993 | 0.969 | 23.573 | inconclusive |

## S5 decision run, context only

Size 10, minimal profile only, tree `921eb38620ab552f927d02fecfc8167fcdb64420`, `dirty` false (`contributing/benchmarks/data/stage-j/s5-decision/rt-s5.json`). The log is `contributing/benchmarks/data/stage-j/s5-decision/log`: budget exit 1, done at `21:05:58`. This is the intermediate build. It is not the final size-10 result above, which has no fail against `ba192b4`.

 File `contributing/benchmarks/data/stage-j/s5-decision/budget.txt`. 90 data rows: pass 76, fail 8, inconclusive 6, exempt 0. The last line is `verdict fail`. Every fail row and every inconclusive row, cells copied from that file:

| shape | profile | mode | size | metric | baseline | candidate | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flat | minimal | open | 10 | import | 401417.00000000035 | 455292.00000000006 | 1.134 | 29668.000 | fail |
| flat | minimal | open | 10 | build | 71.83299999999986 | 74.2627500000001 | 1.034 | 9.253 | inconclusive |
| flat | minimal | closed | 10 | import | 415417.00000000146 | 468166.99999999936 | 1.127 | 17332.000 | fail |
| flat | minimal | closed | 10 | warm-resolve | 33.16457999999997 | 30.080419999999886 | 0.907 | 5.553 | inconclusive |
| chain | minimal | open | 10 | import | 419749.9999999987 | 481208.0000000005 | 1.146 | 23418.000 | fail |
| chain | minimal | closed | 10 | warm-resolve | 32.436249999999944 | 29.359579999999994 | 0.905 | 3.308 | inconclusive |
| diamond | minimal | open | 10 | import | 423500.00000000064 | 471582.99999999895 | 1.114 | 47000.000 | fail |
| diamond | minimal | closed | 10 | import | 428333.99999999953 | 476124.9999999997 | 1.112 | 7002.000 | fail |
| multi | minimal | open | 10 | import | 414332.9999999992 | 452707.9999999994 | 1.093 | 46164.000 | inconclusive |
| multi | minimal | open | 10 | warm-resolve | 7.406750000000002 | 8.205583000000004 | 1.108 | 0.698 | fail |
| multi | minimal | open | 10 | cold-resolve | 286.81249999999636 | 307.1708000000001 | 1.071 | 33.725 | inconclusive |
| multi | minimal | closed | 10 | import | 414791.9999999985 | 460959.00000000076 | 1.111 | 28666.000 | fail |
| parent | minimal | open | 10 | create | 223.16584000000034 | 248.47208000000023 | 1.113 | 3.784 | fail |
| parent | minimal | closed | 10 | import | 503790.99999999965 | 538334.0000000007 | 1.069 | 53164.000 | inconclusive |

## Topic 01

Sizes 10, 100 and 1000 ran in the final campaign with the union k (log steps `union-k s10`, `union-k s100`, `union-k s1000`, each exit 0). Size 5000 ran in the earlier campaign, flat only, union k exit 0. No runtime case in `contributing/benchmarks/data/stage-j/final/rt-cand-s1000.json` or `contributing/benchmarks/data/stage-j/s5000/rt-cand-s5000.json` carries an `error` field: the cases that the budget prints were measured.

Verdicts: size 10 against `ba192b4` has no fail (`verdict inconclusive`). Size 100 against `ba192b4` has two fails (`verdict fail`). Size 1000 against `09f992c` in the final campaign has seven fails, all on the minimal profile (`verdict fail`). Size 5000 against `09f992c` has no fail (`verdict inconclusive`). Build rows at 1000 and 5000 are exempt, as the rule above says. The gzip of optimized-minimal in this campaign is an absolute size, in topic 09. This campaign has no same-run ratio against `ba192b4` for that gzip.

## Topic 03

`contributing/benchmarks/data/stage-j/final/compile-1000.out` is the candidate, sha `c6bc9a59e5ff35145badb752271ba5ede4d0ef5f`, `dirty` false. `contributing/benchmarks/data/stage-j/final/compile-1000-da6641b.out` is the base, sha `da6641b01532c90b06a1f2f2aadc80d02157db7c`, `dirty` false. Both headers: Node `v22.23.2`, TypeScript `5.9.3`, `@djodjonx/neosyringe` `0.3.0`, plugin `0.6.1`, core `3.2.0`, Apple M4 Max x16, `ram_bytes` `68719476736`, reps 5, warmup 1, flags `[]`. Shape `linear`, size 1000. The log: `compile-1000 exit 0` in 136 seconds, `compile-1000-da6641b exit 0` in 107 seconds.

The `median` column below is the column the file already prints. Min, max and `samples_json` stay in the two files. This is the whole linear graph of 1000 services. It is not cell C1 measured alone.

| profile | mode | tool | metric | candidate median | da6641b median |
| --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |

## Topic 04

`contributing/benchmarks/data/stage-j/final/g04-bigroots.out`, one JSON object:

```
{"kind":"bigroots","roots":386,"files":776,"wrongTransforms":0,"firstMs":383,"editsMs":[5.8,6.7,5.5,5.7,9.9],"editMedianMs":5.8}
```

`contributing/benchmarks/data/stage-j/final/g04-rebuild.out`, one JSON object:

```
{"kind":"rebuild","size":100,"wrongTransforms":0,"coldMs":226,"rebuildMedianMs":117,"builds":[{"build":0,"ms":226,"filesParsed":105},{"build":1,"ms":131,"filesParsed":1},{"build":2,"ms":122,"filesParsed":1},{"build":3,"ms":117,"filesParsed":1},{"build":4,"ms":114,"filesParsed":1},{"build":5,"ms":109,"filesParsed":1}]}
```

The log steps `g04-bigroots` and `g04-rebuild` each exit 0 in 1 second, 1-minute load `3.04` before the first. The rebuild's later builds report `filesParsed` 1. An edit parses one file again in `packages/unplugin/tests/g04-session.test.ts:486` (`G04-P12 an edit parses one file again, a target change parses them all again`). This run is not 1000 edits and it is not the watch soak.

## Topic 05 and topic 14

Against `ba192b4`, size 10 has no fail and size 100 has two fails (the tables above). Against `09f992c`, size 10 and size 100 have no fail. Size 1000 minimal `create` fails in the final campaign, and the baseline of that metric moved between the two campaigns (the pair of rows above).

S4 is kept. A parameterless factory is called as written, with no lease, no policy and no context class (`packages/core/src/generator/FactoryEmitter.ts:457-476`). The members string is empty. A factory that takes a parameter, mentions `arguments`, or is opaque, does not take this path. The tests are `Z1` to `Z6` in `packages/core/tests/generator/l4-parameterless-factory.test.ts`.

S5 is kept. Init and cancel fields sit on one lazy `_ic` object (`packages/core/src/generator/LifecycleEmitter.ts:955`, assigned with `this._ic ??=` at `packages/core/src/generator/LifecycleEmitter.ts:644`). One shared async life class serves the minimal containers (`asyncLifeClass`, `packages/core/src/generator/LifecycleEmitter.ts:949`). `Symbol.asyncDispose` is installed once per class (`asyncDisposalBase`, `packages/core/src/generator/LifecycleEmitter.ts:83-90`). The tests `P1 a fresh async minimal open container defines no folded init field` and `P2 Symbol.asyncDispose is on the class prototype and releases once` are in `packages/core/tests/generator/l4-init-state.test.ts`.

The intermediate S5 build failed the size-10 minimal budget (the context section). The final size-10 budget against `ba192b4` has no fail, so S4 and S5 stay. The two size-100 fails against `ba192b4`, and the size-1000 minimal `create` fails against `09f992c`, stay open. Topic 05 and topic 14 stay pending on that limit.

Factory cost of this candidate, one dist, from `contributing/benchmarks/data/stage-j/final/factory-cost.out`. The log step ran 19 seconds. The file has no second dist and no budget verdict. `ns/op` and `bytes/op` are the columns the file prints.

| kind | lifecycle | profile | deps | k | ns/op | bytes/op | samples | dropped |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| sync | transient | full | 0 | 10000 | 14.2 | 416.4 | 35 | 0 |
| sync | transient | full | 1 | 10000 | 53.5 | 683.3 | 35 | 0 |
| sync | transient | full | 8 | 10000 | 309.1 | 686.2 | 35 | 0 |
| sync | transient | full | 10 | 10000 | 357.0 | 687.3 | 35 | 0 |
| sync | transient | full | 64 | 1000 | 2637.0 | 706.2 | 35 | 0 |
| sync | transient | minimal | 0 | 20000 | 12.0 | 336.1 | 35 | 0 |
| sync | transient | minimal | 1 | 10000 | 34.1 | 624.9 | 35 | 0 |
| sync | transient | minimal | 8 | 10000 | 285.2 | 687.3 | 35 | 0 |
| sync | transient | minimal | 10 | 10000 | 344.7 | 685.4 | 35 | 0 |
| sync | transient | minimal | 64 | 1000 | 2616.0 | 714.3 | 35 | 0 |
| sync | singleton | full | 0 | 10000 | 74.4 | 1248.5 | 35 | 0 |
| sync | singleton | full | 1 | 10000 | 150.5 | 1305.9 | 35 | 0 |
| sync | singleton | full | 8 | 10000 | 577.0 | 2256.3 | 35 | 0 |
| sync | singleton | full | 10 | 1000 | 900.2 | 2337.3 | 35 | 0 |
| sync | singleton | full | 64 | 100 | 10725.0 | 10634.2 | 35 | 0 |
| sync | singleton | minimal | 0 | 10000 | 65.4 | 884.7 | 35 | 0 |
| sync | singleton | minimal | 1 | 10000 | 212.7 | 1249.0 | 35 | 0 |
| sync | singleton | minimal | 8 | 10000 | 501.5 | 2239.9 | 35 | 0 |
| sync | singleton | minimal | 10 | 10000 | 576.7 | 2312.2 | 35 | 0 |
| sync | singleton | minimal | 64 | 1000 | 7903.3 | 10648.2 | 35 | 0 |
| async | singleton | full | 0 | 10000 | 198.0 | 2973.0 | 35 | 0 |
| async | singleton | full | 1 | 10000 | 424.7 | 3079.0 | 35 | 0 |
| async | singleton | full | 8 | 1000 | 950.4 | 4112.9 | 35 | 0 |
| async | singleton | full | 10 | 1000 | 1111.1 | 4178.6 | 35 | 0 |
| async | singleton | full | 64 | 100 | 12751.3 | 13479.0 | 35 | 0 |
| async | singleton | minimal | 0 | 10000 | 192.8 | 2958.1 | 35 | 0 |
| async | singleton | minimal | 1 | 10000 | 408.4 | 3044.9 | 35 | 0 |
| async | singleton | minimal | 8 | 1000 | 832.0 | 4093.2 | 35 | 0 |
| async | singleton | minimal | 10 | 1000 | 990.6 | 4164.6 | 35 | 0 |
| async | singleton | minimal | 64 | 100 | 12305.0 | 13477.9 | 35 | 0 |

## Topic 09

`contributing/benchmarks/data/stage-j/final/size-json.out`. Node `v22.23.2`. Gzip level 9, Brotli quality 11, input `minified`. Graph: providers 12, multi contributions 3, async singletons 1. `run.equal` is true.

| variant | raw | minified | gzip | brotli |
| --- | --- | --- | --- | --- |
| reference-full | 58548 | 27101 | 4902 | 4123 |
| optimized-full | 59014 | 27867 | 5088 | 4263 |
| optimized-minimal | 56081 | 26718 | 4836 | 4019 |
| bundle open | 55728 | 36828 | 13746 | 10809 |
| bundle closed | 26179 | 14424 | 4214 | 3739 |
| bundle delta | 29549 | 22404 | 9532 | 7070 |

Bundle open `containsSentinel` is true. Bundle closed `containsSentinel` is false. This file has no `ba192b4` column and no Rollup column. `scripts/measure-chunk-split.mjs` defaults to esbuild; `--rollup` is a separate flag (`scripts/measure-chunk-split.mjs:7-9`, `scripts/measure-chunk-split.mjs:33`). This campaign did not record that flag.

Marginal bytes, unit text of both attribution files: `marginal bytes: full text minus the text without that span`. Gzip of the minified text, level 9. Optimized full, total raw 59014, min 27867, gzip 5088.

| category | raw | min | gzip |
| --- | --- | --- | --- |
| creators | 14316 | 6050 | 516 |
| factory-policy | 10872 | 5587 | 843 |
| accessors | 7335 | 4393 | 528 |
| dispatch-tables | 0 | 0 | 0 |
| resolve | 2622 | 1690 | 337 |
| lifecycle | 16957 | 6983 | 1316 |
| events | 565 | 233 | 55 |
| runtime-helpers | 4796 | 2347 | 697 |
| observation | 0 | 0 | 0 |
| debug-metadata | 149 | 54 | 17 |
| user-code | 575 | 456 | 79 |
| state | 490 | 330 | 110 |
| other-members | 0 | 0 | 0 |
| class-shell | 42 | 0 | 0 |
| imports | 0 | 0 | 0 |
| glue | 295 | 138 | 73 |
| residual | 0 | -394 | 517 |

Optimized minimal, total raw 56081, min 26718, gzip 4836.

| category | raw | min | gzip |
| --- | --- | --- | --- |
| creators | 14349 | 6083 | 522 |
| factory-policy | 10905 | 5620 | 839 |
| accessors | 5728 | 3986 | 466 |
| dispatch-tables | 0 | 0 | 0 |
| resolve | 2500 | 1660 | 326 |
| lifecycle | 16435 | 6567 | 1246 |
| events | 0 | 0 | 0 |
| runtime-helpers | 4796 | 2347 | 698 |
| observation | 0 | 0 | 0 |
| debug-metadata | 149 | 54 | 17 |
| user-code | 575 | 456 | 77 |
| state | 307 | 201 | 89 |
| other-members | 0 | 0 | 0 |
| class-shell | 42 | 0 | 0 |
| imports | 0 | 0 | 0 |
| glue | 295 | 138 | 73 |
| residual | 0 | -394 | 483 |

A negative residual min is the number the file prints. Reconfiguring text is absent when the container has no test overrides: `R1 a container without testOverrides does not emit reconfiguring` (`packages/core/tests/generator/l4-reconfigure-text.test.ts:55`). That is a test of the emitted text, not a row of these two files.

## Topic 11

`contributing/benchmarks/data/stage-j/final/init-cost.out`. Shape `init`, size 10000, concurrencies [1,4,16], processes 5, samples 7. Node `v22.23.2`, TypeScript `5.9.3`, Apple M4 Max, 16 cores. The log step ran 84 seconds, 1-minute load `2.64` at the start and `2.00` at the end. The figure is the `median` field. The first sample of each process is larger; it is inside `processes` and it is not the median.

| concurrency | schedule unit | schedule median | heap unit | heap median |
| --- | --- | --- | --- | --- |
| 1 | ms | 128.50829199999998 | MB | 2.5740966796875 |
| 4 | ms | 12.326084000000037 | MB | 2.5851821899414062 |
| 16 | ms | 11.384832999999844 | MB | 2.5851516723632812 |

The order between independent services of one container is not promised for a concurrency above 1. That sentence is already the contract (`contributing/release/qualification.md:291`).

## Topic 12

`contributing/benchmarks/data/stage-j/final/budget-pilot.txt` compares the candidate pilot with the `09f992c` pilot. Columns are variant, io, metric, ratio, noise, verdict. Throughput is the row `throughputInverse`. The log: `pilot-09f992c` and `pilot-cand` each exit 0 in 8 seconds, then `budget pilot exit 0`. The last line is `verdict inconclusive`. An inconclusive verdict is not a pass. The two inconclusive rows are `latencyP99` with no delay, one for `di` and one for `manual`.

| variant | io | metric | ratio | noise | verdict |
| --- | --- | --- | --- | --- | --- |
| di | 2ms mock database delay | cpuMsPerRequest | 1.010 | 0.008 | pass |
| di | 2ms mock database delay | allocatedBytesPerRequest | 1.007 | 953.120 | pass |
| di | 2ms mock database delay | latencyP50 | 0.991 | 0.284 | pass |
| di | 2ms mock database delay | latencyP95 | 1.005 | 0.114 | pass |
| di | 2ms mock database delay | latencyP99 | 0.995 | 0.268 | pass |
| di | 2ms mock database delay | throughputInverse | 0.999 | 0.000 | pass |
| di | no delay | cpuMsPerRequest | 0.988 | 0.004 | pass |
| di | no delay | allocatedBytesPerRequest | 1.007 | 953.120 | pass |
| di | no delay | latencyP50 | 0.974 | 0.063 | pass |
| di | no delay | latencyP95 | 0.980 | 0.090 | pass |
| di | no delay | latencyP99 | 1.010 | 0.137 | inconclusive |
| di | no delay | throughputInverse | 0.971 | 0.000 | pass |
| manual | 2ms mock database delay | cpuMsPerRequest | 1.027 | 0.013 | pass |
| manual | 2ms mock database delay | allocatedBytesPerRequest | 0.997 | 793.344 | pass |
| manual | 2ms mock database delay | latencyP50 | 0.991 | 0.056 | pass |
| manual | 2ms mock database delay | latencyP95 | 1.023 | 0.182 | pass |
| manual | 2ms mock database delay | latencyP99 | 0.996 | 0.410 | pass |
| manual | 2ms mock database delay | throughputInverse | 1.013 | 0.000 | pass |
| manual | no delay | cpuMsPerRequest | 0.988 | 0.009 | pass |
| manual | no delay | allocatedBytesPerRequest | 0.997 | 793.344 | pass |
| manual | no delay | latencyP50 | 1.002 | 0.020 | pass |
| manual | no delay | latencyP95 | 1.016 | 0.090 | pass |
| manual | no delay | latencyP99 | 0.997 | 0.134 | inconclusive |
| manual | no delay | throughputInverse | 0.996 | 0.000 | pass |

Each repeat is one JSON line in `contributing/benchmarks/data/stage-j/final/pilot-cand.jsonl` and `contributing/benchmarks/data/stage-j/final/pilot-09f992c.jsonl`: 5 repeats, variants `di` and `manual`, io `no delay` and `2ms mock database delay`, `requests` 2000, `concurrency` 16. A line carries `startupMs`, `shutdownMs`, `throughputPerSecond`, `latencyMs` (`p50`, `p95`, `p99`), `cpuUserMs`, `cpuSystemMs`, `heapDeltaBytes` and `allocatedBytesPerRequest`. This page does not average those lines. The stabilised memory curve is not in this folder.

## Topic 15

`contributing/benchmarks/data/stage-j/final/first-build.out`. Command `node scripts/measure-first-build.mjs --root /Users/jonathan/projects/neo-syringe-worktrees/feat-neosyringe-global --runs 15`. Started `2026-11-30T00:48:54.380Z`, ended `2026-11-30T00:49:08.420Z`. Load before [3.33,3.07,3.41], after [3.04,3.02,3.39]. `staleDist` is []. The log step ran 14 seconds. Each figure is the `median` field of that scenario.

| scenario | field | median |
| --- | --- | --- |
| first-build | importMs | 161.27104200000002 |
| first-build | firstBuildMs | 199.895375 |
| first-build | rssMb | 194.28125 |
| first-devtools | importMs | 161.012583 |
| first-devtools | firstBuildMs | 199.885 |
| first-devtools | configureMs | 0.8499160000000074 |
| first-devtools | firstGetMs | 0.37466700000004494 |
| first-devtools | secondGetMs | 0.038584000000014385 |
| first-devtools | pageBytes | 18489 |
| first-devtools | rssMb | 233.078125 |

`pageBytes` median, min and p90 are the same integer on the first-devtools row. `tests/ci/g15-first-build.test.ts:23` checks that the script prints a row. It does not record these numbers.

## Topic 16

`contributing/benchmarks/data/stage-j/final/override-many.out`. Git `c6bc9a59e5ff35145badb752271ba5ede4d0ef5f`, `dirty=false`. Started `2026-11-30T00:49:13.519Z`, ended `2026-11-30T00:49:17.948Z`. Load before `3.04 3.02 3.39`, after `3.05 3.02 3.38`. The file prints `skipped: 100 mocks on 100 services (50 leaves)`. The log step ran 7 seconds. No budget verdict is printed.

| services | mocks | strategy | install ms (median) | first resolve ms (median) | install + resolve ms (median) | x sequential | generated bytes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 1 | sequential override() | 0.00 | 0.04 | 0.06 | 1.00 | 75346 |
| 100 | 1 | one overrideMany() | 0.01 | 0.04 | 0.07 | 1.23 | 75346 |
| 100 | 10 | sequential override() | 0.01 | 0.04 | 0.04 | 1.00 | 75346 |
| 100 | 10 | one overrideMany() | 0.00 | 0.04 | 0.05 | 1.11 | 75346 |
| 1000 | 1 | sequential override() | 0.00 | 0.33 | 0.37 | 1.00 | 671181 |
| 1000 | 1 | one overrideMany() | 0.01 | 0.33 | 0.38 | 1.03 | 671181 |
| 1000 | 10 | sequential override() | 0.01 | 0.40 | 0.41 | 1.00 | 671181 |
| 1000 | 10 | one overrideMany() | 0.01 | 0.37 | 0.38 | 0.93 | 671181 |
| 1000 | 100 | sequential override() | 0.05 | 0.34 | 0.46 | 1.00 | 671181 |
| 1000 | 100 | one overrideMany() | 0.02 | 0.35 | 0.37 | 0.80 | 671181 |
| 5000 | 1 | sequential override() | 0.01 | 1.84 | 1.85 | 1.00 | 3371181 |
| 5000 | 1 | one overrideMany() | 0.01 | 1.79 | 1.80 | 0.98 | 3371181 |
| 5000 | 10 | sequential override() | 0.01 | 1.86 | 1.86 | 1.00 | 3371181 |
| 5000 | 10 | one overrideMany() | 0.01 | 1.88 | 1.89 | 1.01 | 3371181 |
| 5000 | 100 | sequential override() | 0.05 | 2.04 | 2.08 | 1.00 | 3371181 |
| 5000 | 100 | one overrideMany() | 0.02 | 1.90 | 1.92 | 0.92 | 3371181 |

`contributing/benchmarks/data/stage-j/final/override-many-suite.out`. Same sha, `dirty=false`, `tests=200`. Started `2026-11-30T00:49:21.218Z`, ended `2026-11-30T00:49:28.220Z`. Load before `3.05 3.02 3.38`, after `2.81 2.97 3.36`. The same skip line. The log step ran 11 seconds.

| services | mocks | tests | sequential override() total ms | one overrideMany() total ms | x sequential |
| --- | --- | --- | --- | --- | --- |
| 100 | 1 | 200 | 7.8 | 8.0 | 1.02 |
| 100 | 10 | 200 | 9.0 | 9.0 | 1.00 |
| 1000 | 1 | 200 | 89.7 | 92.0 | 1.03 |
| 1000 | 10 | 200 | 91.1 | 92.7 | 1.02 |
| 1000 | 100 | 200 | 103.2 | 95.4 | 0.92 |
| 5000 | 1 | 200 | 434.0 | 432.9 | 1.00 |
| 5000 | 10 | 200 | 434.1 | 433.4 | 1.00 |
| 5000 | 100 | 200 | 451.1 | 437.9 | 0.97 |

Generated bytes are the same for `override()` and `overrideMany()` on each services row. `x sequential` of install plus resolve stays near 1. It is below 1 on the 100-mock rows of 1000 services (`0.80`) and of 5000 services (`0.92`). The suite ratio is `0.92` for 1000 services and 100 mocks, and `0.97` for 5000 services and 100 mocks. The gain is on those large mock counts. It is not on one mock.

A wrong factory for an interface token is refused on the transformed program: `E16-P22 a wrong factory for an interface token is refused on the transformed program, as the one of a class token (E16-P22 inverted: it compiled before)` (`packages/unplugin/tests/t23-inline-types.test.ts:696`).

## Topic 18

`contributing/benchmarks/data/stage-j/final/scope-inputs.out`, one JSON array. The log step ran 1 second.

```
[{"case":"scope0","ns":432.28124999927786,"bytesPerOp":1383},{"case":"scope1","ns":1014.3125000006137,"bytesPerOp":3393},{"case":"scope5","ns":4497.374999999693,"bytesPerOp":5258},{"case":"scope20","ns":5647.12499999942,"bytesPerOp":13193.875},{"case":"hand","ns":610.68750000004,"bytesPerOp":1489}]
```

`scope0`, `scope1`, `scope5` and `scope20` are 0, 1, 5 and 20 inputs. `hand` is the hand-written class. `ns` is nanoseconds per operation and `bytesPerOp` is the allocation figure the script prints. `CoreContainer.createScope` is still typed `createScope(): this` (`packages/neosyringe/src/types.ts:176`).

## Topic 20

Clean tree. `contributing/benchmarks/data/stage-j/final/alias-cost.out`: git `c6bc9a59e5ff35145badb752271ba5ede4d0ef5f`, `dirty=false`, Apple M4 Max x16, Node `v22.23.2`, TypeScript `5.9.3`. Load before `3.68 3.12 3.44`, after `3.09 3.01 3.40`. The log step ran 18 seconds. The medians are the one-decimal cells the script printed.

| config | lifecycle | case | ns per read (median) | min | x target | generated bytes |
| --- | --- | --- | --- | --- | --- | --- |
| full/open | singleton | target | 5.7 | 5.7 | 1.00 | 9303 |
| full/open | singleton | alias x1 | 5.9 | 5.4 | 1.04 | 9709 |
| full/open | singleton | alias x10 | 6.2 | 5.9 | 1.09 | 11671 |
| full/open | singleton | relay x1 | 5.5 | 5.4 | 0.96 | 15972 |
| full/open | singleton | relay x10 | 6.2 | 6.2 | 1.09 | 37023 |
| full/open | transient | target | 3.2 | 3.1 | 1.00 | 9116 |
| full/open | transient | alias x1 | 3.2 | 3.2 | 1.03 | 9534 |
| full/open | transient | alias x10 | 4.0 | 3.9 | 1.26 | 11496 |
| full/open | transient | relay x1 | 54.1 | 45.9 | 17.17 | 15575 |
| full/open | transient | relay x10 | 291.1 | 283.7 | 92.29 | 34772 |
| minimal/closed | singleton | target | 7.9 | 7.7 | 1.00 | 7281 |
| minimal/closed | singleton | alias x1 | 7.4 | 7.2 | 0.94 | 7357 |
| minimal/closed | singleton | alias x10 | 7.7 | 7.2 | 0.97 | 8149 |
| minimal/closed | singleton | relay x1 | 7.4 | 7.2 | 0.94 | 13803 |
| minimal/closed | singleton | relay x10 | 7.7 | 7.2 | 0.97 | 33612 |
| minimal/closed | transient | target | 4.4 | 4.3 | 1.00 | 7106 |
| minimal/closed | transient | alias x1 | 4.7 | 4.5 | 1.07 | 7182 |
| minimal/closed | transient | alias x10 | 4.4 | 4.3 | 1.00 | 7974 |
| minimal/closed | transient | relay x1 | 37.5 | 36.3 | 8.56 | 13429 |
| minimal/closed | transient | relay x10 | 237.2 | 230.3 | 54.18 | 31483 |

On the full open container, a singleton alias of one link is `1.04` times the target and a relay of one link is `0.96` times the target. A transient relay of one link is `17.17` times the target and a transient relay of ten links is `92.29` times the target. On the minimal closed container those transient relays are `8.56` and `54.18` times the target. The generated-bytes column grows with a relay chain and little with an alias chain.

## Topic 22

`contributing/benchmarks/data/stage-j/final/observation.json`. Twelve cases, flat, size 10, sha `c6bc9a59e5ff35145badb752271ba5ede4d0ef5f`, `dirty` false, flags `["--expose-gc"]`. `contributing/benchmarks/data/stage-j/final/observation.out` prints `cases 12`. The log step ran 166 seconds, 1-minute load `2.00` at the start and `3.57` at the end. Module `raw`, `min` and `gzip` are the integers of `module`. Each time cell is the stored `median`. Units: import `ns`, create `ns`, warm-resolve `ns/op`, cold-resolve `ns`, createScope `ns`, initialize `ns`, destroy `ns`, heapAfterGc `bytes`, build `ms`.

| profile | mode | observation | raw | min | gzip | import | create | warm-resolve | cold-resolve | createScope | initialize | destroy | heapAfterGc | build |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| full | open | off | 33211 | 15368 | 4208 | 463167.00000000035 | 144.72125000000005 | 23.696249999999992 | 49.53832999999918 | 145.4300000000012 | 215.68040999999994 | 665.866700000015 | 3387048 | 74.10420900000008 |
| full | open | on-no-subscriber | 50396 | 23150 | 5883 | 559915.9999999994 | 141.08208999999988 | 23.474999999999966 | 116.83958000000075 | 184.24957999999833 | 326.8833000000086 | 1085.654199999999 | 3626832 | 74.34400000000005 |
| full | open | on-subscriber | 50393 | 23147 | 5880 | 561124.9999999987 | 709.2220799999996 | 23.61457999999999 | 236.67910000000066 | 183.1549999999993 | 695.9249999999884 | 3234.1670000000704 | 3737736 | 73.80137500000001 |
| full | closed | off | 35042 | 16951 | 4535 | 477209.00000000023 | 195.53916999999956 | 30.53332999999995 | 93.40167000000065 | 195.2470799999992 | 230.07707999999639 | 662.2332999999799 | 3444672 | 72.84770899999967 |
| full | closed | on-no-subscriber | 51477 | 24193 | 6123 | 575124.9999999999 | 205.13750000000076 | 30.597080000000005 | 160.56833000000097 | 246.82625000000147 | 334.65000000001055 | 1089.7958000000017 | 3651648 | 75.76145799999904 |
| full | closed | on-subscriber | 51474 | 24190 | 6120 | 566500.0000000013 | 785.3212499999995 | 32.706250000000026 | 217.11250000000177 | 247.6108400000021 | 701.2332999999899 | 3681.6670000000613 | 3746976 | 75.48816599999918 |
| minimal | open | off | 31465 | 15040 | 4096 | 468499.9999999988 | 142.5087499999995 | 22.65041999999994 | 42.35500000000002 | 142.90209000000004 | 209.98832999999877 | 623.4708000000182 | 3381864 | 72.55025000000023 |
| minimal | open | on-no-subscriber | 47881 | 22238 | 5690 | 540749.9999999992 | 152.62166999999863 | 22.89042000000002 | 111.93125000000009 | 182.48166999999967 | 323.7082999999984 | 1056.7625000000135 | 3561192 | 75.05112499999814 |
| minimal | open | on-subscriber | 47878 | 22235 | 5687 | 552499.9999999985 | 709.1241600000012 | 22.497919999999997 | 228.89999999999876 | 182.21083000000135 | 704.5292000000018 | 3264.2500000001746 | 3718304 | 75.03516700000182 |
| minimal | closed | off | 32316 | 15453 | 4255 | 479541.0000000011 | 146.86583000000041 | 32.315420000000046 | 48.37415999999962 | 147.78958999999986 | 215.24125000000143 | 628.4125000000131 | 3393192 | 72.30141699999876 |
| minimal | closed | on-no-subscriber | 48732 | 22651 | 5856 | 557791.9999999992 | 143.54667000000063 | 31.759580000000014 | 117.66417000000047 | 191.57375 | 325.1583999999866 | 1061.0959000000094 | 3575816 | 75.12091700000019 |
| minimal | closed | on-subscriber | 48729 | 22648 | 5853 | 549999.999999999 | 714.3929200000003 | 29.532920000000047 | 201.3166999999953 | 190.09874999999965 | 671.6083000000026 | 3183.042000000114 | 3717496 | 75.08433299999888 |

`registrationId` equals the `runtimeKey` of the tokens manifest: `O10m registrationId equals the runtimeKey of the tokens manifest, a multi contribution is multi:<runtimeKey>:<index> (${emitter})` (`packages/core/tests/generator/f22-registration-manifest.test.ts:113`).

## qualify --run --measure

`node scripts/ci/qualify.mjs --candidate <cand>/candidate.json --ledger contributing/release/qualification-ledger.json --logs <logs> --run --measure` ran at source `30faf790b3a27a73aabcfc9218c95f23bc4d5589`. The copied logs are `contributing/benchmarks/data/stage-j/qualify/logs/`. `results.json` is in that folder. The candidate manifest is `contributing/benchmarks/data/stage-j/qualify/candidate.json`. The verdict text is `contributing/benchmarks/data/stage-j/qualify/qualify.out`. File mtimes of the logs run from `2026-11-30 02:45` to `2026-11-30 02:48`.

Exit code of each command, from `contributing/benchmarks/data/stage-j/qualify/logs/results.json`:

| command | exit |
| --- | --- |
| lint | 0 |
| typecheck | 0 |
| build | 0 |
| unit | 0 |
| e2e | 0 |
| test-ci | 0 |
| docs-examples | 0 |
| dist-consumer | 0 |
| docs-build | 0 |
| no-unsafe | 0 |
| bench-budget | 1 |
| scopes-soak | 0 |
| watch-soak | 0 |

### scopes-soak

`contributing/benchmarks/data/stage-j/qualify/logs/scopes-soak.log`. The report row has `cycles` 10000, `ownedBuilt` 6250, `ownedDisposed` 6250, `borrowedBuilt` 10000, `borrowedDisposed` 0, `activeScopes` 0, `listeners` 0, `inFlight` 0, `same` true. `baselineHeapBytes` is 37376456. Node `v22.23.2`, `gc` true, `wave` 50.

Heap curve, one `kind: memory` line each:

| cycles | heapUsedBytes |
| --- | --- |
| 1000 | 39172136 |
| 2000 | 39474568 |
| 3000 | 39790904 |
| 4000 | 40129864 |
| 5000 | 40245776 |
| 6000 | 40314560 |
| 7000 | 40469696 |
| 8000 | 40487376 |
| 9000 | 40525824 |
| 10000 | 40568368 |

### watch-soak

`contributing/benchmarks/data/stage-j/qualify/logs/watch-soak.log`. The soak row: `edits` 1000, `mismatches` 0, seven kinds. Steps and mismatches:

| kind | steps | mismatches |
| --- | --- | --- |
| leaf-edit | 143 | 0 |
| dependency-type | 143 | 0 |
| create-delete | 143 | 0 |
| tsconfig-paths | 143 | 0 |
| package-exports | 143 | 0 |
| rename | 143 | 0 |
| missing-then-present | 142 | 0 |

`missingThenPresent` is `missingBefore` true, `presentSteps` 71, `missingSteps` 71. `heapMb` is `[43.6, 43, 43.5, 43.7, 44, 44.2, 44.3, 44.4, 44.5, 44.7, 44.8, 46.3, 45.2, 45.1, 45.1, 45.1, 45.3, 45.6, 45.6, 47]`. `firstQuarterMedianMb` is 43.6. `lastQuarterMedianMb` is 45.6. `growthMb` is 2.

Close mode, the `kind: close` row. Before: `program` true, `sources` `[true, true, true]`, `session` true. After: `program` false, `sources` `[false, false, false]`, `session` false.

### bench-budget

`contributing/benchmarks/data/stage-j/qualify/logs/bench-budget.log` exits 1. The last lines are `params mismatch` and `exit 1`. The command is `scripts/ci/lib/qualification.mjs:107-114`. It sets `NEOSYRINGE_BENCH_SIZES=10`, `NEOSYRINGE_BENCH_SHAPES=flat`, `NEOSYRINGE_BENCH_PROFILES=full`, `NEOSYRINGE_BENCH_MODES=open`, and it does not set `NEOSYRINGE_BENCH_K_FROM` (`scripts/ci/lib/qualification.mjs:112-114`). Those lines are the command as it was added. The candidate report therefore has one case. Its `params.shapes` is `["flat"]`, `params.profiles` is `["full"]`, `params.modes` is `["open"]` (`contributing/benchmarks/data/stage-j/qualify/logs/runtime-report.json`).

`contributing/benchmarks/data/runtime-ba192b4/base-s10-a.json` holds the full size-10 matrix: shapes `flat`, `chain`, `diamond`, `multi`, `parent`, profiles `full` and `minimal`, modes `open` and `closed` (`base-s10-a.json:14-32`), and a `k` map for those other cases. `comparableParams` copies `params`, deletes `k`, and compares the rest (`scripts/ci/lib/performance-budget.mjs:34-38`). The rest differs, so `assertEnvironment` throws `params mismatch` (`scripts/ci/lib/performance-budget.mjs:58`). That check runs before the per-case `k` check. The shared case `flat|full|open|10` also has a different `k` (`initialize` 10000 in `base-s10-a.json:42`, 100000 in `runtime-report.json:36`) because the command does not lock `NEOSYRINGE_BENCH_K_FROM`. The thrown text is the shapes comparison, not `params mismatch: k`.

This is a tooling defect of the command. The same comparison done inside the stage J campaign, the full size-10 matrix against `ba192b4`, has no fail. `contributing/benchmarks/data/stage-j/final/budget-ba192b4-s10.txt` ends `verdict inconclusive`. The size-10 section of this page counts fail 0.
