import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Guards of topic 12 that read files: the pilot runs from the archives, and the packages and the scope helpers import
// nothing from Node. Needs a fresh `pnpm build` for the dist of the runtime package.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pilotSrc = path.join(repoRoot, 'examples/production-http/src');

function textOf(rel: string): string {
  const file = path.join(repoRoot, rel);
  expect(existsSync(file), `missing ${rel}`).toBe(true);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function filesUnder(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...filesUnder(full));
    else found.push(full);
  }
  return found;
}

/** The text of consumer-dist.mjs between the two markers of the pilot. */
function pilotBlock(): string {
  const text = textOf('scripts/ci/consumer-dist.mjs');
  const start = text.indexOf('// T12 pilot:');
  const end = text.indexOf('// end T12 pilot');
  expect(start, 'the pilot block of consumer-dist.mjs').toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end);
}

describe('T12 pilot guards', () => {
  it('T12-P19 consumer-dist builds and runs the pilot from the tarballs against the pinned report, never from a workspace source', () => {
    const block = pilotBlock();
    expect(block).toContain("path.join(root, 'examples/production-http/src')");
    expect(block).toContain('production-http.expected.json');
    expect(block).toContain("run(tsc, ['--noEmit', '-p', pilotConfig]");
    expect(block).toContain("bundleT21('pilot/src/smoke.ts'");
    expect(block).toContain('runBundled(');
    expect(block).toContain('isDeepStrictEqual(pilotReport, pilotExpected)');
    // The consumer resolves the packages in its own node_modules: no path to a package source of the repository.
    expect(block).not.toMatch(/paths\s*:/);
    expect(block).not.toMatch(/packages\//);
    expect(block).not.toContain('${root}');
  });

  it('T12-P20 the runtime package ships nothing that imports Node', () => {
    const dist = path.join(repoRoot, 'packages/neosyringe/dist');
    expect(existsSync(dist), 'run pnpm build').toBe(true);
    const imports = filesUnder(dist)
      .filter((file) => /\.(c|m)?js$/.test(file))
      .filter((file) => /node:|async_hooks|from ['"]http['"]|require\(['"]http['"]\)/.test(readFileSync(file, 'utf8')));
    expect(imports.map((file) => path.relative(repoRoot, file))).toEqual([]);
    expect(filesUnder(path.join(repoRoot, 'packages/neosyringe/src')).filter((file) => readFileSync(file, 'utf8').includes('node:'))).toEqual([]);
  });

  it('T12-P20 the scope helpers, the observation adapter and the containers of the pilot import nothing from Node', () => {
    const free = ['scope.ts', 'observation.ts', 'domain.ts', 'container.ts', 'ports.ts', 'manual.ts', 'shared/kit.ts'];
    for (const name of free) {
      expect(textOf(`examples/production-http/src/${name}`), name).not.toMatch(/from ['"]node:|require\(['"]node:|import ['"]node:/);
    }
    // The three files that serve HTTP are the only ones that do, and none of them reaches for async_hooks.
    for (const file of filesUnder(pilotSrc)) {
      expect(readFileSync(file, 'utf8'), path.relative(repoRoot, file)).not.toContain('async_hooks');
    }
  });
});
