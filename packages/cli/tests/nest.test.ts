import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// #629 (MG-66), A10 on the command line: a cycle of nested partials is one error per place. Needs `pnpm build`.

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.mjs');

afterEach(removeProjects);

/** `X` and `Y` make a cycle inside `p1`; `A` of `p1` and `B` of `p2` make one across the two. */
const PARTIALS = `${NEO}export class A { a = 1; constructor(b: B) {} }
export class B { b = 1; constructor(a: A) {} }
export class X { x = 1; constructor(y: Y) {} }
export class Y { y = 1; constructor(x: X) {} }
export const p1 = definePartialConfig({ expects: [B], injections: [{ token: X }, { token: Y }, { token: A }] });
export const p2 = definePartialConfig({ expects: [A], injections: [{ token: B }] });
export const p = definePartialConfig({ extends: [p1, p2], injections: [] });
`;

const extending = (name: string): string => [
  NEO.trimEnd(),
  "import { p } from './partials.js';",
  `export const ${name} = defineBuilderConfig({ name: '${name}', extends: [p], injections: [] });`,
  '',
].join('\n');

describe('cycles of nested partials on the command line', () => {
  it('once per place', () => {
    const root = writeProject({ 'src/partials.ts': PARTIALS, 'src/one.ts': extending('One'), 'src/two.ts': extending('Two') });
    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; file: string; line: number; message: string }> };

    expect(report.errors.map(({ code, file, line, message }) => ({ code, file, line, message }))).toEqual([
      { code: 'NEO_CYCLE', file: 'src/partials.ts', line: 6, message: 'Circular dependency detected: X -> Y -> X' },
      { code: 'NEO_CYCLE', file: 'src/partials.ts', line: 7, message: 'Circular dependency detected: A -> B -> A' },
    ]);
  }, 60_000);
});

// #638 (MG-68): a singleton of a nested partial that captures a disposable transient.
describe('captures of nested partials on the command line', () => {
  it('nested capture once', () => {
    const partials = `${NEO}export class D { d = 1; dispose() {} }
export class S { s = 1; constructor(d: D) {} }
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
export const inner = definePartialConfig({ expects: [D], injections: [{ token: S }] });
export const outer = definePartialConfig({ extends: [inner], injections: [] });
`;
    const container = (name: string): string => [
      NEO.trimEnd(),
      "import { a, outer } from './partials.js';",
      `export const ${name} = defineBuilderConfig({ name: '${name}', extends: [a, outer], injections: [] });`,
      '',
    ].join('\n');
    const root = writeProject({ 'src/partials.ts': partials, 'src/one.ts': container('One'), 'src/two.ts': container('Two') });
    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; file: string; line: number }> };

    expect(report.errors.map(({ code, file, line }) => ({ code, file, line }))).toEqual([
      { code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED', file: 'src/partials.ts', line: 5 },
    ]);
  }, 60_000);

  // A listed partial is found by identity: the captor in one that an import renames is refused where the partial writes it.
  it('renamed listed partial', () => {
    const partials = `${NEO}export class D { d = 1; dispose() {} }
export class S { s = 1; constructor(d: D) {} }
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
export const inner = definePartialConfig({ expects: [D], injections: [{ token: S }] });
`;
    const container = [
      NEO.trimEnd(),
      "import { a, inner as other } from './partials.js';",
      "export const One = defineBuilderConfig({ name: 'One', extends: [a, other], injections: [] });",
      '',
    ].join('\n');
    const root = writeProject({ 'src/partials.ts': partials, 'src/one.ts': container });
    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

    const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; file: string; line: number }> };

    expect(report.errors.map(({ code, file, line }) => ({ code, file, line }))).toEqual([
      { code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED', file: 'src/partials.ts', line: 5 },
    ]);
  }, 60_000);
});
