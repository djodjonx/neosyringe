import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  resolveArtifactIdentity,
  type ArtifactIdentity,
  type ArtifactSource,
} from '../../src/analyzer/shared/artifactIdentity';

// A6: the identity takes the root it is given, and reads none from elsewhere. This file reads it through the path of
// `analyzer/shared`, which re-exports the one of `src/model`.
const resolveAt: (input: ArtifactSource, root: string | undefined) => ArtifactIdentity = resolveArtifactIdentity;

const scratch: string[] = [];

function keep(dir: string): string {
  scratch.push(dir);
  return dir;
}

describe('artifact identity root', () => {
  afterEach(() => {
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('the identity follows the given root, not the ambient one', () => {
    const base = keep(mkdtempSync(path.join(tmpdir(), 'neosyringe-model-root-')));
    const pack = path.join(base, 'pack');
    const one = path.join(pack, 'one');
    const two = path.join(pack, 'two');
    mkdirSync(path.join(one, 'src'), { recursive: true });
    mkdirSync(path.join(two, 'src'), { recursive: true });
    writeFileSync(path.join(pack, 'package.json'), JSON.stringify({ name: 'model-root-pack' }));

    // A file of the package: `projectId` names the directory of the root inside the package.
    const inPackage = resolveAt(
      { sourceFileName: path.join(one, 'src', 'app.ts'), defineBuilderConfigStart: 5, containerId: 'App' },
      one,
    );
    expect(inPackage.projectId).toBe('model-root-pack#one');
    expect(inPackage.relativeFile).toBe('one/src/app.ts');

    // A file of no package: `relativeFile` is relative to the root, whichever root the ambient context holds.
    const bare = path.join(base, 'bare');
    mkdirSync(path.join(bare, 'src'), { recursive: true });
    const inRoot = resolveAt(
      { sourceFileName: path.join(bare, 'src', 'app.ts'), defineBuilderConfigStart: 5, containerId: 'App' },
      bare,
    );
    expect(inRoot.projectId).toBe('local');
    expect(inRoot.relativeFile).toBe('src/app.ts');

    // No root given: nothing is read from elsewhere, the identity is the one of an unrooted caller.
    const unrooted = resolveAt(
      { sourceFileName: path.join(two, 'src', 'app.ts'), containerId: 'App' },
      undefined,
    );
    expect(unrooted.projectId).toBe('model-root-pack');
  });
});
