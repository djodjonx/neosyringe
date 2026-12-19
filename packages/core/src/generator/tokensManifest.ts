import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TokenManifestEntry, TokensManifest } from '../model/tokensManifest';
import { TOKENS_MANIFEST_SCHEMA_VERSION } from '../model/tokensManifest';

export interface WriteTokensManifestInput {
  /** The entries `collectTokenEntries` (analyzer) read from the program, already sorted. */
  entries: readonly TokenManifestEntry[];
  /** The package the manifest describes: its `package.json` names it. */
  packageRoot: string;
  /** Explicit token contract. Independent of package.json `version`. */
  contractVersion: string;
}

function packageNameOf(packageRoot: string): string {
  const parsed: unknown = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const name = parsed && typeof parsed === 'object' && 'name' in parsed ? parsed.name : undefined;
  if (typeof name !== 'string' || name === '') throw new Error('missing package name');
  return name;
}

/**
 * Writes protocol v1 from the entries of the exported `useInterface` calls. `contractVersion` is required.
 * It reads no program: the analyzer collected the entries.
 */
export function writeTokensManifest(input: WriteTokensManifestInput): TokensManifest {
  if (input.contractVersion === '') {
    throw new Error('NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version');
  }
  return {
    schemaVersion: TOKENS_MANIFEST_SCHEMA_VERSION,
    packageName: packageNameOf(input.packageRoot),
    contractVersion: input.contractVersion,
    tokens: input.entries.map((entry) => ({ ...entry })),
  };
}
