# Size budget

CI fails a pull request that grows the minified bytes of the generated code per service.
The check is `scripts/ci/size-budget.mjs`. It runs in the required job `test-ci`, through `pnpm test:ci`
(`tests/ci/size-budget.test.ts`). It adds no job of its own.

## What it measures

`bytesPerService` = (`module.min` at size 1000 - `module.min` at size 100) / 900, in bytes per service,
rounded to 2 decimals. The shape is `flat`, the mode is `open`, for the profiles `full` and `minimal`.
`module.min` is the whole module of the bench, minified by esbuild (`tests/bench/runtime-cost.mjs`).
The slope drops the fixed code (fixtures, helpers, harness) and keeps what grows with the services.

The check runs the bench with `NEOSYRINGE_BENCH_SIZE_ONLY=1`: each case is built once, with no timing.
It fixes every input that moves the bytes: `SIZES=100,1000`, `SHAPES=flat`, `MODES=open`,
`PROFILES=full,minimal` and `RESOLVE_COUNT=1000`. It drops every `NEOSYRINGE_BENCH_*` of the caller
(`DISPATCH_LINEAR_MAX`, `OBSERVATION`, `BROKEN`, `CORE_ROOT` among them), so the value does not follow the shell.

The generator setting `NEOSYRINGE_BENCH_DISPATCH_LINEAR_MAX` moves the bytes. The default is 128 rows:
size 100 is on the linear cases and size 1000 is on the shared table. The slope counts that switch.
It is a property of the generator as it ships, not a noise.

## Budget

The budget is the constant `SIZE_BUDGET` in `scripts/ci/lib/size-budget.mjs`. It equals the measure below.
Do not raise it. A change that lowers the measure records the lower number in both places.

Measured with the second keys of a container (#574), 2026-12-27, esbuild 0.27.2. The bench builds with `debug` off,
so its members have short names. A container answers the other spelling of each token from one list, read on a miss.
It is paid for in the same output: a sync class singleton of a slotted table or of a large container reads and stores
`instances` through one expression and a static of the class, the numbered rows of consecutive slots are filled by one
loop, and a long list of `dispose()` calls has no test per slot (before: full 305.79, minimal 267.76). Such a slot
calls `?.dispose()`; the byte it adds is paid by the shorter member name `_neoErr` (#636): the measure did not move:

| Profile | module.min at 100 | module.min at 1000 | bytes per service |
|---|---|---|---|
| full | 41705 | 294819 | 281.24 |
| minimal | 38601 | 270983 | 258.20 |

A test refuses a budget above the measure of this table (`budgetProblems`).

## When it fails

The output has one line per profile: `<profile> measured=<x> budget=<y> diff=<x-y>`. Below the budget the
line ends with `record=<x>`: record that value in the constant and in the table.

Exit 2 is a bad input, never a pass. `SIZE_CASE_MISSING: <case>` names a case that is absent from the bench
report, in error, or without a finite `module.min`. The case is written as the bench writes it,
for example `flat|full|open|1000`.

## esbuild bump

The bytes depend on the esbuild version. An esbuild bump records new numbers: run
`node scripts/ci/size-budget.mjs` twice, check that both runs agree, then write the measure in the table and
in `SIZE_BUDGET` in the same pull request, with the new version in the line above.
