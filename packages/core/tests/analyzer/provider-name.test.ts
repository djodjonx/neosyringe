import { createRequire } from 'node:module';
import * as ts from 'typescript';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/index';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding } from '../../src/bindings/typescript-native';
import type { ProgramView } from '../../src/compiler';
import { containerFile, didYouMean, NO_SUCH_NAME, removeProjects, unresolvedNameAt, writeProject } from '../helpers/unresolvedProject';

/** #637: a class named by a name that holds no value at run time is refused, at the registration or at the call. */

const TIMEOUT = 120_000;

/** One version of the compiler adds the resolution mode to the module it names, another does not. */
const RESOLUTION_MODE = ', { with: { "resolution-mode": "import" } }';

let native: NativeBinding;
beforeAll(async () => {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  const { version } = createRequire(import.meta.url)('typescript-native/package.json') as { version: string };
  native = createNativeBinding({ sync, ast, is, fs, version });
});
afterAll(() => native.close());

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

/** The errors of the project on each binding: its code, its reason, its place and its message, sorted by place. */
function expectOnBoth(root: string, expected: readonly unknown[]): void {
  for (const [kind, binding] of [['classic', createClassicBinding(ts)], ['native', native]] as const) {
    const view = binding.openView(binding.resolveProject({ cwd: root }));
    opened.push(view);
    const found = new Analyzer(view, { root, validation: 'strict' }).extractAllErrors()
      .map((error) => ({ code: error.code, reason: error.context?.reason, at: `${error.line + 1}:${error.character + 1}`, message: error.message.replace(RESOLUTION_MODE, '') }))
      .sort((left, right) => left.at.localeCompare(right.at, 'en', { numeric: true }));
    expect(found, kind).toEqual(expected);
  }
}

/** Line and column of the first `text` in `source`. */
function placeOf(source: string, text: string): string {
  const before = source.slice(0, source.indexOf(text)).split('\n');
  return `${before.length}:${before.at(-1)!.length + 1}`;
}

/** The refusal of the call or element `at`, whose name `name` is written in `source`. */
function refused(source: string, at: string, name: string, reason: string, start = source.indexOf(name)) {
  return {
    code: 'NEO_TOKEN_UNSUPPORTED',
    reason: 'undeclared-name',
    at: placeOf(source, at),
    message: unresolvedNameAt('src/main.ts', source, name, start, reason),
  };
}

const typeOnly = (source: string, at: string) => ({
  code: 'NEO_TOKEN_UNSUPPORTED',
  reason: 'type-only-class',
  at: placeOf(source, at),
  message: "NEO_TOKEN_UNSUPPORTED: type-only-class 'A' is imported as a type only, so this name holds no class at run time.",
});

const R = 'export class Reel { run(): number { return 1; } }\nexport class Other {}\n';
const APP = containerFile(["import { Reel } from './r.js';"], ['{ token: Reel }'], 'app');

/** `main.ts` over the container of `app.ts`: its imports, then its statements. */
const main = (...lines: readonly string[]): string => ["import { app } from './app.js';", ...lines, ''].join('\n');
const project = (text: string, files: Record<string, string> = {}): string =>
  writeProject({ 'src/r.ts': R, 'src/app.ts': APP, 'src/main.ts': text, ...files });

describe('a name with no value at run time', { timeout: TIMEOUT }, () => {
  it('A1 stale types', () => {
    const source = containerFile(
      ["import { Reell } from './s.js';", '// @ts-ignore', "import { Gone } from './s.js';", 'interface Base { run(): number }', 'interface Port { run(): number }'],
      ['{ token: useInterface<Base>(), provider: Reell }', '{ token: useInterface<Port>(), provider: Gone }'],
    );
    const root = writeProject({
      'src/s.js': 'export class Reel { run() { return 1; } }\nexport class Reell extends Reel {}\nexport class Gone extends Reel {}\n',
      'src/s.d.ts': 'export declare class Reel { run(): number; }\n',
      'src/main.ts': source,
    });
    const refusal = (at: string, name: string, reason: string) => ({
      code: 'NEO_CONFIG_UNSUPPORTED',
      reason: 'undeclared-name',
      at: placeOf(source, at),
      message: unresolvedNameAt('src/main.ts', source, name, source.indexOf(name), reason).replace('NEO_TOKEN_UNSUPPORTED', 'NEO_CONFIG_UNSUPPORTED'),
    });

    expectOnBoth(root, [
      refusal('{ token: useInterface<Base>(), provider: Reell', 'Reell', didYouMean('./s.js', 'Reell', 'Reel')),
      refusal('{ token: useInterface<Port>(), provider: Gone', 'Gone', NO_SUCH_NAME),
    ]);
  });

  it('A2 other forms', () => {
    const source = main(
      "import * as ns from './r.js';",
      "import { Reell } from './r.js';",
      'const K = Reell;',
      'export const one = app.resolve(ns.Reell);',
      'export const two = app.resolve(K);',
      'export const three = app.resolve(Zzz);',
    );
    const missing = didYouMean('./r.js', 'Reell', 'Reel');
    const root = project(source);

    expectOnBoth(root, [
      // The name is written at the call: it is what the compiler reports.
      refused(source, 'app.resolve(ns', 'Reell',
        `Property 'Reell' does not exist on type 'typeof import("${root}/src/r")'. Did you mean 'Reel'?`,
        source.indexOf('ns.Reell') + 3),
      refused(source, 'app.resolve(K', 'Reell', missing),
      refused(source, 'app.resolve(Zzz', 'Zzz', 'The name is not declared or imported here.'),
    ]);
  });

  it('A2 type only name', () => {
    const source = main(
      "import { Base } from './base.js';",
      "import type { Base as T } from './base.js';",
      'interface Local {}',
      'type Alias = string;',
      'export const one = app.resolve(Base);',
      'export const two = app.resolve(T);',
      'export const three = app.resolveAll(Local);',
      'export const four = app.resolveMany([Alias]);',
    );
    const named = (at: string, name: string, column = 0) => {
      const [row, start] = placeOf(source, at).split(':').map(Number);
      return {
        code: 'NEO_TOKEN_UNSUPPORTED',
        reason: 'type-only-name',
        at: `${row}:${start! + column}`,
        message: `NEO_TOKEN_UNSUPPORTED: type-only-name '${name}' is declared as a type only, so this name holds no value at run time.`,
      };
    };

    expectOnBoth(project(source, { 'src/base.ts': 'export interface Base { run(): number }\n' }), [
      named('app.resolve(Base', 'Base'),
      named('app.resolve(T', 'T'),
      named('app.resolveAll', 'Local'),
      named('app.resolveMany', 'Alias', 'app.resolveMany(['.length),
    ]);
  });

  it('A5 wrong names', () => {
    const source = main(
      "import { Reel } from './r.js';",
      "import { Reell } from './r.js';",
      'export const all = app.resolveAll(Reell);',
      'export const many = app.resolveMany([Reel, Reell, Zzz]);',
      'app.override(Reell, () => new Reel());',
      'app.overrideMany([[Reell, () => new Reel()]]);',
    );
    const missing = didYouMean('./r.js', 'Reell', 'Reel');
    const at = (text: string, name: string, reason: string) => ({ ...refused(source, text, name, reason), at: placeOf(source, text) });
    const element = (line: string, offset: number) => {
      const [row, column] = placeOf(source, line).split(':').map(Number);
      return `${row}:${column! + offset}`;
    };

    expectOnBoth(project(source), [
      at('app.resolveAll', 'Reell', missing),
      { ...at('app.resolveMany', 'Reell', missing), at: element('app.resolveMany([Reel, Reell', 'app.resolveMany([Reel, '.length) },
      { ...at('app.resolveMany', 'Zzz', 'The name is not declared or imported here.'), at: element('app.resolveMany([Reel, Reell', 'app.resolveMany([Reel, Reell, '.length) },
      at('app.override(', 'Reell', missing),
      { ...at('app.overrideMany', 'Reell', missing), at: element('app.overrideMany([[', 'app.overrideMany([['.length) },
    ]);
  });

  it('A5 type only', () => {
    const source = main(
      "import type { Reel as A } from './r.js';",
      "import { Reel } from './r.js';",
      'export const all = app.resolveAll(A);',
      'export const many = app.resolveMany([Reel, A]);',
      'app.override(A, () => new Reel());',
      'app.overrideMany([[A, () => new Reel()]]);',
    );
    const after = (line: string) => {
      const [row, column] = placeOf(source, line).split(':').map(Number);
      return { ...typeOnly(source, line), at: `${row}:${column! + line.length}` };
    };

    expectOnBoth(project(source), [
      typeOnly(source, 'app.resolveAll'),
      after('app.resolveMany([Reel, '),
      typeOnly(source, 'app.override('),
      after('app.overrideMany([['),
    ]);
  });

  it('A7 accepted', () => {
    const accepted = main(
      "import { Thing } from 'shorty';",
      "import * as shorty from 'shorty';",
      "import * as stars from './star.js';",
      "import { Legacy } from './legacy.js';",
      "import { Again } from './barrel.js';",
      "import { Other } from './barrel.js';",
      "import Def from './def.js';",
      "import * as ns from './r.js';",
      "import type { Base } from './base.js';",
      "import { useInterface } from '@djodjonx/neosyringe';",
      'const K = ns.Reel;',
      'export const a = () => [app.resolve(Thing), app.resolve(shorty.Other), app.resolve(Legacy)];',
      'export const b = () => [app.resolve(Again), app.resolve(Other), app.resolve(Def), app.resolve(ns.Reel), app.resolve(K)];',
      'export const c = () => app.resolve(useInterface<Base>());',
      'export const s = () => [app.resolve(stars.sub.Reel), app.resolve(stars.sub.deep.Reel)];',
    );
    const app = containerFile(
      [
        "import { Reel } from './r.js';",
        "import { Reell } from './r.js';",
        "import { Legacy } from './legacy.js';",
        "import Def from './def.js';",
        "import type { Base } from './base.js';",
        'interface Held { run(): unknown }',
        'interface Made {}',
        'interface Kept {}',
      ],
      [
        '{ token: Reel }',
        '{ token: Def }',
        '{ token: useInterface<Base>(), provider: Reel }',
        '{ token: useInterface<Held>(), provider: Legacy }',
        '{ token: useInterface<Made>(), useFactory: true, dependencies: [], provider: () => new Reell() }',
        "{ token: useInterface<Kept>(), useValue: Reell }",
      ],
      'app',
    );
    const files = {
      'src/app.ts': app,
      'src/shorty.d.ts': "declare module 'shorty';\n",
      'src/star.ts': "export * as sub from 'shorty';\n",
      'src/legacy.js': 'export class Legacy { run() { return 1; } }\n',
      'src/barrel.ts': "export { Reel as Again } from './r.js';\nexport * from './r.js';\n",
      'src/def.ts': 'export default class Def {}\n',
      'src/base.ts': 'export interface Base { run(): number }\n',
    };
    const registered = ["import { Reel as Real } from './r.js';", 'export const d = () => app.resolve(Real);'];
    const wrong = "import { Reell } from './r.js';";

    const control = main(...registered, wrong, 'export const e = () => app.resolve(Reell);');
    expectOnBoth(project(control, files), [refused(control, 'app.resolve(Reell)', 'Reell', didYouMean('./r.js', 'Reell', 'Reel'), control.indexOf('Reell'))]);
    for (const [kind, binding] of [['classic', createClassicBinding(ts)], ['native', native]] as const) {
      const root = project(accepted, files);
      const view = binding.openView(binding.resolveProject({ cwd: root }));
      opened.push(view);
      const reasons = new Analyzer(view, { root, validation: 'strict' }).extractAllErrors()
        .filter((error) => ['undeclared-name', 'type-only-class', 'type-only-name'].includes(error.context?.reason ?? ''));
      expect(reasons.map((error) => error.message), kind).toEqual([]);
    }
  });
});
