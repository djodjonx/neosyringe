export interface ImportFinding {
  readonly file: string;
  readonly specifier: string;
}

export interface LineFinding {
  readonly file: string;
  readonly line: number;
}

export interface PackedAudit {
  readonly undeclared: readonly ImportFinding[];
  readonly localPaths: readonly LineFinding[];
  readonly tooling: readonly ImportFinding[];
  readonly scanned: { readonly files: number; readonly scripts: number; readonly imports: number };
}

export const TOOLING: readonly string[];
export function packageOf(specifier: string): string | undefined;
export function auditPackage(dir: string): PackedAudit;
export function assertPackedClean(dir: string): void;
