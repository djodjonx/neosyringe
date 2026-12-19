import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { Generator } from '../../src/generator/Generator';
import { collectTokenEntries } from '../../src/analyzer/tokensManifestEntries';
import { writeTokensManifest } from '../../src/generator/tokensManifest';
import { resolveProjectConfig } from '../../src/resolveProjectConfig';
import { TSContext } from '../../src/TSContext';
import { emitUnderRoot } from '../emitUnderRoot';
import { createFastProgram, warmLibCache } from '../fastProgram';
import { EMITTERS, type Emitter } from '../helpers/t06-run';
import { analysisContext } from '../helpers/analysisContext';

/**
 * F22 (topic 22), the id a subscriber reads against the id the build writes. `registrationId` of an event is the token id
 * of the graph; a package that consumes a token from another package finds it in the tokens manifest under `runtimeKey`.
 * The two must be the same text, or a dashboard cannot join an event with the manifest of the package that exports the
 * token. The project is a real temporary one: the manifest and the container come from the same `ts.Program`, so the key
 * is the one a build writes, not a key the test computed.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const neosyringeEntry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');
const scratch: string[] = [];

function writeProject(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-registration-'));
  scratch.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@acme/observed', version: '1.0.0' }));
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      rootDir: 'src',
      outDir: 'dist',
      declaration: true,
      skipLibCheck: true,
      lib: ['ES5'],
      types: [],
      paths: { '@djodjonx/neosyringe': [neosyringeEntry] },
    },
    include: ['src'],
  }));
  const src = path.join(root, 'src');
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(src, 'tokens.ts'), `
    import { useInterface } from '@djodjonx/neosyringe';
    export interface IPort { name: string }
    export interface IItem { name: string }
    export const Port = useInterface<IPort>();
    export const Item = useInterface<IItem>();
  `);
  writeFileSync(path.join(src, 'box.ts'), `
    import { defineBuilderConfig } from '@djodjonx/neosyringe';
    import { Item, Port } from './tokens';
    export const box = defineBuilderConfig({
      name: 'RegistrationBox',
      injections: [
        { token: Port, useFactory: true, dependencies: [], provider: () => ({ name: 'port' }) },
        { token: Item, useFactory: true, multi: true, dependencies: [], provider: () => ({ name: 'first' }) },
        { token: Item, useFactory: true, multi: true, dependencies: [], provider: () => ({ name: 'second' }) },
      ],
    });
  `);
  return root;
}

interface Observed {
  box: object;
}

function run(emitter: Emitter, source: string, graphName: string): Observed {
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: false },
  }).outputText;
  const record: { exports: Record<string, object | undefined> } = { exports: {} };
  const execute = new Function('parent', 'module', 'exports', 'require', js) as (
    parent: undefined,
    module: { exports: Record<string, object | undefined> },
    exports: Record<string, object | undefined>,
    require: (id: string) => Record<string, never>,
  ) => void;
  execute(undefined, record, record.exports, () => ({}));
  const box = record.exports[graphName];
  if (box === undefined) throw new Error(`generated module did not export ${graphName} (${emitter})`);
  return { box };
}

function call(owner: object, name: string, ...args: unknown[]): unknown {
  const method: unknown = Reflect.get(owner, name);
  if (typeof method !== 'function') throw new Error(`missing member ${name}`);
  return Reflect.apply(method, owner, args);
}

function registrationIdOf(event: unknown): unknown {
  return typeof event === 'object' && event !== null ? Reflect.get(event, 'registrationId') : undefined;
}

describe('F22 registrationId and the tokens manifest', () => {
  beforeAll(() => {
    warmLibCache();
  });

  afterAll(() => {
    for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  });

  for (const emitter of EMITTERS) {
    it(`O10m registrationId equals the runtimeKey of the tokens manifest, a multi contribution is multi:<runtimeKey>:<index> (${emitter})`, () => {
      const root = writeProject();
      const resolved = resolveProjectConfig(root);
      const program = createFastProgram(resolved.fileNames, resolved.options);
      emitUnderRoot(program, root);
      const manifest = writeTokensManifest({ entries: collectTokenEntries(program, root, root), packageRoot: root, contractVersion: 'contract-a' });
      const keyOf = (exportName: string): string => {
        const entry = manifest.tokens.find((token) => token.exportName === exportName);
        if (entry === undefined) throw new Error(`the manifest has no token ${exportName}`);
        return entry.runtimeKey;
      };
      const graphs = new Analyzer(program, analysisContext({ root })).extractAll();
      const graph = graphs.find((item) => item.exportedVariableName === 'box');
      if (graph === undefined) throw new Error('missing container box');
      const source = new Generator(
        graph,
        false,
        undefined,
        false,
        false,
        emitter,
        { root },
        undefined,
        undefined,
        { observation: true },
      ).generate();
      const { box } = run(emitter, source, 'box');
      const seen: unknown[] = [];
      const stop = call(box, 'observe', (event: unknown) => {
        seen.push(registrationIdOf(event));
      });
      try {
        call(box, 'resolve', keyOf('Port'));
        call(box, 'resolveAll', keyOf('Item'));
        expect(new Set(seen)).toEqual(new Set([
          keyOf('Port'),
          `multi:${keyOf('Item')}:0`,
          `multi:${keyOf('Item')}:1`,
        ]));
      } finally {
        if (typeof stop === 'function') Reflect.apply(stop, undefined, []);
      }
    });
  }
});
