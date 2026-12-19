import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { analysisCounters } from '../../src/app/testing';
import { diskFiles } from '../../src/app/diskFiles';
import { planFileTransform, type FilePlan, type TransformState } from '../../src/app/planFileTransform';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import type { CompilerSession } from '../../src/compiler';

// Acceptance line -> test:
// A2 one container equals the fixture, two containers equal the fixture
// A3 no marker gives skip, no analysis; a marker name in a comment gives skip
// A4 unsupported marker text, unresolved marker text
// A5 second call: equal plan, one analysis

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
/** The names a plan holds have `/`, whatever the system: the root they are read against has them too. */
const slash = (name: string): string => name.replace(/\\/g, '/');
const repoRootSlash = slash(repoRoot);
const goldenRoot = path.join(repoRoot, 'tests/golden');
const tsconfig = path.join(goldenRoot, 'tsconfig.json');
const fixtureDir = path.join(repoRoot, 'packages/core/tests/fixtures/ftp');
const binding = createClassicBinding(ts);
const context = { root: goldenRoot, validation: 'strict' } as const;

const sessions: CompilerSession[] = [];
afterEach(() => {
  for (const session of sessions.splice(0)) session.close();
});

function newState(): TransformState {
  return { registeredTokens: new Set(), usedTokens: new Map(), generatedContainerVars: new Set() };
}

/**
 * The plan of `file` as the plugin asks for it: one session over the golden project, the view of the entry. `named` is the name
 * the plan is asked for when it is not `file`: a Windows host can hand it with backslashes.
 */
function plan(file: string, text: string, state: TransformState = newState(), named: string = file): FilePlan {
  const project = binding.resolveProject({ cwd: goldenRoot, project: tsconfig });
  const session = binding.openSession(project, diskFiles);
  sessions.push(session);
  session.update(file, text);
  session.addRoot(file);
  session.revalidate(file);
  return planFileTransform({
    view: session.view({ entry: file }),
    file: named,
    context,
    options: {
      debugHelpers: false,
      testOverrides: false,
      tsconfig,
      dependenciesOf: (name) => session.dependenciesOf(name),
      state,
    },
  });
}

/** `file` of the fixture, and the plan of that file read from the disk. */
function fixtureCase(name: string): { fixture: Fixture; file: string; plan: Extract<FilePlan, { kind: 'transform' }> } {
  const fixture = JSON.parse(readFileSync(path.join(fixtureDir, `${name}.json`), 'utf8')) as Fixture;
  const file = path.join(repoRoot, fixture.file);
  const planned = plan(file, readFileSync(file, 'utf8'));
  if (planned.kind !== 'transform') throw new Error(`${name}: the plan is ${planned.kind}`);
  return { fixture, file, plan: planned };
}

interface Fixture {
  file: string;
  edits: unknown;
  copies: unknown;
  dependencies: string[];
}

/** A plan value with no machine path: the repository root is `<root>`, a file outside it is `ABS:<path>`. */
function portable(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value).split(repoRootSlash).join('<root>'));
}

function relativeDependencies(files: readonly string[]): string[] {
  return files.map((file) => (file.startsWith(repoRootSlash) ? path.relative(repoRoot, file).split(path.sep).join('/') : `ABS:${file}`));
}

const virtual = (name: string): string => path.join(goldenRoot, 'sources', 'plan-file-transform', name);

// Each test opens one or two TypeScript sessions over the golden project: a run under coverage needs more than the 5000 ms default.
describe('planFileTransform', { timeout: 60_000 }, () => {
  it('one container equals the fixture', () => {
    const { fixture, plan: planned } = fixtureCase('new-api-alias');
    expect(planned.edits).toHaveLength(4);
    expect(portable(planned.edits)).toEqual(fixture.edits);
    expect(portable(planned.copies)).toEqual(fixture.copies);
    expect(relativeDependencies(planned.dependencies)).toEqual(fixture.dependencies);
    expect(planned.diagnostics).toEqual([]);
  });

  it('two containers equal the fixture', () => {
    const { fixture, plan: planned } = fixtureCase('new-api-class');
    expect(planned.edits).toHaveLength(3);
    expect(portable(planned.edits)).toEqual(fixture.edits);
    expect(portable(planned.copies)).toEqual(fixture.copies);
    expect(relativeDependencies(planned.dependencies)).toEqual(fixture.dependencies);
    expect(planned.graphs).toHaveLength(2);
  });

  it('a file named with backslashes gets the plan of the file named with slashes', () => {
    const file = path.join(goldenRoot, 'sources/new-api-alias/alias.ts').replace(/\\/g, '/');
    const text = readFileSync(file, 'utf8');
    const named = plan(file, text);
    const backslashed = plan(file, text, newState(), file.replace(/\//g, '\\'));
    if (named.kind !== 'transform' || backslashed.kind !== 'transform') throw new Error(`the plans are ${named.kind} and ${backslashed.kind}`);
    expect(backslashed.edits).toHaveLength(4);
    expect(portable(backslashed.edits)).toEqual(portable(named.edits));
    expect(backslashed.dependencies).toEqual(named.dependencies);
    expect(backslashed.file).toBe(named.file);
  });

  it('no marker gives skip, no analysis', () => {
    const before = analysisCounters().collections;
    const planned = plan(virtual('plain.ts'), 'export const answer = 42;\n');
    expect(planned).toEqual({ kind: 'skip' });
    expect(analysisCounters().collections).toBe(before);
    // the same call on a file that holds a marker is a transform: skip is not what every file gets
    expect(fixtureCase('new-api-alias').plan.kind).toBe('transform');
  });

  it('a marker name in a comment gives skip', () => {
    const text = '// defineBuilderConfig useInterface definePartialConfig\nexport const note = "useProperty declareContainerTokens";\n';
    const before = analysisCounters().collections;
    expect(plan(virtual('comment.ts'), text)).toEqual({ kind: 'skip' });
    expect(analysisCounters().collections).toBe(before);
    expect(fixtureCase('new-api-class').plan.kind).toBe('transform');
  });

  it('unsupported marker text', () => {
    const file = virtual('unsupported.ts');
    const text = "import * as neo from '@djodjonx/neosyringe';\nconst kind = 'defineBuilderConfig';\nexport const c = neo[kind]({ injections: [] });\n";
    expect(() => plan(file, text)).toThrow(
      `NEO_CONFIG_UNSUPPORTED: non-analysable config form at ${slash(file)}:3:18. `
      + 'Supported alternative: a direct call, an import alias, or a property access such as neo.defineBuilderConfig({ ... }).',
    );
  });

  it('unresolved marker text', () => {
    const file = virtual('unresolved.ts');
    const text = "import { defineBuilderConfig } from '@acme/missing';\nexport const c = defineBuilderConfig({ injections: [] });\n";
    expect(() => plan(file, text)).toThrow(
      `NEO_CONFIG_UNSUPPORTED: cannot resolve '@acme/missing' imported at ${slash(file)}:1:37 with ${tsconfig}; `
      + 'defineBuilderConfig() would be left untransformed. '
      + 'Declare the alias in that tsconfig "paths", or pass the plugin option project.',
    );
  });

  it('second call: equal plan, one analysis', () => {
    const file = path.join(goldenRoot, 'sources/new-api-alias/alias.ts');
    const text = readFileSync(file, 'utf8');
    const project = binding.resolveProject({ cwd: goldenRoot, project: tsconfig });
    const session = binding.openSession(project, diskFiles);
    sessions.push(session);
    session.update(file, text);
    session.addRoot(file);
    session.revalidate(file);
    const view = session.view({ entry: file });
    const state = newState();
    const ask = (): FilePlan => planFileTransform({
      view,
      file,
      context,
      options: { debugHelpers: false, testOverrides: false, tsconfig, dependenciesOf: (name) => session.dependenciesOf(name), state },
    });
    const before = analysisCounters().collections;
    const first = ask();
    const second = ask();
    expect(first.kind).toBe('transform');
    expect(second).toEqual(first);
    expect(analysisCounters().collections - before).toBe(1);
  });
});
