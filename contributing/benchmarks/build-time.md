# Build time

The wall time of a bundler build with the esbuild plugin of this repository, against the published plugin.
The bound is a ratio of at most 1.03 at 1000 and at 3000 services, with no more file reads than the baseline.
Nothing in CI fails on the ratio: a shared runner is too noisy for it.

## Run

```sh
pnpm build
pnpm bench:build
```

| Variable | Default | Meaning |
|---|---|---|
| `NEOSYRINGE_BUILD_BENCH_SIZES` | `1000,3000` | services of each cell, at least 5 each |
| `NEOSYRINGE_BUILD_BENCH_RUNS` | `5` | builds of each side at each size |
| `NEOSYRINGE_BUILD_BENCH_BASELINE` | none | a folder whose `node_modules` holds `@djodjonx/neosyringe-plugin` and `@djodjonx/neosyringe` |
| `NEOSYRINGE_BUILD_BENCH_REPORT` | `build-cost-report.json` | the JSON report |

With no baseline folder, the bench installs `@djodjonx/neosyringe-plugin@0.7.0` and `@djodjonx/neosyringe@0.4.0` with npm in a
temporary folder. It removes every folder it creates.

## Method

- **Graph**: `N` classes in 5 layers, one file per class. A class of a layer takes 3 classes of the layer under it in its constructor.
  `Root` takes every class of the last layer. One `defineBuilderConfig` registers the `N` classes and `Root`.
- **Sides**: the baseline is the published plugin, the candidate is `packages/unplugin/dist`. Both use the same esbuild and the same
  TypeScript version: the bench stops when the two sides load two versions. Both run the plugin with no option.
- **Runs**: one fresh process per build. The two sides are interleaved, and each goes first one time in two.
- **`wallMs`**: the time of the whole process, the load of the plugin and of TypeScript included.
- **`ratio`**: the median of the candidate over the median of the baseline.
- **`reads`**: the calls to `fs.readFileSync` during the esbuild build. A count does not move with the machine.

## Report

```json
{
  "cells": [
    {
      "services": 1000,
      "route": "esbuild plugin, classic binding",
      "wallMs": { "baseline": [986.9], "candidate": [970.3] },
      "baseline": "0.7.0",
      "ratio": 0.9832,
      "reads": { "baseline": 2941, "candidate": 2941 }
    }
  ]
}
```

## Measures

Apple M4 Max, Node 22.23.2, TypeScript 5.9.3, esbuild 0.27.2, five runs of each side, baseline 0.7.0 installed by the bench.
`main` is `6687bec8`. `candidate` is the change of issue #398.

| services | build | ratio | reads | baseline reads |
|---|---|---|---|---|
| 1000 | main | 1.086 | 2942 | 2941 |
| 1000 | candidate | 0.983 | 2941 | 2941 |
| 3000 | main | 1.125 | 8542 | 8541 |
| 3000 | candidate | 0.897 | 8541 | 8541 |

Median wall times of the candidate: 970 ms against 987 ms at 1000 services, 1927 ms against 2149 ms at 3000.

## CI

The job `Build benchmark` of `.github/workflows/benchmark.yml` runs `pnpm bench:build` and uploads the report as `build-benchmark`.
It runs every night on `main` and on `workflow_dispatch`, not on pull requests.
It is not a required check.
