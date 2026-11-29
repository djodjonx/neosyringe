export interface ScopeCheck {
  readonly same: boolean;
  readonly released: boolean;
  /** True when a WeakRef to the input value is cleared after destroy, the scope still held. */
  readonly dropped: boolean;
}

export interface ScopeReportRow {
  readonly case: string;
  readonly ns: number;
  readonly bytesPerOp: number | null;
  /** Set when no sample had a finite byte count. */
  readonly reason?: string;
}

export function verifyScopeFixture(): Promise<ScopeCheck>;

/** Median of the finite samples. Null when none are finite. */
export function medianOf(samples: readonly number[]): number | null;

export function collectReport(options?: { readonly samples?: number }): Promise<readonly ScopeReportRow[]>;
