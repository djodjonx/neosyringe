import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type * as ts from 'typescript';
import { bundleApp, runBundle } from './helpers/t21-bundle';

// I5: a factory resolves only what its `dependencies` list. The strict build refuses a literal call that does not, at the
// call. Needs a fresh `pnpm build` (the plugin and the CLI are the built ones).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const CALL = 'ctx.resolve(A)';

function containerSource(dependencies: string): string {
  return `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class A { name = 'A'; }
export class B { constructor(readonly label: string) {} }
export class C { label: string; constructor(b: B) { this.label = 'C+' + b.label; } }
export const container = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: A },
    { token: B, useFactory: true, dependencies: ${dependencies}, provider: (ctx) => new B('B+' + ${CALL}.name) },
    { token: C },
  ],
});
`;
}

const APP = `import { container, C } from './container';
export function run(): string { return container.resolve(C).label; }
`;

/** 1-based line and column of the first `needle` in `text`. */
function positionOf(text: string, needle: string): { line: number; column: number } {
  const offset = text.indexOf(needle);
  expect(offset, `missing ${needle}`).toBeGreaterThanOrEqual(0);
  const before = text.slice(0, offset).split('\n');
  return { line: before.length, column: (before[before.length - 1] ?? '').length + 1 };
}

interface EsbuildFailure {
  errors?: Array<{ text: string; detail?: { analysisErrors?: Array<{ code?: string; origin: { start: number; length: number }; line: number; character: number }> } }>;
}

describe('I5 a factory resolves only what it declares', () => {
  const scratch: string[] = [];

  afterEach(() => {
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('plugin build fails at the call, declared variant prints C+B+A', async () => {
    let failure: EsbuildFailure | undefined;
    let bundled: string | undefined;
    try {
      bundled = (await bundleApp({ 'container.ts': containerSource('[]'), 'app.ts': APP })).code;
    } catch (error) {
      failure = error as EsbuildFailure;
    }
    expect(bundled, 'the build must stop before a bundle exists').toBeUndefined();
    const first = failure?.errors?.[0];
    expect(first?.text).toContain(
      "NEO_UNDECLARED_FACTORY_DEP: factory 'B' resolves 'A', which is not in its dependencies.",
    );
    const reported = first?.detail?.analysisErrors?.[0];
    expect(reported?.code).toBe('NEO_UNDECLARED_FACTORY_DEP');
    const source = containerSource('[]');
    expect(reported === undefined ? undefined : source.slice(reported.origin.start, reported.origin.start + reported.origin.length)).toBe(CALL);
    const expected = positionOf(source, CALL);
    expect(reported === undefined ? undefined : { line: reported.line + 1, column: reported.character + 1 }).toEqual(expected);

    const declared = await bundleApp({ 'container.ts': containerSource('[A]'), 'app.ts': APP });
    expect(await runBundle(declared.code)).toBe('C+B+A');
  }, 120_000);

  it('neosyringe-check exits 1 with code and position', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'i5-cli-'));
    scratch.push(dir);
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, lib: ['ES5'], types: [], skipLibCheck: true },
      include: ['src/**/*.ts'],
    }));
    const source = `
  import { defineBuilderConfig } from '@djodjonx/neosyringe';
  function defineBuilderConfig(config: any) { return config; }
  class A {}
  class B {}
  export const box = defineBuilderConfig({
    name: 'Box',
    injections: [
      { token: A },
      { token: B, useFactory: true, dependencies: [], provider: (ctx: any) => { ctx.resolve(A); return new B(); } },
    ],
  });
`;
    writeFileSync(path.join(dir, 'src/app.ts'), source);
    const call = positionOf(source, 'ctx.resolve(A)');

    const text = spawnSync(process.execPath, [cli], { cwd: dir, encoding: 'utf8' });
    expect(text.status).toBe(1);
    expect(text.stderr).toContain(`src/app.ts:${call.line}:${call.column} error NEO_UNDECLARED_FACTORY_DEP`);

    const json = spawnSync(process.execPath, [cli, '--json'], { cwd: dir, encoding: 'utf8' });
    const report = JSON.parse(json.stdout) as { ok: boolean; errors: Array<{ code: string; file: string; line: number; column: number }> };
    expect(json.status).toBe(1);
    expect(report.ok).toBe(false);
    expect(report.errors.filter((error) => error.code === 'NEO_UNDECLARED_FACTORY_DEP')).toEqual([
      expect.objectContaining({ file: 'src/app.ts', line: call.line, column: call.column }),
    ]);
  }, 60_000);
});
