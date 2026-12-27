// The version level a breaking core gives CLI and LSP, read in the changelogs release-please writes.

export interface Changelogs {
  core: string;
  cli: string;
  lsp: string;
}

export interface Section {
  version: string;
  /** The version of the section below, absent for a first release. */
  previous: string | undefined;
  body: string;
}

export function newestSection(_text: string): Section | undefined {
  return undefined;
}

export function releaseLevelFailures(_changelogs: Changelogs): string[] {
  return [];
}
