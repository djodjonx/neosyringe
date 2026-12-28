import { sameFile } from '../../core/tests/helpers/tsPath';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ts from 'typescript';

vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));

import { TSContext } from '@djodjonx/neosyringe-core/context';
import transformer from '../src/transformer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const scratch: string[] = [];
afterEach(() => {
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function check(profile: 'full' | 'minimal', closed: boolean, invalid: boolean, context: boolean): number[] {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-resolve-types-')));
  scratch.push(dir);
  const file = path.join(dir, 'entry.ts');
  const calls = invalid ? `
    const badClass = target.resolve<Date>(Logger);
    const badInterface = target.resolve<Date>(clock);
    const badProperty = target.resolve<Date>(count);
    const badAllClass = target.resolveAll<Date>(Plugin);
    const badAllInterface = target.resolveAll<Date>(tick);
    const badAllProperty = target.resolveAll<Date>(size);
  ` : `
    const logger: Logger = target.resolve<Logger>(Logger);
    const now: number = target.resolve(clock).now();
    const value: number = target.resolve<number>(count);
    const plugins: Plugin[] = target.resolveAll<Plugin>(Plugin);
    const ticks: Tick[] = target.resolveAll(tick);
    const sizes: number[] = target.resolveAll(size);
  `;
  writeFileSync(file, `
    import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
    export class Logger { log(): string { return 'ok'; } }
    export interface Clock { now(): number; }
    export class Plugin { run(): void {} }
    export interface Tick { at(): number; }
    export class Consumer { readonly ready = true; }
    export class Settings { constructor(readonly count: number, readonly size: number) {} }
    const clock = useInterface<Clock>();
    const count = useProperty<number>(Settings, 'count');
    const tick = useInterface<Tick>();
    const size = useProperty<number>(Settings, 'size');
    const container = defineBuilderConfig({
      name: 'GenericSafety', runtime: { profile: '${profile}' },
      ${closed ? 'optimization: { mode: "closed", roots: [Logger, clock, count, Consumer, { all: Plugin }, { all: tick }, { all: size }] },' : ''}
      injections: [
        { token: Logger },
        { token: clock, useValue: { now: () => 1 } },
        { token: count, useFactory: true, dependencies: [], provider: () => 2 },
        { token: Plugin, multi: true },
        { token: tick, useFactory: true, dependencies: [], provider: () => ({ at: () => 1 }), multi: true },
        { token: size, useFactory: true, dependencies: [], provider: () => 3, multi: true },
        { token: Consumer, useFactory: true, dependencies: [Logger, clock, count, { all: Plugin }, { all: tick }, { all: size }], provider: (ctx) => {
          ${context ? `const target = ctx; ${calls}` : ''}
          return new Consumer();
        } },
      ],
    });
    ${context ? '' : `const target = container; ${calls}`}
  `);
  const config = { compilerOptions: {
    target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler',
    strict: true, skipLibCheck: true, lib: ['ES2022'], types: [],
    paths: { '@djodjonx/neosyringe': [path.join(root, 'packages/neosyringe/src/index.ts')] },
  } };
  const configPath = path.join(dir, 'tsconfig.json');
  writeFileSync(configPath, JSON.stringify(config));
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, dir, undefined, configPath);
  const original = ts.createProgram([file], parsed.options);
  const transformed = transformer(original, undefined, { project: configPath }, { ts });
  expect(transformed.getSourceFile(file)?.text).toContain('class NeoContainer_');
  const diagnostics = ts.getPreEmitDiagnostics(transformed).filter(d => !d.file || sameFile(d.file.fileName, file));
  if (!invalid) expect(diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n'))).toEqual([]);
  return diagnostics.map(d => d.code);
}

describe('public resolution after program transformation', () => {
  for (const profile of ['full', 'minimal'] as const) {
    for (const closed of [false, true]) {
      for (const context of [false, true]) {
        const label = `${profile}/${closed ? 'closed' : 'open'}/${context ? 'context' : 'container'}`;
        it(`${label} preserves compatible explicit generics and inference`, () => {
          expect(check(profile, closed, false, context)).toEqual([]);
        }, 30_000);
        it(`${label} rejects incompatible explicit generics for classes, interfaces and properties`, () => {
          expect(check(profile, closed, true, context)).toEqual(Array.from({ length: 6 }, () => 2345));
        }, 30_000);
      }
    }
  }
});
