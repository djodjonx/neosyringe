import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import type { ProgramTransformerExtras } from 'ts-patch';
import transformer from '../src/transformer';

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('transformer on TypeScript 7.1', () => {
  // Contract name: the transformer names neosyringe-check build on 7.1.2 (renamed from `the transformer stops on 7.1.2`)
  it('the transformer names neosyringe-check build on 7.1.2', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neo-ts71-tf-'));
    scratch.push(dir);
    const file = path.join(dir, 'container.ts');
    writeFileSync(file, 'export const ready = 1;\n');
    const program = ts.createProgram([file], { strict: true, noEmit: true, noLib: true, types: [] });
    for (const version of ['7.1.2', '7.1.3', '7.1.0-beta']) {
      const extras = { ts: { ...ts, version } } as ProgramTransformerExtras;
      expect(() => transformer(program, undefined, {}, extras), version).toThrow(
        `NEO_TYPESCRIPT_UNSUPPORTED: typescript ${version} runs through the NeoSyringe bundler plugin or \`neosyringe-check build\` only: use @djodjonx/neosyringe-plugin with Vite, Rollup, webpack or esbuild, or run \`neosyringe-check build\` in a project that builds with tsc only.`,
      );
    }
  });
});
