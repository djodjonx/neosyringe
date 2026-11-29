export interface ScopeCheck {
  readonly same: boolean;
  readonly released: boolean;
}

export interface ScopeReportRow {
  readonly case: string;
  readonly ns: number;
  readonly bytesPerOp: number;
}

export function verifyScopeFixture(): Promise<ScopeCheck>;

export function collectReport(options?: { readonly samples?: number }): Promise<readonly ScopeReportRow[]>;
