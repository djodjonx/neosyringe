import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DependencyGraph } from '../../src/analyzer/types';
import { Generator } from '../../src/generator/Generator';
import { artifactDescriptor, hashArtifactDescriptor, resolveArtifactIdentity } from '../../src/model/artifactIdentity';

// Issue #319. The generator names the container artifact from the root its host gives it (`identityOptions.root`), not
// from a global. Two roots over one source file give two keys; no root gives the unrooted key.

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A package with two project folders under it: the same source file has a different identity under each root. */
function workspace(): { one: string; two: string; file: string } {
  const base = mkdtempSync(path.join(tmpdir(), 'neosyringe-gen-root-'));
  scratch.push(base);
  const pack = path.join(base, 'pack');
  const one = path.join(pack, 'one');
  const two = path.join(pack, 'two');
  mkdirSync(path.join(one, 'src'), { recursive: true });
  mkdirSync(path.join(two, 'src'), { recursive: true });
  writeFileSync(path.join(pack, 'package.json'), JSON.stringify({ name: 'generator-root-pack' }));
  return { one, two, file: path.join(one, 'src', 'app.ts') };
}

function graphAt(file: string): DependencyGraph {
  return {
    nodes: new Map(),
    roots: [],
    buildOrder: [],
    containerId: 'App',
    sourceFileName: file,
    defineBuilderConfigStart: 5,
  } as unknown as DependencyGraph;
}

function suffixOf(graph: DependencyGraph, root: string | undefined): string | undefined {
  const code = new Generator(graph, {
    directSymbolNames: true,
    debugHelpers: false,
    testOverrides: false,
    emitter: 'reference',
    identity: root === undefined ? undefined : ({ root } as never),
  }).generate();
  return code.match(/class NeoContainer_([0-9a-f]{24})/)?.[1];
}

function expectedKey(file: string, root: string | undefined): string {
  const identity = resolveArtifactIdentity({ sourceFileName: file, defineBuilderConfigStart: 5, containerId: 'App' }, root);
  return hashArtifactDescriptor(artifactDescriptor(identity));
}

describe('generator root, issue #319', () => {
  it('the artifact key follows identityOptions.root', () => {
    const { one, two, file } = workspace();
    const graph = graphAt(file);

    const rootedOne = suffixOf(graph, one);
    const rootedTwo = suffixOf(graph, two);
    const unrooted = suffixOf(graph, undefined);

    expect(rootedOne).toBe(expectedKey(file, one));
    expect(rootedTwo).toBe(expectedKey(file, two));
    expect(unrooted).toBe(expectedKey(file, undefined));
    expect(new Set([rootedOne, rootedTwo, unrooted]).size).toBe(3);
  });
});
