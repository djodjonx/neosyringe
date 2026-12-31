import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { neoSyringePlugin } from '../src/index';
import { NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// #629, #628: the check and the build give the same errors for nested partials written in other files. Needs `pnpm build`.

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../cli/dist/index.mjs');

afterEach(removeProjects);

interface Place { code: string | undefined; file: string; line: number; column: number; message: string }

/** What the command line reports. */
function checked(root: string): Place[] {
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const report = JSON.parse(ran.stdout) as { errors: Place[] };
  return report.errors.map(({ code, file, line, column, message }) => ({ code, file, line, column, message }));
}

/** The errors a Vite build of the plugin stops the transform of `name` with. */
function built(root: string, name: string): Place[] {
  const plugin = neoSyringePlugin.vite({ project: `${root}/tsconfig.json` });
  const context = { meta: { watchMode: true }, addWatchFile: () => {} };
  const hook = (hookName: string, args: unknown[]): unknown => {
    const found: unknown = Reflect.get(plugin, hookName);
    return typeof found === 'function' ? Reflect.apply(found, context, args) : undefined;
  };
  const file = `${root}/${name}`;
  try {
    hook('buildStart', [{}]);
    hook('transform', [readFileSync(file, 'utf8'), file]);
    return [];
  } catch (error) {
    const found = (error as { analysisErrors?: AnalysisError[] }).analysisErrors;
    if (found === undefined) return [{ code: undefined, file: '', line: 0, column: 0, message: String(error) }];
    return found.map((item) => ({
      code: item.code,
      file: path.relative(root, item.origin.file).replace(/\\/g, '/'),
      line: item.line + 1,
      column: item.character + 1,
      message: item.message,
    }));
  } finally {
    hook('closeWatcher', []);
  }
}

const file = (...written: string[]): string => `${NEO}${written.join('\n')}\n`;
const PAIR = 'export class A { a = 1; constructor(b: B) {} }\nexport class B { b = 1; constructor(a: A) {} }';
const P1 = 'export const p1 = definePartialConfig({ expects: [B], injections: [{ token: A }] });';
const P2 = 'export const p2 = definePartialConfig({ expects: [A], injections: [{ token: B }] });';
const CYCLE = { code: 'NEO_CYCLE', message: 'Circular dependency detected: A -> B -> A' };

describe('nested partials in other files', () => {
  it('unmet files', () => {
    const root = writeProject({
      'src/partials.ts': file(
        'export class B {}',
        'const p0 = definePartialConfig({ expects: [B], injections: [] });',
        'export const p = definePartialConfig({ extends: [p0], injections: [] });',
      ),
      'src/container.ts': file("import { p } from './partials.js';", "export const c = defineBuilderConfig({ name: 'C', extends: [p], injections: [] });"),
    });
    const unmet = {
      code: undefined,
      file: 'src/container.ts',
      line: 3,
      column: 18,
      message: "Missing token: 'B' is declared in 'p0.expects' but is not provided by this builder or its parent container.",
    };
    const check = checked(root);
    const build = built(root, 'src/container.ts');

    // The command line gives its stable code to an error the analyzer lists without one.
    expect({ check: check.map(({ code: _, ...place }) => place), build }).toEqual({
      check: [{ file: unmet.file, line: unmet.line, column: unmet.column, message: unmet.message }],
      build: [unmet],
    });
  }, 60_000);

  it('cycle files', () => {
    const root = writeProject({
      'src/partials.ts': file(PAIR, P1, P2, 'export const p = definePartialConfig({ extends: [p1, p2], injections: [] });'),
      'src/container.ts': file("import { p } from './partials.js';", "export const c = defineBuilderConfig({ name: 'C', extends: [p], injections: [] });"),
    });
    const cycle = { ...CYCLE, file: 'src/partials.ts', line: 5, column: 68 };

    expect({ check: checked(root), build: built(root, 'src/container.ts') }).toEqual({ check: [cycle], build: [cycle] });
  }, 60_000);

  it('one of pair', () => {
    const root = writeProject({
      'src/y.ts': file(PAIR, P1, P2, "export const y = defineBuilderConfig({ name: 'Y', extends: [p1, p2], injections: [] });"),
      'src/x.ts': file(
        // `p2` holds the registration the cycle of `y` is reported at.
        "import { A, p2 } from './y.js';",
        'class Leaf { a = 2; }',
        "export const x = defineBuilderConfig({ name: 'X', extends: [p2], injections: [{ token: A, provider: Leaf }] });",
      ),
    });
    const cycle = { ...CYCLE, file: 'src/y.ts', line: 5, column: 68 };

    expect({ check: checked(root), x: built(root, 'src/x.ts'), y: built(root, 'src/y.ts') }).toEqual({ check: [cycle], x: [], y: [cycle] });
  }, 60_000);

  const TRANSIENT = [
    'export class D { d = 1; dispose() {} }',
    'export class S { constructor(readonly d: D) {} }',
    "export const part = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });",
    'export default part;',
  ];
  const holder = (imported: string, name: string): string =>
    file(imported, `export const c = defineBuilderConfig({ name: 'C', extends: [${name}], injections: [{ token: S }] });`);
  // A listed partial is found by identity, whatever name `extends` writes it under: the capture of its transient is refused.
  const AS_LISTED: Array<[shape: string, files: Record<string, string>, line: number, column: number]> = [
    ['renamed', { 'src/container.ts': holder("import { part as other, S } from './p.js';", 'other') }, 3, 82],
    ['default import', { 'src/container.ts': holder("import other, { S } from './p.js';", 'other') }, 3, 82],
    ['same name in two files', {
      'src/a.ts': file('export const part = definePartialConfig({ injections: [] });'),
      'src/container.ts': holder("import { part as empty } from './a.js';\nimport { part as other, S } from './p.js';", 'empty, other'),
    }, 4, 89],
    ['listed by the parent', {
      'src/k.ts': file("import { part as other } from './p.js';", "export const k = defineBuilderConfig({ name: 'K', extends: [other], injections: [] });"),
      'src/container.ts': file(
        "import { k } from './k.js';",
        "import { S } from './p.js';",
        "export const c = defineBuilderConfig({ name: 'C', useContainer: k, injections: [{ token: S }] });",
      ),
    }, 4, 81],
  ];

  it.each(AS_LISTED)('listed partial, %s', (_, files, line, column) => {
    const root = writeProject({ 'src/p.ts': file(...TRANSIENT), ...files });
    const captured = {
      code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED',
      file: 'src/container.ts',
      line,
      column,
      message: "NEO_DISPOSABLE_TRANSIENT_CAPTURED: container 'C' singleton 'S' captures disposable transient 'D'. A transient is "
        + 'owned by the caller and is never closed by the container. Register it as a singleton, or construct it inside the '
        + "singleton and close it from that service's own dispose.",
    };

    expect({ check: checked(root), build: built(root, 'src/container.ts') }).toEqual({ check: [captured], build: [captured] });
  }, 60_000);

  it('nested factory', () => {
    const root = writeProject({
      'src/p.ts': file(
        // `src/container.ts` cannot name `Foo`: the check of a listed factory refuses the class written here.
        'class Foo {}',
        'export class Bar { constructor(readonly foo: unknown) {} }',
        'const p0 = definePartialConfig({ injections: [{ token: useInterface<Foo>(), provider: Foo },',
        '  { token: Bar, useFactory: true, provider: (r) => new Bar(r.resolve(useInterface<Foo>())), dependencies: [Foo] }] });',
        'export const p = definePartialConfig({ extends: [p0], injections: [] });',
      ),
      'src/container.ts': file("import { p } from './p.js';", "export const c = defineBuilderConfig({ name: 'C', extends: [p], injections: [] });"),
    });

    expect({ check: checked(root), build: built(root, 'src/container.ts') }).toEqual({ check: [], build: [] });
  }, 60_000);
});
