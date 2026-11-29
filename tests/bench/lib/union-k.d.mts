/** One case key to the k of each metric (`create`, `warm-resolve`, ...). */
export interface KTable {
  readonly [caseKey: string]: { readonly [metric: string]: number };
}

/**
 * The larger k of each metric, per case, across every variant table.
 * A case or a metric that only one table has is kept.
 */
export function unionK(tables: readonly KTable[]): KTable;

/**
 * The union of `params.k` of runtime reports.
 * Two reports whose `params` differ in anything other than `k` are refused.
 */
export function unionReports(reports: readonly unknown[]): KTable;
