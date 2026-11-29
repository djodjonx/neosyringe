// The larger k of each metric, per case. A case that only one table has is kept.
// Two reports whose params differ in anything other than k are refused.

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function copyRow(row) {
  if (!isRecord(row)) throw new Error('missing batch k');
  const copy = {};
  for (const [metric, value] of Object.entries(row)) {
    if (!Number.isInteger(value) || value < 1) throw new Error('positive sizes required');
    copy[metric] = value;
  }
  return copy;
}

function pickLargerK(current, value) {
  return Math.max(current, value);
}

export function unionK(tables) {
  if (!Array.isArray(tables)) throw new Error('missing batch k');
  const merged = {};
  for (const table of tables) {
    if (!isRecord(table)) throw new Error('missing batch k');
    for (const [caseKey, row] of Object.entries(table)) {
      if (!Object.hasOwn(merged, caseKey)) {
        merged[caseKey] = copyRow(row);
        continue;
      }
      const target = merged[caseKey];
      const incoming = copyRow(row);
      for (const [metric, value] of Object.entries(incoming)) {
        const current = target[metric];
        target[metric] = current === undefined ? value : pickLargerK(current, value);
      }
    }
  }
  return merged;
}

function paramsAsideFromK(params) {
  const rest = { ...params };
  delete rest.k;
  return JSON.stringify(rest);
}

export function unionReports(reports) {
  if (!Array.isArray(reports) || reports.length === 0) throw new Error('params mismatch');
  let paramsText;
  const tables = [];
  for (const report of reports) {
    if (!isRecord(report) || !isRecord(report.params)) throw new Error('params mismatch');
    const text = paramsAsideFromK(report.params);
    if (paramsText === undefined) paramsText = text;
    else if (paramsText !== text) throw new Error('params mismatch');
    if (!isRecord(report.params.k)) throw new Error('missing batch k');
    tables.push(report.params.k);
  }
  return unionK(tables);
}
