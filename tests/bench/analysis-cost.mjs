/**
 * Analysis cost bench of the classic and the native binding. Not part of vitest and not part of `pnpm test`.
 *
 * usage: node tests/bench/analysis-cost.mjs [--json]
 *
 * Prints `AnalysisCost[]`: one row per binding (`typescript-classic`, `typescript-native`) and project (`golden`, `generated-<n>`),
 * with binding, project, files, analysisMs, compilerCalls, sessionOpenMs. `--json` prints the array as one JSON document; without it
 * the rows are a tab-separated table. What each field measures, the loader, and the repetitions are in tests/bench/lib/analysis-cost.mjs.
 * The budget of scripts/ci/analysis-budget.mjs reads the row of the large project from this output.
 */
import { REPETITIONS, WARMUPS, loadCompilers, measureAnalysisCost } from './lib/analysis-cost.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const unknown = args.filter((arg) => arg !== '--json');
if (unknown.length > 0) {
  console.error('usage: node tests/bench/analysis-cost.mjs [--json]');
  process.exit(2);
}

let loaded;
const stop = () => loaded?.dispose();
process.on('SIGINT', () => { stop(); process.exit(130); });
process.on('SIGTERM', () => { stop(); process.exit(143); });
try {
  loaded = await loadCompilers();
  const rows = await measureAnalysisCost(loaded, {});
  if (json) {
    console.log(JSON.stringify(rows, null, 2));
  } else {
    console.log(`# node ${process.version} reps ${REPETITIONS} warmup ${WARMUPS}`);
    console.log('# binding\tproject\tfiles\tanalysisMs\tcompilerCalls\tsessionOpenMs');
    for (const row of rows) {
      console.log([row.binding, row.project, row.files, row.analysisMs.toFixed(1), row.compilerCalls, row.sessionOpenMs.toFixed(1)].join('\t'));
    }
  }
} finally {
  stop();
}
