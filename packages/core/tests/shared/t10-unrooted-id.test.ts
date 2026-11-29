import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { artifactDescriptor, artifactId, resolveArtifactIdentity } from '../../src/analyzer/shared/artifactIdentity';
import { TSContext } from '../../src/TSContext';

/**
 * Topic 10, identity outside every root. A container file that sits outside the project root and its package
 * keeps a distinct identity, but the descriptor that is hashed and printed holds no absolute path of the machine.
 */

const scratch: string[] = [];

afterEach(() => {
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function projectRoot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-t10-u1-'));
  scratch.push(dir);
  return dir;
}

describe('T10 unrooted identity', () => {
  it('T10-U1 an id outside every root has no absolute path and two files differ', () => {
    const project = projectRoot();
    const resolve = (sourceFileName: string) => TSContext.runWithProjectRoot(project, () => resolveArtifactIdentity({
      sourceFileName,
      defineBuilderConfigStart: 3,
      containerId: 'App',
    }));
    const left = resolve('/abs/left/Widget.ts');
    const right = resolve('/abs/right/Widget.ts');
    // the file name stays readable, the directory is a hash
    expect(left.relativeFile).toMatch(/^unrooted:Widget\.ts:[0-9a-f]{16}$/);
    expect(artifactDescriptor(left)).not.toContain('/abs/left');
    expect(right.relativeFile).not.toBe(left.relativeFile);
    expect(artifactId(right)).not.toBe(artifactId(left));
    // one file, several spellings, one identity
    expect(resolve('/abs/left/Widget.ts?v=2').relativeFile).toBe(left.relativeFile);
    expect(resolve('/abs/other/../left/Widget.ts').relativeFile).toBe(left.relativeFile);
    const back = resolve('C:\\proj\\a.ts');
    expect(back.relativeFile).toMatch(/^unrooted:a\.ts:[0-9a-f]{16}$/);
    expect(resolve('C:/proj/a.ts').relativeFile).toBe(back.relativeFile);
  });
});
