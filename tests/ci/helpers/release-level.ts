// The version level a breaking core gives CLI and LSP, read in the changelogs release-please writes.
import { satisfies } from './ranges';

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

export function newestSection(text: string): Section | undefined {
  const [newest, below] = [...text.matchAll(/^###? \[?(\d+\.\d+\.\d+)/gm)];
  if (newest === undefined) return undefined;
  return { version: newest[1] ?? '', previous: below?.[1], body: text.slice(newest.index, below?.index) };
}

function missing(name: string): string {
  return `neosyringe-${name}: the changelog has no version section`;
}

export function releaseLevelFailures(changelogs: Changelogs): string[] {
  const core = newestSection(changelogs.core);
  if (core === undefined) return [missing('core')];
  const breaks = /^### .*BREAKING CHANGES/m.test(core.body);
  return (['cli', 'lsp'] as const).flatMap((name) => {
    const section = newestSection(changelogs[name]);
    if (section === undefined) return [missing(name)];
    const { version, previous, body } = section;
    // The whole version: 4.3.1 is not 4.3.10.
    const bumps = [...body.matchAll(/neosyringe-core bumped to (\S+)/g)];
    const takesCore = bumps.some((found) => found[1] === core.version);
    if (!breaks || !takesCore || previous === undefined || !satisfies(version, `^${previous}`)) return [];
    const caret = `neosyringe-${name} ${version} after ${previous}: ^${previous} takes it`;
    return [`${caret}, and neosyringe-core ${core.version} breaks`];
  });
}
