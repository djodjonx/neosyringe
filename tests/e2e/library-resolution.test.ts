import { readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CONTAINER,
  MAIN,
  NEO_MAKE,
  PLAIN_MAKE,
  appOf,
  buildsOf,
  generated,
  libraryOf,
  projectIn,
  run,
  serviceOf,
  type Build,
  type Step,
} from './helpers/library-resolution';
import { REPO, assertBuilt, buildSandbox, release, type Sandbox } from './helpers/plugin-sandbox';

// Acceptance line -> test:
// A1 30 modules; no import; two importers
// A2 esbuild rebuilds; Rollup watch rebuilds; over 64 modules
// A3 recorded ratios
// A4 re-exported container
// A5 namespace hops
// A6 created and shadowing files; folder created later; package installed after not found; changed paths and exports;
//    symlinked package retargeted; a types folder built later on the classic binding
//
// The plugin of the built dist runs on the real TypeScript 7.1.2 (helpers/plugin-sandbox.ts). Needs `pnpm build`.

const SLOW = 900_000;
let sandbox: Sandbox | undefined;

beforeAll(() => {
  assertBuilt();
  sandbox = buildSandbox('native');
});

afterAll(() => release(sandbox));

function native(): Sandbox {
  if (sandbox === undefined) throw new Error('no sandbox');
  return sandbox;
}

function all(builds: Build[] | string): Build[] {
  if (typeof builds === 'string') throw new Error(builds);
  return builds;
}

/** What one build of a project with a library says. */
const once = (build: Build) => ({ failed: build.failed, resolvedSome: typeof build.resolutions === 'number' && build.resolutions > 0, duplicates: build.duplicates });
const ONCE = { failed: false, resolvedSome: true, duplicates: [] };

/** A rebuild with no edit, then one with the service edited, of a project whose service calls a library of `count` modules. */
function rebuilds(name: string, count: number, tool: 'esbuild' | 'rollup'): void {
  const project = projectIn(native(), name, { ...libraryOf(count), 'container.ts': CONTAINER, 'service.ts': serviceOf(count, 'MARK0'), 'main.ts': MAIN });
  const steps: Step[] = [
    { write: { 'service.ts': serviceOf(count, 'MARK0') } },
    { write: { 'service.ts': serviceOf(count, 'MARK1') }, until: 'MARK1' },
  ];
  const [first, unedited, edited] = all(buildsOf(native(), project, 'main.ts', steps, tool)) as [Build, Build, Build];
  const again = (build: Build) => ({ failed: build.failed, resolutions: build.resolutions, parses: build.parses, service: build.ids.includes('service.ts') });
  const nothing = { failed: false, resolutions: 0, parses: 0, service: true };
  expect({ first: once(first), unedited: again(unedited), edited: again(edited), holdsTheEdit: edited.output.includes('MARK1') })
    .toEqual({ first: ONCE, unedited: nothing, edited: nothing, holdsTheEdit: true });
}

describe('one build', () => {
  it('30 modules', () => {
    const project = projectIn(native(), 'thirty', { ...libraryOf(30), 'container.ts': CONTAINER, 'service.ts': serviceOf(30, 'MARK0'), 'main.ts': MAIN });
    const [build] = all(buildsOf(native(), project, 'main.ts')) as [Build];
    expect(once(build)).toEqual(ONCE);
  }, SLOW);

  it('no import', () => {
    const project = projectIn(native(), 'no-import', { 'container.ts': CONTAINER, 'service.ts': 'export const value = 1;\n', 'main.ts': MAIN });
    const [build] = all(buildsOf(native(), project, 'main.ts')) as [Build];
    expect({ failed: build.failed, resolutions: build.resolutions, duplicates: build.duplicates }).toEqual({ failed: false, resolutions: 0, duplicates: [] });
  }, SLOW);

  it('two importers', () => {
    const project = projectIn(native(), 'two-importers', {
      ...libraryOf(5),
      'one.ts': serviceOf(5, 'ONE'),
      'two.ts': serviceOf(5, 'TWO'),
      'main.ts': "export { value as one } from './one';\nexport { value as two } from './two';\n",
    });
    const [build] = all(buildsOf(native(), project, 'main.ts')) as [Build];
    expect(once(build)).toEqual(ONCE);
  }, SLOW);
});

describe('rebuilds', () => {
  it('esbuild rebuilds', () => rebuilds('esbuild-rebuilds', 30, 'esbuild'), SLOW);
  it('Rollup watch rebuilds', () => rebuilds('rollup-rebuilds', 30, 'rollup'), SLOW);
  it('over 64 modules', () => rebuilds('over-64', 70, 'esbuild'), SLOW);
});

describe('the cost on 7.1.2 against 6.0.3', () => {
  it('recorded ratios', () => {
    let report = '';
    try {
      report = readFileSync(path.join(REPO, 'contributing/benchmarks/library-import.md'), 'utf8');
    } catch {
      // No report: the rows are empty and the assertion says so.
    }
    // | state | typescript | build | runs | median (ms) |
    const rows = [...report.matchAll(/^\| after \| (\S+) \| (first|unedited|edited) \| (\d+) \| (\d+(?:\.\d+)?) \|/gm)];
    const cell = (version: string, build: string) => rows.find((row) => row[1] === version && row[2] === build);
    const within = (build: string, factor: number): string => {
      const [fast, slow] = [cell('6.0.3', build), cell('7.1.2', build)];
      if (fast === undefined || slow === undefined) return 'missing';
      if (Number(fast[3]) < 5 || Number(slow[3]) < 5) return 'fewer than 5 runs';
      return Number(slow[4]) <= factor * Number(fast[4]) ? 'within' : `${slow[4]} ms over ${factor} x ${fast[4]} ms`;
    };
    expect({ first: within('first', 2), unedited: within('unedited', 4), edited: within('edited', 4) })
      .toEqual({ first: 'within', unedited: 'within', edited: 'within' });
  });
});

describe('calls that reach NeoSyringe through other modules', () => {
  it('re-exported container', () => {
    const project = projectIn(native(), 're-exported', {
      'types.ts': 'export interface ILogger { hello(): string }\n',
      'registry.ts': [
        "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
        "import type { ILogger } from './types';",
        "class Logger implements ILogger { hello() { return 'hello'; } }",
        'export const container = defineBuilderConfig({ injections: [{ token: useInterface<ILogger>(), provider: Logger }] });',
        '',
      ].join('\n'),
      'node_modules/shared/package.json': JSON.stringify({ name: 'shared', type: 'module', main: 'index.ts' }),
      'node_modules/shared/index.ts': "export { container } from '../../registry';\n",
      'app.ts': [
        "import { useInterface } from '@djodjonx/neosyringe';",
        "import { container } from 'shared';",
        "import type { ILogger } from './types';",
        'export const message = container.resolve(useInterface<ILogger>()).hello();',
        '',
      ].join('\n'),
    });
    const [build] = all(buildsOf(native(), project, 'app.ts')) as [Build];
    expect({ ...once(build), tokenLeft: build.output.includes('useInterface('), ran: run(project, build.output, 'm.message') })
      .toEqual({ ...ONCE, tokenLeft: false, ran: 'hello' });
  }, SLOW);

  it('namespace hops', () => {
    const project = projectIn(native(), 'namespace-hops', {
      'tokens.ts': "export * as di from '@djodjonx/neosyringe';\n",
      'outer.ts': "export * as all from './tokens';\n",
      'one.ts': "import { di } from './tokens';\nexport interface ILogger { log(): void }\nexport const one = di.useInterface<ILogger>();\n",
      'two.ts': "import { all } from './outer';\nexport interface IClock { now(): void }\nexport const two = all.di.useInterface<IClock>();\n",
      'main.ts': "export * from './one';\nexport * from './two';\n",
    });
    const [build] = all(buildsOf(native(), project, 'main.ts')) as [Build];
    const ran = run(project, build.output, "[m.one, m.two].join(' ')");
    expect({ ...once(build), ran: /^ILogger_[0-9a-f]{8} IClock_[0-9a-f]{8}$/.test(ran) ? 'two tokens' : ran })
      .toEqual({ ...ONCE, ran: 'two tokens' });
  }, SLOW);
});

/** The call of each build, and what the last one, with nothing changed, resolved. */
const answers = (builds: Build[]) => ({ generated: builds.map(generated), resolutionsOfTheLast: builds.at(-1)?.resolutions });

describe('a changed answer is used at the next build, with no watcher event', () => {
  it('created and shadowing files', () => {
    const project = projectIn(native(), 'created', { 'app.ts': appOf('./dep') });
    const steps: Step[] = [{ write: { 'dep.tsx': PLAIN_MAKE } }, { write: { 'dep.ts': NEO_MAKE } }, {}];
    expect(answers(all(buildsOf(native(), project, 'app.ts', steps)))).toEqual({ generated: [false, false, true, true], resolutionsOfTheLast: 0 });
  }, SLOW);

  it('folder created later', () => {
    const project = projectIn(native(), 'folder', { 'app.ts': appOf('./dep') });
    const steps: Step[] = [{ write: { 'dep/index.ts': NEO_MAKE } }, {}];
    expect(answers(all(buildsOf(native(), project, 'app.ts', steps)))).toEqual({ generated: [false, true, true], resolutionsOfTheLast: 0 });
  }, SLOW);

  it('package installed after not found', () => {
    const project = projectIn(native(), 'installed', { 'app.ts': appOf('later') });
    const install = {
      'node_modules/later/package.json': JSON.stringify({ name: 'later', type: 'module', main: 'index.ts' }),
      'node_modules/later/index.ts': NEO_MAKE,
    };
    expect(answers(all(buildsOf(native(), project, 'app.ts', [{ write: install }, {}])))).toEqual({ generated: [false, true, true], resolutionsOfTheLast: 0 });
  }, SLOW);

  it('changed paths and exports', () => {
    const tsconfig = (target: string): string => JSON.stringify({
      compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, paths: { '@lib': [target] } },
      include: ['*.ts'],
    });
    const manifest = (target: string): string => JSON.stringify({ name: 'pkg', type: 'module', exports: { '.': target } });
    const project = projectIn(native(), 'paths-exports', {
      'tsconfig.json': tsconfig('./plain.ts'),
      'plain.ts': PLAIN_MAKE,
      'neo.ts': NEO_MAKE,
      'node_modules/pkg/package.json': manifest('./plain.ts'),
      'node_modules/pkg/plain.ts': PLAIN_MAKE,
      'node_modules/pkg/neo.ts': NEO_MAKE,
      'aliased.ts': appOf('@lib'),
      'packaged.ts': appOf('pkg'),
      'main.ts': "export { container as aliased } from './aliased';\nexport { container as packaged } from './packaged';\n",
    });
    const steps: Step[] = [{ write: { 'tsconfig.json': tsconfig('./neo.ts') } }, { write: { 'node_modules/pkg/package.json': manifest('./neo.ts') } }, {}];
    const builds = all(buildsOf(native(), project, 'main.ts', steps));
    const containers = builds.map((build) => build.output.split('NEO_CONTAINER_DESTROYED').length - 1);
    const perContainer = containers.at(-1) ?? 0;
    expect({ failed: builds.map((build) => build.failed), generated: containers.map((count) => (perContainer === 0 ? -1 : count / (perContainer / 2))), resolutionsOfTheLast: builds.at(-1)?.resolutions })
      .toEqual({ failed: [false, false, false, false], generated: [0, 1, 2, 2], resolutionsOfTheLast: 0 });
  }, SLOW);

  it('symlinked package retargeted', () => {
    const manifest = JSON.stringify({ name: 'linked', type: 'module', main: 'index.ts' });
    const project = projectIn(native(), 'retargeted', {
      'packages/plain/package.json': manifest,
      'packages/plain/index.ts': PLAIN_MAKE,
      'packages/neo/package.json': manifest,
      'packages/neo/index.ts': NEO_MAKE,
      'app.ts': appOf('linked'),
      'node_modules/.keep': '',
    });
    symlinkSync(path.join(project, 'packages/plain'), path.join(project, 'node_modules/linked'), 'dir');
    const steps: Step[] = [{ link: { 'node_modules/linked': 'packages/neo' } }, {}];
    expect(answers(all(buildsOf(native(), project, 'app.ts', steps)))).toEqual({ generated: [false, true, true], resolutionsOfTheLast: 0 });
  }, SLOW);
});

// The classic binding does not say which folders it asked for: the folder here is named by `package.json`, not by the import.
describe('a changed answer on the classic binding', () => {
  let classic: Sandbox | undefined;

  beforeAll(() => {
    classic = buildSandbox('classic');
  });

  afterAll(() => release(classic));

  it('a types folder built later', () => {
    if (classic === undefined) throw new Error('no sandbox');
    const project = projectIn(classic, 'types-later', {
      'app.ts': appOf('pkg'),
      'node_modules/pkg/package.json': JSON.stringify({ name: 'pkg', type: 'module', types: './dist/index.d.ts', main: './index.js' }),
      'node_modules/pkg/index.js': 'export function make(config) { return config; }\n',
    });
    const steps: Step[] = [{ write: { 'node_modules/pkg/dist/index.d.ts': NEO_MAKE } }, {}];
    expect(all(buildsOf(classic, project, 'app.ts', steps)).map(generated)).toEqual([false, true, true]);
  }, SLOW);
});
