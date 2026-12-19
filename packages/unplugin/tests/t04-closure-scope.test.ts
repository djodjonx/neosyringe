import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { liveSession } from '../src/session';
import { Hooks, NEO, Workspace, captured, programOfState } from './helpers/session-harness';

/**
 * Topic 04, large tsconfig. The Program holds every root of the tsconfig (guide 04, step 1); what a transform
 * pays for in analysis is the containers of the files the transformed file imports. These tests pin that split
 * through the public hooks. They describe the behaviour the code already has, so none of them is red on the
 * unchanged source: no fix is made here (the cost left on a large tsconfig is the creation of the Program, see
 * contributing/benchmarks/G04-incremental-session.md).
 */

const workspace = new Workspace();
afterEach(() => workspace.release());

const ROOTS = 386;

const container = (name: string): string =>
  `${NEO}\nclass ${name} {}\nexport const c = defineBuilderConfig({ injections: [{ token: ${name} }] });\n`;

const APP = `${NEO}\nimport { Aliased } from './contract';\nexport const c = defineBuilderConfig({ injections: [{ token: Aliased }] });\n`;
const CONTRACT = 'export class Aliased { constructor() {} }\n';

/** `ROOTS` listed files: ten of them hold a container, the others a constant. */
function bigProject(prefix: string, roots: number): { dir: string; hooks: Hooks } {
  const dir = workspace.tempDir(prefix);
  workspace.chdir(dir);
  workspace.writeTsconfig(dir);
  const files: Record<string, string> = { 'app.ts': APP, 'contract.ts': CONTRACT };
  for (let i = 0; i < roots; i += 1) {
    files[`r${i}.ts`] = i < 10 ? container(`Root${i}`) : `export const v${i} = ${i};\n`;
  }
  workspace.writeFiles(dir, files);
  return { dir, hooks: workspace.vite(path.join(dir, 'tsconfig.json')) };
}

describe('T04 closure scope on a large tsconfig', () => {
  it('T04-L1 a transform on 386 roots analyses the containers of its closure only, with every root in the Program', () => {
    const { dir, hooks } = bigProject('t04-l1-', ROOTS);
    hooks.buildStart(true);
    expect(hooks.transform(path.join(dir, 'app.ts'))).toContain('new Aliased()');
    // ten other containers sit in roots the closure of app.ts does not reach
    expect(hooks.state.containersAnalysed).toBe(1);
    const held = new Set((programOfState(hooks.state)?.getSourceFiles() ?? []).map((source) => path.basename(source.fileName)));
    expect(held.has('r385.ts')).toBe(true);
    expect(held.has('r5.ts')).toBe(true);
    expect(hooks.state.filesParsed).toBeGreaterThanOrEqual(ROOTS + 2);
  });

  it('T04-L2 the output on 386 roots equals the output of a project that holds the closure alone', () => {
    const big = bigProject('t04-l2-big-', ROOTS);
    const bigOut = big.hooks.transform(path.join(big.dir, 'app.ts'));
    const small = bigProject('t04-l2-small-', 0);
    const smallOut = small.hooks.transform(path.join(small.dir, 'app.ts'));
    expect(bigOut).toContain('new Aliased()');
    expect(bigOut).toBe(smallOut);
  });

  it('T04-L3 buildEnd reads the Program the transforms built and builds no other', () => {
    const { dir, hooks } = bigProject('t04-l3-', ROOTS);
    hooks.buildStart(true);
    hooks.transform(path.join(dir, 'app.ts'));
    const session = liveSession(hooks.state);
    expect(session?.stats().programsBuilt).toBe(1);
    hooks.buildEnd();
    expect(session?.stats().programsBuilt).toBe(1);
  });

  it('T04-L4 a declaration root outside the closure still types the container', () => {
    const dir = workspace.tempDir('t04-l4-');
    workspace.chdir(dir);
    workspace.writeTsconfig(dir);
    const files: Record<string, string> = {
      'decls.d.ts': "declare module 'ambient-x' { export class Ambient { constructor(); } }\n",
      'app.ts': `${NEO}\nimport { Ambient } from 'ambient-x';\nexport const c = defineBuilderConfig({ injections: [{ token: Ambient }] });\n`,
    };
    for (let i = 0; i < ROOTS; i += 1) files[`r${i}.ts`] = `export const v${i} = ${i};\n`;
    workspace.writeFiles(dir, files);
    const hooks = workspace.vite(path.join(dir, 'tsconfig.json'));
    expect(hooks.transform(path.join(dir, 'app.ts'))).toContain('new Ambient()');
  });

  it('T04-L5 an edit of a root outside the closure parses that root once and analyses nothing again', () => {
    const { dir, hooks } = bigProject('t04-l5-', ROOTS);
    hooks.buildStart(true);
    const app = path.join(dir, 'app.ts');
    hooks.transform(app);
    const parsed = hooks.state.filesParsed;
    const analysed = hooks.state.containersAnalysed ?? 0;
    writeFileSync(path.join(dir, 'r200.ts'), 'export const v200 = 201;\n');
    hooks.watchChange(path.join(dir, 'r200.ts'), 'update');
    expect(captured(() => hooks.transform(app))).toBe('');
    expect(hooks.state.filesParsed - parsed).toBe(1);
    // app.ts does not import r200.ts: its revision holds, and so does its analysis.
    expect((hooks.state.containersAnalysed ?? 0) - analysed).toBe(0);
  });
});
