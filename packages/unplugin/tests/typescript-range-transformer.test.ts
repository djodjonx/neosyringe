import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import type { ProgramTransformerExtras } from 'ts-patch';
import transformer from '../src/transformer';

const MESSAGE = 'NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 || ~7.1.2; found 7.0.2. Install a supported version: npm install -D "typescript@~5.9.3 || ~6.0.3 || ~7.1.2".';
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('transformer typescript range', () => {
  it('the transformer throws the message when tsInstance.version is 7.0.2', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neo-ts-range-tf-'));
    scratch.push(dir);
    const file = path.join(dir, 'container.ts');
    writeFileSync(file, 'export const ready = 1;\n');
    const program = ts.createProgram([file], { strict: true, noEmit: true, noLib: true, types: [] });
    const extras = { ts: { ...ts, version: '7.0.2' } } as ProgramTransformerExtras;

    expect(() => transformer(program, undefined, {}, extras)).toThrow(MESSAGE);
  });
});
