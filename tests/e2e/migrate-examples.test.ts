import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

// #183 part 2: the examples of "Migrate from another DI library" build with the real plugin and run with the real
// tsyringe and the real InversifyJS. No mock of either container. Needs a fresh `pnpm build` (executeFixture checks it).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const examplesDir = path.join(repoRoot, 'examples/migrate');
const PAGE = 'docs/guide/migrate-from-other-di.md';
/** The libraries as the harness loads them: the same module instance the generated code reads. */
const harnessRequire = createRequire(path.join(repoRoot, 'packages/neosyringe/package.json'));

function example(file: string): string {
  const full = path.join(examplesDir, file);
  expect(existsSync(full), `missing examples/migrate/${file}`).toBe(true);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

function page(): string {
  const full = path.join(repoRoot, PAGE);
  expect(existsSync(full), `missing ${PAGE}`).toBe(true);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

async function run(file: string): Promise<unknown> {
  const outcome = await executeFixture(example(file), { validation: 'strict' });
  expect(outcome, `${file}: ${JSON.stringify(outcome)}`).toMatchObject({ phase: 'ok', transformed: true });
  return outcome.phase === 'ok' ? outcome.value : undefined;
}

/** Only the guard that the example file is the one the page shows. */
function pageIncludes(file: string): void {
  expect(page()).toContain(`<<< @/../examples/migrate/${file}`);
}

function docsExamplesScript(): string {
  const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  return manifest.scripts['docs:examples'] ?? '';
}

afterEach(() => {
  harnessRequire('reflect-metadata');
  const { container } = harnessRequire('tsyringe') as { container: { reset(): void } };
  container.reset();
});

describe('the migrate examples', () => {
  it('the tsyringe example builds and resolves legacy and NeoSyringe services together', async () => {
    expect(docsExamplesScript()).toContain('tests/e2e/migrate-examples.test.ts');
    pageIncludes('tsyringe/container.ts');
    const source = example('tsyringe/container.ts');
    // The declaration is a constant, and the tokens come from the real tsyringe container.
    expect(source).toMatch(/^const \w+ = declareContainerTokens</m);
    expect(source).not.toMatch(/useContainer: declareContainerTokens/);
    expect(source).toContain("from 'tsyringe'");

    // `resolve(LegacyClass)` returns the tsyringe instance; a NeoSyringe service gets one through a factory.
    expect(await run('tsyringe/container.ts')).toEqual({
      validToken: true,
      wrongToken: false,
      sameInstance: true,
      greeting: 'console: hello John',
    });
  });

  // One build per case: the first build of the file also pays the first load of the plugin.
  it('the tsyringe phases example runs the four phases of the migration strategy', async () => {
    pageIncludes('tsyringe/phases.ts');
    expect(await run('tsyringe/phases.ts')).toEqual({
      phase1: true,
      phase2: true,
      phase3Moved: true,
      phase3Legacy: true,
      phase4: 'ServiceB',
    });
  });

  it('the InversifyJS example builds and resolves legacy and NeoSyringe services together', async () => {
    pageIncludes('inversify/container.ts');
    const source = example('inversify/container.ts');
    expect(source).toMatch(/^const \w+ = declareContainerTokens</m);
    expect(source).not.toMatch(/useContainer: declareContainerTokens/);
    expect(source).toContain("from 'inversify'");

    expect(await run('inversify/container.ts')).toEqual({
      sameInstance: true,
      rows: ['rows for orders'],
      report: 'rows for select * from orders',
    });
  });
});
