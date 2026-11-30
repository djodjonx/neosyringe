import * as ts from 'typescript';
import { expect, it, vi } from 'vitest';
import { resolveProjectConfig } from '../src/resolveProjectConfig';

it('reports malformed JSON through the public error even when the config path contains backslashes', () => {
  const read = vi.spyOn(ts.sys, 'readFile').mockReturnValue('{ "compilerOptions": ');
  try {
    expect(() => resolveProjectConfig(process.cwd(), 'C:\\virtual\\broken\\tsconfig.json'))
      .toThrow(/\[NeoSyringe\] Could not read .*tsconfig\.json:/);
  } finally {
    read.mockRestore();
  }
});
