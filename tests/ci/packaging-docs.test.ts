import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// A9: RELEASE.md states the rule of the plugin peer, compatibility.md states where node10 is supported.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

/** The lines of `text` that contain every one of `words`. */
function lineWith(text: string, ...words: string[]): string[] {
  return text.split('\n').filter((line) => words.every((word) => line.includes(word)));
}

describe('packaging docs', () => {
  it('RELEASE.md states the peer rule and compatibility.md states node10 on TypeScript 5.9', () => {
    const release = read('RELEASE.md');
    // the peer is written `workspace:^` in the source and becomes the caret range of the runtime version at pack time
    expect(lineWith(release, 'peerDependencies', 'workspace:^', '@djodjonx/neosyringe`'), 'RELEASE.md peer rule').toHaveLength(1);
    expect(lineWith(release, 'pnpm pack', 'caret'), 'RELEASE.md pack rule').not.toHaveLength(0);
    expect(lineWith(release, 'à la main'), 'RELEASE.md no hand edit').not.toHaveLength(0);
    expect(lineWith(release, '0.x', 'minor'), 'RELEASE.md runtime minor on 0.x').not.toHaveLength(0);
    const compatibility = read('contributing/release/compatibility.md');
    expect(lineWith(compatibility, 'node10', 'typesVersions', 'TypeScript 5.9', 'TypeScript 6', 'TS5107'), 'compatibility.md node10').toHaveLength(1);
    expect(lineWith(compatibility, '@djodjonx/neosyringe-plugin', 'peer', '@djodjonx/neosyringe`'), 'compatibility.md plugin peer').not.toHaveLength(0);
  });
});
