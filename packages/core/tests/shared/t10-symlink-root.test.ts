import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveArtifactIdentity } from '../../src/analyzer/shared/artifactIdentity';
import { HashUtils } from '../../src/analyzer/shared/HashUtils';
import { declarationOrigin } from '../../src/analyzer/shared/tokenDescriptor';
import { TSContext } from '../../src/TSContext';

/**
 * Topic 10, build path. A project root spelled through a symlink (macOS `/var` is `/private/var`, a linked checkout)
 * and a file spelled by its real path are one project: the identity is relative to the root, never `../` out of it.
 */

const scratch: string[] = [];

afterEach(() => {
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A real project directory with `src/`, and a link to it from another directory. */
function linkedProject(): { real: string; link: string } {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t10-link-')));
  scratch.push(base);
  const real = path.join(base, 'real');
  mkdirSync(path.join(real, 'src'), { recursive: true });
  const link = path.join(base, 'link');
  symlinkSync(real, link, 'junction');
  return { real, link };
}

describe('T10 symlinked root', () => {
  it('T10-R2 a root reached through a symlink gives the identities of its real path', () => {
    const { real, link } = linkedProject();
    const file = path.join(real, 'src', 'logger.ts');
    const under = <T>(root: string, read: () => T): T => TSContext.runWithProjectRoot(root, read);
    expect(under(link, () => HashUtils.hashFilePath(file))).toBe(under(real, () => HashUtils.hashFilePath(file)));
    expect(under(link, () => declarationOrigin(file))).toBe('src/logger.ts');
    const identity = (root: string) => under(root, () => resolveArtifactIdentity({
      sourceFileName: file,
      defineBuilderConfigStart: 7,
      containerId: 'App',
    }));
    expect(identity(link).relativeFile).toBe('src/logger.ts');
    expect(identity(link)).toEqual(identity(real));
  });
});
