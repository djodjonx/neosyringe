import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analysisContext } from '../helpers/analysisContext';

const lookups: string[] = [];

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    default: actual,
    existsSync: (target: unknown) => {
      lookups.push(String(target));
      return actual.existsSync(target as never);
    },
    realpathSync: Object.assign(
      (target: unknown, options?: unknown) => {
        lookups.push(String(target));
        return actual.realpathSync(target as never, options as never);
      },
      { native: actual.realpathSync.native },
    ),
  };
});

import { Analyzer } from '../../src/analyzer/index';
import { relativeToRoot, withOriginMemo } from '../../src/analyzer/shared/projectRelative';
import { TSContext } from '../../src/TSContext';

const ROOT = '/neo-root/app';
const FILE = '/virtual/x.ts';

function config(count: number): string {
  const classes = Array.from({ length: count }, (_, index) => `class S${index} {}`).join('\n');
  const names = Array.from({ length: count }, (_, index) => `{ token: S${index} }`).join(', ');
  return `
    import { defineBuilderConfig } from '@djodjonx/neosyringe';
    function defineBuilderConfig(c: any): any { return c; }
    ${classes}
    export const container = defineBuilderConfig({ injections: [${names}] });
  `;
}

/** Default-lib and package files, parsed once for the whole file: only the config text changes between programs. */
const shared = new Map<string, ts.SourceFile | undefined>();

/** TypeScript keeps root file names with forward slashes, whatever the host spelled. */
function programOf(file: string, code: string): ts.Program {
  const host = ts.createCompilerHost({});
  const original = host.getSourceFile;
  host.getSourceFile = (name, version) => {
    if (name === file) return ts.createSourceFile(file, code, version);
    if (!shared.has(name)) shared.set(name, original(name, version));
    return shared.get(name);
  };
  return ts.createProgram([file], { types: [] }, host);
}

/** True when `target` is the file, the root, or a parent of either. */
function counted(target: string, root: string, file: string): boolean {
  const resolved = path.resolve(target);
  const covers = (of: string) => of === resolved || of.startsWith(resolved === path.sep ? resolved : resolved + path.sep);
  return covers(path.resolve(root)) || covers(path.resolve(file));
}

/** One `extractAll` under `root`: what it answers, and the number of counted node:fs lookups. */
function run(root: string, spelled: string, count: number) {
  const file = spelled.replace(/\\/g, '/');
  const program = programOf(file, config(count));
  lookups.length = 0;
  const graphs = new Analyzer(program, analysisContext({ root })).extractAll();
  const calls = lookups.filter((target) => counted(target, root, file)).length;
  expect(graphs).toHaveLength(1);
  const graph = graphs[0]!;
  return {
    calls,
    tokens: [...graph.nodes.keys()],
    retention: [...(graph.retention?.keys() ?? [])],
    containerId: graph.containerId,
    containerKey: graph.containerKey,
  };
}

/** What an analysis answers, without the counter. */
function answer(result: ReturnType<typeof run>) {
  const { calls: _calls, ...rest } = result;
  return rest;
}

const scratch: string[] = [];

/** A real project: `<base>/real/src`, a link `<base>/link` to it, and `<base>/other/{a,b}` outside it. */
function project() {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-origin-memo-')));
  scratch.push(base);
  const real = path.join(base, 'real');
  for (const dir of [path.join(real, 'src'), path.join(real, 'lib'), path.join(base, 'other')]) mkdirSync(dir, { recursive: true });
  const link = path.join(base, 'link');
  symlinkSync(real, link, 'junction');
  return { base, real, link };
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * ROOT_A and ROOT_B are absolute paths that do not exist, so the plain `path.relative` spelling is the same on every
 * host. The literals below were captured once on base ed582d1 with these exact roots and this exact config text.
 */
const ROOT_B = '/neo-root/other/deep';

describe('origin path memo', () => {
  it('counted lookups do not grow with the tokens of a file outside the root', () => {
    const one = run(ROOT, FILE, 1);
    const many = run(ROOT, FILE, 8);
    expect(one.calls).toBeGreaterThan(0);
    expect(many.tokens).toHaveLength(8);
    expect(many.calls).toBe(one.calls);
  });

  it('origin strings and token ids of a file outside the root are the literals of the base', () => {
    expect(answer(run(ROOT, FILE, 2))).toEqual({
      tokens: ['S0_7ea1aac7', 'S1_77cc5359'],
      retention: ['../../virtual/x.ts:217', '../../virtual/x.ts:232'],
      containerId: 'Container_48c4efa7',
      containerKey: 'Container_6f1784ba',
    });
    expect(run(ROOT, FILE, 8).calls).toBe(run(ROOT, FILE, 2).calls);
  });

  it('a file inside the root makes no counted lookup and a missing file does not grow with N', () => {
    expect(run(ROOT, '/neo-root/app/src/x.ts', 8).calls).toBe(0);
    const { base, real } = project();
    const missing = path.join(base, 'other', 'missing', 'x.ts');
    const one = run(real, missing, 1);
    expect(one.calls).toBeGreaterThan(0);
    expect(run(real, missing, 8).calls).toBe(one.calls);
  });

  it('two roots in one process keep their own answers', () => {
    const first = run(ROOT, FILE, 2);
    const second = run(ROOT_B, FILE, 2);
    const again = run(ROOT, FILE, 2);
    expect(answer(second)).toEqual({
      tokens: ['S0_3fa3bc17', 'S1_2206d592'],
      retention: ['../../../virtual/x.ts:217', '../../../virtual/x.ts:232'],
      containerId: 'Container_48c4efa7',
      containerKey: 'Container_1160fd97',
    });
    expect(first.tokens).toEqual(['S0_7ea1aac7', 'S1_77cc5359']);
    expect(answer(again)).toEqual(answer(first));
    expect(run(ROOT_B, FILE, 8).calls).toBe(second.calls);
  });

  it('a config file spelled with backslashes is found in the program and answers like its slash spelling', () => {
    // TypeScript keeps the root file name with forward slashes, whatever the host spelled: Windows paths from path.join.
    const spelled = run(ROOT, FILE.replace(/\//g, '\\'), 2);
    expect(answer(spelled)).toEqual(answer(run(ROOT, FILE, 2)));
    expect(spelled.tokens).toEqual(['S0_7ea1aac7', 'S1_77cc5359']);
  });

  it('a new program after the link target changed sees the new origin', () => {
    const { base, real } = project();
    const lnk = path.join(base, 'other', 'lnk');
    const file = path.join(lnk, 'x.ts');
    symlinkSync(path.join(real, 'src'), lnk, 'junction');
    const before = run(real, file, 2);
    expect(before.retention).toEqual(['src/x.ts:217', 'src/x.ts:232']);
    expect(before.tokens).toEqual(['S0_b2572876', 'S1_7ff261d5']);
    expect(run(real, file, 8).calls).toBe(before.calls);
    rmSync(lnk);
    symlinkSync(path.join(real, 'lib'), lnk, 'junction');
    expect(answer(run(real, file, 2))).toEqual({
      tokens: ['S0_1a65ffab', 'S1_98a64278'],
      retention: ['lib/x.ts:217', 'lib/x.ts:232'],
      containerId: 'Container_48c4efa7',
      containerKey: 'Container_5e37a1e0',
    });
  });

  it('extractAll under a linked root gives the identities of the real root', () => {
    const { real, link } = project();
    const file = path.join(real, 'src', 'x.ts');
    const literals = {
      tokens: ['S0_b2572876', 'S1_7ff261d5'],
      retention: ['src/x.ts:217', 'src/x.ts:232'],
      containerId: 'Container_48c4efa7',
      containerKey: 'Container_36af4f1f',
    };
    const linked = run(link, file, 2);
    expect(answer(linked)).toEqual(literals);
    expect(answer(run(real, file, 2))).toEqual(literals);
    expect(run(link, file, 8).calls).toBe(linked.calls);
  });

  it('one computation per memo question', () => {
    const roots = [path.resolve('/neo-root/app'), path.resolve('/neo-root/other/deep')] as const;
    const inside = path.join(roots[0], 'src', 'x.ts');
    const outside = path.resolve('/virtual/y.ts');
    const computed = vi.spyOn(path, 'relative');
    /** The `path.relative` calls since the last count. */
    const count = (): number => {
      const calls = computed.mock.calls.length;
      computed.mockClear();
      return calls;
    };
    const answers = (): string[] => [relativeToRoot(roots[0], inside), relativeToRoot(roots[1], inside), relativeToRoot(roots[0], outside)];
    const expected = [path.join('src', 'x.ts'), path.join('..', '..', 'app', 'src', 'x.ts'), path.join('..', '..', 'virtual', 'y.ts')];
    try {
      count();
      withOriginMemo(() => {
        expect(answers()).toEqual(expected);
        // Inside the root: one computation. Outside it: the plain spelling and the real one, for each root and file.
        expect(count(), 'the first questions').toBe(1 + 2 + 2);
        expect(answers()).toEqual(expected);
        expect(withOriginMemo(answers), 'a nested call shares the memo').toEqual(expected);
        expect(answers()).toEqual(expected);
        expect(count(), 'a repeated question').toBe(0);
      });
      expect(withOriginMemo(answers)).toEqual(expected);
      expect(count(), 'a second outermost call computes again').toBe(1 + 2 + 2);
    } finally {
      computed.mockRestore();
    }
  });
});
