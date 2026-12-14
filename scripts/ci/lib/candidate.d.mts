export type RefusalCode =
  | 'INVALID_SOURCE_SHA'
  | 'NO_PACKAGES'
  | 'INVALID_PACKAGE_SET'
  | 'MIXED_SOURCE_SHA'
  | 'ARCHIVE_CHANGED'
  | 'UNVERIFIED_CHECK'
  | 'MISSING_LOG'
  | 'LOG_MISMATCH'
  | 'COMMAND_FAILED'
  | 'PENDING_EVIDENCE'
  | 'MISSING_EVIDENCE'
  | 'DOSSIER_ONLY_PROOF'
  | 'skip'
  | 'DIRTY_TREE'
  | 'UNDECLARED_IMPORT'
  | 'LOCAL_PATH'
  | 'TOOLING_IMPORT'
  | 'RECORDED_RESULTS';

export class QualificationRefused extends Error {
  readonly code: RefusalCode;
  constructor(code: RefusalCode, message: string);
}

export interface CandidatePackage {
  readonly name: string;
  readonly version: string;
  readonly sourceSha: string;
  readonly integrity: string;
  readonly file: string;
}

export interface CandidateManifest {
  readonly sourceSha: string;
  readonly packages: readonly CandidatePackage[];
}

export interface CandidatePackageBytes extends CandidatePackage {
  readonly bytes: Uint8Array;
}

export interface Candidate {
  readonly sourceSha: string;
  readonly packages: readonly CandidatePackageBytes[];
  readonly checks?: Readonly<Record<string, string>>;
  readonly manifestPath?: string;
}

export function integrityOf(bytes: Uint8Array | string): string;
export function verifyCandidate(candidate: Candidate, requiredChecks?: readonly string[]): true;
export function artifactSetOf(candidate: { readonly packages: readonly CandidatePackage[] }): string;
export function readCandidate(manifestPath: string): Candidate & { readonly manifestPath: string };
export function sourceShaOf(root: string): string;
export function packOnce(packageDir: string, destDir: string): { tarball: string; name: string; version: string };
