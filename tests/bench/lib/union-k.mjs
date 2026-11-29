// The larger k is what a campaign must lock. This copy keeps the smaller one:
// tests/ci/bench-union-k.test.ts pins the larger k and fails here until that is true.

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function unionK(tables) {
  if (!Array.isArray(tables)) throw new Error('missing batch k');
  const merged = {};
  for (const table of tables) {
    if (!isRecord(table)) throw new Error('missing batch k');
    for (const [caseKey, row] of Object.entries(table)) {
      if (!isRecord(row)) throw new Error('missing batch k');
      if (!Object.hasOwn(merged, caseKey)) {
        merged[caseKey] = {};
      }
      const target = merged[caseKey];
      for (const [metric, value] of Object.entries(row)) {
        if (!Number.isInteger(value) || value < 1) throw new Error('positive sizes required');
        const current = target[metric];
        target[metric] = current === undefined ? value : Math.min(current, value);
      }
    }
  }
  return merged;
}

export function unionReports() {
  throw new Error('params mismatch');
}
