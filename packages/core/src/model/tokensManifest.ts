/** Protocol v1. A manifest is generated, never hand-edited. */
export const TOKENS_MANIFEST_SCHEMA_VERSION = 1;

export interface TokenManifestTypeExport {
  exportPath: string;
  exportName: string;
}

export interface TokenManifestEntry {
  exportPath: string;
  exportName: string;
  runtimeKey: string;
  descriptor: string;
  typeExport?: TokenManifestTypeExport;
}

export interface TokensManifest {
  schemaVersion: number;
  packageName: string;
  contractVersion: string;
  tokens: TokenManifestEntry[];
}
