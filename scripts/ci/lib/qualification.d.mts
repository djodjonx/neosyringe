import type { CheckEvidence } from './evidence.mjs';
import type { RefusalCode } from './candidate.mjs';

export interface CommandContext {
  readonly candidate: string;
  readonly logsDir: string;
  readonly sourceSha?: string;
  readonly artifactSet?: string;
}

export interface QualificationCommand {
  readonly id: string;
  readonly group: 'default' | 'measure';
  readonly command: string;
  readonly args: (context: CommandContext) => string[];
  readonly env?: Readonly<Record<string, string>> | ((context: CommandContext) => Readonly<Record<string, string>>);
}

export interface CommandResult {
  readonly id: string;
  readonly command: string;
  readonly exitCode: number;
  readonly log: string;
  readonly logSha256: string;
  readonly sourceSha?: string;
  readonly artifactSet?: string;
}

export interface LedgerEntry {
  readonly id: string;
  readonly status: 'passed' | 'pending';
  readonly proof: readonly string[];
  readonly commands: readonly string[];
  readonly note?: string;
  readonly missing?: string;
}

export interface Ledger {
  readonly entries: readonly LedgerEntry[];
}

export interface Gap {
  readonly id: string;
  readonly code: RefusalCode;
  readonly message: string;
}

export interface QualificationInput {
  readonly ledger: Ledger;
  readonly results: readonly CommandResult[];
  readonly logsDir: string;
  readonly root: string;
  readonly sourceSha?: string;
  readonly artifactSet?: string;
}

export const REQUIRED_IDS: readonly string[];
export const EXTRA_PROOFS: readonly string[];
export const DOSSIER_MARKER: string;
export const WATCH_KINDS: readonly string[];
export const COMMANDS: readonly QualificationCommand[];
export const RELEASE_COMMANDS: readonly QualificationCommand[];
export const LOG_RULES: Readonly<Record<string, (text: string) => string | undefined>>;
export function runCommands(
  table: readonly QualificationCommand[],
  options: { cwd: string; logsDir: string; context?: CommandContext },
): CommandResult[];
export function proofProblem(root: string, ref: string): string | undefined;
export function commandsRunning(file: string): string[];
export function proofsNobodyRuns(ledger: Ledger): { id: string; ref: string }[];
export function isDossierTest(root: string, file: string): boolean;
export function dossierOnlyProofs(ledger: Ledger, root: string): { id: string; ref: string }[];
export function gapsOf(input: QualificationInput): Gap[];
export function evidenceFrom(input: QualificationInput & { sourceSha: string; artifactSet: string }): CheckEvidence[];
export function assertQualified(input: QualificationInput & { sourceSha: string; artifactSet: string }): void;
export function executedLedger(input: QualificationInput & { sourceSha: string; artifactSet: string }): Ledger;
export function assertReleaseQualified(input: {
  readonly results: readonly CommandResult[];
  readonly logsDir: string;
  readonly sourceSha: string;
  readonly artifactSet: string;
}): void;
