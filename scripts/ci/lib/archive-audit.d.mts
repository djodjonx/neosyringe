export interface ImportFinding {
  readonly file: string;
  readonly specifier: string;
}

export interface LineFinding {
  readonly file: string;
  readonly line: number;
}

/** A runtime import that the audit lets through for one named package: what it is, how it is reached, and why. */
export interface AuditException {
  readonly package: string;
  readonly via: 'createRequire';
  readonly specifiers: readonly string[];
  readonly reason: string;
}

export interface AuditOptions {
  /** Defaults to `AUDIT_EXCEPTIONS`. An empty list audits the package with no exception. */
  readonly exceptions?: readonly AuditException[];
}

export interface ExceptedImport extends ImportFinding {
  readonly reason: string;
}

export interface PackedAudit {
  readonly undeclared: readonly ImportFinding[];
  readonly localPaths: readonly LineFinding[];
  readonly tooling: readonly ImportFinding[];
  readonly excepted: readonly ExceptedImport[];
  readonly scanned: { readonly files: number; readonly scripts: number; readonly imports: number };
}

export const TOOLING: readonly string[];
export const AUDIT_EXCEPTIONS: readonly AuditException[];
export function packageOf(specifier: string): string | undefined;
export function auditPackage(dir: string, options?: AuditOptions): PackedAudit;
export function assertPackedClean(dir: string, options?: AuditOptions): void;
