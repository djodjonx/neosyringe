# Cost of one library import: TypeScript 7.1.2 against 6.0.3

Issue #465. On TypeScript 7.1 the import filter of the plugin asked the same resolutions at every build, and each native
resolution loaded every file of the library.

## Setup

- Bench: `tests/bench/library-import.mjs`. An esbuild context over a small backend: one container and one service that calls zod
  4.1.12. zod and each TypeScript are installed in a temporary folder. It is in no suite and no CI gate.
- Builds, in one process: the first one, a rebuild with no edit, a rebuild after an edit of the service. Each row is the median
  of 5 processes, in milliseconds.
- Command: `pnpm build`, then `node tests/bench/library-import.mjs after 5`. The `before` rows are the same script on the `dist`
  of `66604367`.
- Machine: Apple M4 Max, Node v22.23.2, macOS. A shared machine: read the durations as indicative.

## Medians

| state | typescript | build | runs | median (ms) |
| --- | --- | --- | --- | --- |
| before | 6.0.3 | first | 5 | 334 |
| before | 6.0.3 | unedited | 5 | 89 |
| before | 6.0.3 | edited | 5 | 83 |
| before | 7.1.2 | first | 5 | 2120 |
| before | 7.1.2 | unedited | 5 | 2176 |
| before | 7.1.2 | edited | 5 | 2460 |
| after | 6.0.3 | first | 5 | 302 |
| after | 6.0.3 | unedited | 5 | 56 |
| after | 6.0.3 | edited | 5 | 51 |
| after | 7.1.2 | first | 5 | 343 |
| after | 7.1.2 | unedited | 5 | 174 |
| after | 7.1.2 | edited | 5 | 166 |

## 7.1.2 over 6.0.3, after

| build | ratio | limit |
| --- | --- | --- |
| first | 1.14 | 2 |
| unedited | 3.11 | 4 |
| edited | 3.25 | 4 |

The `before` and `after` rows come from two sessions on the shared machine.
