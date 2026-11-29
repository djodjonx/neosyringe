# Topic 16: the cost of overrideMany

What N `override()` calls cost next to one `overrideMany()` of the same N pairs, on a container with test overrides. This is a measure of one machine and one run. It is not a promise, and this page states what the numbers show once they are recorded, whatever they show.

## What is measured

`tests/bench/override-many-cost.mjs` builds each container with the Analyzer and the Generator of the built packages and refuses to start when that dist is older than `packages/core/src` (`tests/bench/override-many-cost.mjs:69`): run `pnpm build` first. The container is built with test overrides on (`tests/bench/override-many-cost.mjs:129`, the fifth argument of the `Generator`). Every case runs in a worker process of its own (`tests/bench/override-many-cost.mjs:174`, `tests/bench/override-many-worker.mjs`), so no case shares a JIT state with another.

The graph is a binary tree of `services` singleton classes: `S(i)` reads `S(2i+1)` and `S(2i+2)`, and `sum()` of `S0` counts every node. A mock is a leaf: the mocked leaf `k` answers `1000 + k`. Mocks are spread over the leaves. A mock count larger than the number of leaves is skipped, and the report lists it.

Two strategies, for the same pairs: `await override(token, factory)` once per mock, and one `await overrideMany(entries)`. A sample warms the graph (the root is resolved, so every instance is cached), then times the install, then times the first resolve of the root, which rebuilds what the install invalidated. Between samples `clearOverrides()` runs, outside the timing.

Before any sample, the worker checks its case: the root must answer `services + Σ(999 + k)` over the mocked leaves (`tests/bench/override-many-worker.mjs:33`). A container that answers another value stops the script with `the resolved value differs` (`tests/bench/override-many-worker.mjs:51`).

`--suite` runs the two strategies in a real vitest run (`tests/bench/override-many-cost.mjs:210`): `NEOSYRINGE_BENCH_SUITE_TESTS` (200) generated tests, each installs the mocks, resolves the root and calls `clearOverrides()`. The figure is the total of the durations of the tests, per strategy.

## Commands

```
pnpm build
node tests/bench/override-many-cost.mjs            # NEOSYRINGE_BENCH_SERVICES=100,1000,5000 NEOSYRINGE_BENCH_MOCKS=1,10,100
node tests/bench/override-many-cost.mjs --suite    # NEOSYRINGE_BENCH_SUITE_TESTS=200
```

`NEOSYRINGE_BENCH_SAMPLES` (5) and `NEOSYRINGE_BENCH_ROUNDS` (3) set the samples per round and the rounds. The report carries the git SHA and a dirty flag, the start and end time, the load average before and after, and the machine. Run it alone on the machine: check `uptime` before and after.

## Result

Not measured yet. No number of this page was produced by a run: the two commands above have to be run alone on a quiet machine, and their output pasted here with the machine, the Node version, the times and the load average the script prints. The guide (`docs/guide/`) then says what the numbers show; if the gain of `overrideMany` is negligible, it says so.
