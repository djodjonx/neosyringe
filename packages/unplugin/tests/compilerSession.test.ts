import { writeFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as context from '@djodjonx/neosyringe-core/context';
import { usageErrorsAtBuildEnd } from '../src/buildEndUsages';
import { bindingOf } from '../src/compilerBinding';
import { liveSession } from '../src/session';
import { NEO, Workspace } from './helpers/session-harness';
import type { SessionState } from '../src/session';

// The session API is read through these shapes until the plugin declares it (the seam is what this suite pins).
const CompilerSessionClosedError = Reflect.get(context, 'CompilerSessionClosedError') as new (...args: never[]) => Error;
const analysedOf = (state: SessionState): string[] => (Reflect.get(state, 'analysedEntries') as string[] | undefined) ?? [];
const openSessionsOf = (state: SessionState): unknown => Reflect.get(state, 'openSessions');
const viewOf = (session: unknown): unknown => (session as { view(): unknown } | undefined)?.view();

// Acceptance line -> test (`describe::test`):
// A3 plugin sessions::analysis per entry kept
// A4 plugin sessions::watch re-analyses importers
// A9 plugin sessions::sessions close at build end

const workspace = new Workspace();
afterEach(() => {
  vi.restoreAllMocks();
  return workspace.release();
});

const container = (name: string, body = ''): string =>
  `${NEO}\nexport class ${name} {}${body}\nexport const c = defineBuilderConfig({ injections: [{ token: ${name} }] });\n`;
const importing = (name: string, from: string, imported: string): string =>
  `${NEO}\nimport { ${imported} } from './${from}';\nexport class ${name} { constructor(public dep: ${imported}) {} }\n`
  + `export const c = defineBuilderConfig({ injections: [{ token: ${imported} }, { token: ${name} }] });\n`;

/** a.ts holds a container, b.ts and d.ts import it, c.ts imports nothing. */
function importers(prefix: string) {
  const dir = workspace.tempDir(prefix);
  workspace.chdir(dir);
  workspace.writeTsconfig(dir);
  workspace.writeFiles(dir, {
    'a.ts': container('A'),
    'b.ts': importing('B', 'a', 'A'),
    'c.ts': container('C'),
    'd.ts': importing('D', 'a', 'A'),
  });
  const hooks = workspace.vite(path.join(dir, 'tsconfig.json'));
  hooks.buildStart(true);
  const file = (name: string): string => path.join(dir, name);
  const transformAll = (): void => {
    for (const name of ['a.ts', 'b.ts', 'c.ts', 'd.ts']) hooks.transform(file(name));
  };
  const analysed = (): string[] => analysedOf(hooks.state).map((entry) => path.basename(entry));
  return { dir, hooks, file, transformAll, analysed };
}

describe('plugin sessions', () => {
  it('analysis per entry kept', () => {
    const { hooks, file, analysed } = importers('session-kept-');
    hooks.transform(file('a.ts'));
    hooks.transform(file('b.ts'));
    expect(analysed(), 'two entries, one analysis each').toEqual(['a.ts', 'b.ts']);
    expect(hooks.state.analysesBuilt).toBe(2);
    hooks.transform(file('a.ts'));
    hooks.transform(file('b.ts'));
    expect(analysed(), 'the same entries again: nothing is analysed twice').toEqual(['a.ts', 'b.ts']);
    expect(hooks.state.analysesBuilt).toBe(2);
    hooks.transform(file('c.ts'));
    expect(analysed(), 'a third entry').toEqual(['a.ts', 'b.ts', 'c.ts']);
    expect(hooks.state.analysesBuilt).toBe(3);
  });

  it('watch re-analyses importers', () => {
    const { hooks, file, transformAll, analysed } = importers('session-watch-');
    transformAll();
    expect(analysed().sort()).toEqual(['a.ts', 'b.ts', 'c.ts', 'd.ts']);

    // Two importers: a change of a.ts reaches a, b and d, never c.
    const first = analysed().length;
    writeFileSync(file('a.ts'), container('A', '\nexport const changed = 1;'));
    hooks.watchChange(file('a.ts'), 'update');
    transformAll();
    expect(analysed().slice(first).sort()).toEqual(['a.ts', 'b.ts', 'd.ts']);

    // No importer: a change of c.ts reaches c alone.
    const second = analysed().length;
    writeFileSync(file('c.ts'), container('C', '\nexport const changed = 1;'));
    hooks.watchChange(file('c.ts'), 'update');
    transformAll();
    expect(analysed().slice(second)).toEqual(['c.ts']);
  });

  it('sessions close at build end', () => {
    const { hooks, file } = importers('session-close-');
    const client = { environment: { name: 'client' } };
    const server = { environment: { name: 'ssr' } };
    hooks.transform(file('a.ts'), undefined, client);
    hooks.transform(file('a.ts'), undefined, server);
    expect(openSessionsOf(hooks.state), 'client and ssr hold one session each on one cwd').toBe(2);
    const handles = [liveSession(hooks.state, 'client'), liveSession(hooks.state, 'ssr')];
    expect(handles.every((handle) => handle !== undefined)).toBe(true);

    hooks.closeBundle(false);
    expect(openSessionsOf(hooks.state)).toBe(0);
    for (const handle of handles) expect(() => viewOf(handle)).toThrow(CompilerSessionClosedError);

    // The usage check of a build with no session opens a transient one. It closes when the report throws.
    const binding = bindingOf();
    expect(typeof Reflect.get(binding, 'openSession'), 'the binding opens sessions').toBe('function');
    const opened = vi.spyOn(binding as unknown as { openSession(): unknown }, 'openSession');
    hooks.state.resolved = {
      root: '',
      configPath: '',
      references: [],
      options: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, noLib: true, types: [] },
    };
    const usage = file('usage.ts');
    expect(() => usageErrorsAtBuildEnd(new Map([[usage, 'export const v = 1;\n']]), hooks.state, 'strict')).toThrow(/root is required/);
    expect(opened).toHaveBeenCalledTimes(1);
    const transient: unknown = opened.mock.results[0]?.value;
    expect(() => (transient as { view(): unknown }).view()).toThrow(CompilerSessionClosedError);
    expect(openSessionsOf(hooks.state)).toBe(0);
  });
});
