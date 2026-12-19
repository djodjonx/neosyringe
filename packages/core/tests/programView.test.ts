import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Analyzer as AnalyzerOnBase } from '../src/analyzer/Analyzer';
import { snapshotFor as snapshotForOnBase } from '../src/analyzer/snapshot';
import { collectTokenEntries as collectOnBase } from '../src/analyzer/tokensManifestEntries';
import type { AnalysisContext } from '../src/model/analysisContext';
import { TSContext } from '../src/TSContext';
import { resolveProjectConfig } from '../src/resolveProjectConfig';
import { emitUnderRoot } from './emitUnderRoot';
import { createFastProgram, warmLibCache } from './fastProgram';

// Acceptance line -> test (`describe::test`):
// A8 accept a ProgramView::Analyzer reads a view as it reads its program
// A8 accept a ProgramView::collectTokenEntries reads a view as it reads its program
// A8 accept a ProgramView::snapshotFor gives one snapshot for a program and its view

// The base takes a program only: these loose types stand in until the commit of the change, which gives the real signatures.
const Analyzer = AnalyzerOnBase as unknown as new (source: unknown, context: AnalysisContext) => AnalyzerOnBase;
const snapshotFor = snapshotForOnBase as unknown as (source: unknown, context: AnalysisContext) => unknown;
const collectTokenEntries = collectOnBase as unknown as (source: unknown, packageRoot: string, root: string) => ReturnType<typeof collectOnBase>;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const neosyringeEntry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');
const scratch: string[] = [];

function project(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-view-'));
  scratch.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@acme/unit', version: '1.0.0' }));
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, rootDir: 'src', outDir: 'dist',
      declaration: true, skipLibCheck: true, lib: ['ES5'], types: [], paths: { '@djodjonx/neosyringe': [neosyringeEntry] },
    },
    include: ['src'],
  }));
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'src/user.ts'), 'export interface User { id: string }\n');
  writeFileSync(path.join(root, 'src/token.ts'), `
    import { useInterface } from '@djodjonx/neosyringe';
    import type { User } from './user';
    export const UserToken = useInterface<User>();
  `);
  writeFileSync(path.join(root, 'src/container.ts'), `
    import { defineBuilderConfig } from '@djodjonx/neosyringe';
    export class Service {}
    export const config = defineBuilderConfig({ name: 'unit', injections: [{ token: Service }] });
  `);
  return root;
}

describe('accept a ProgramView', () => {
  beforeAll(() => {
    warmLibCache();
  });

  afterAll(() => {
    for (const directory of scratch) rmSync(directory, { recursive: true, force: true });
  });

  it('Analyzer reads a view as it reads its program', () => {
    const root = project();
    const resolved = resolveProjectConfig(root);
    const program = createFastProgram(resolved.fileNames, resolved.options);
    const context = { root, validation: 'strict' } as const;
    const fromProgram = new Analyzer(program, context).extractAll();
    const fromView = new Analyzer(TSContext.view(program), context).extractAll();
    expect(fromProgram).toHaveLength(1);
    expect(fromView).toHaveLength(1);
    // One program, one snapshot: the graphs are the same objects.
    expect(fromView[0]).toBe(fromProgram[0]);
  });

  it('collectTokenEntries reads a view as it reads its program', () => {
    const root = project();
    const resolved = resolveProjectConfig(root);
    const program = createFastProgram(resolved.fileNames, resolved.options);
    emitUnderRoot(program, root);
    const fromProgram = collectTokenEntries(program, root, root);
    const fromView = collectTokenEntries(TSContext.view(program), root, root);
    expect(fromProgram.map((entry) => entry.exportName)).toEqual(['UserToken']);
    expect(fromView).toEqual(fromProgram);
  });

  it('snapshotFor gives one snapshot for a program and its view', () => {
    const root = project();
    const resolved = resolveProjectConfig(root);
    const program = createFastProgram(resolved.fileNames, resolved.options);
    const context = { root, validation: 'strict' } as const;
    expect(snapshotFor(TSContext.view(program), context)).toBe(snapshotFor(program, context));
  });
});
