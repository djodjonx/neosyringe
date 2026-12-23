import * as path from 'node:path';
import type * as ts from 'typescript';
import { isDenoConfig } from '../shared/denoConfig';
import { readDenoConfigChain } from './denoProject';
import type { Compiler } from './types';

/**
 * The tsconfig plus every file `extends` makes the compiler read, in the order of the reads.
 * `readDirectory` stays empty: the analysis program is built from the entry, and `include` is not an input.
 * The chain of a `deno.json` is that file, the file of its `importMap` and its lock.
 */
export function readClassicConfigChain(compiler: Compiler, configPath: string): { file: string; text: string }[] {
  const root = path.resolve(configPath);
  if (isDenoConfig(root)) return readDenoConfigChain(compiler, root);
  const reads: { file: string; text: string }[] = [];
  const readFile = (file: string): string | undefined => {
    const text = compiler.sys.readFile(file);
    reads.push({ file: path.resolve(file), text: text ?? '' });
    return text;
  };
  const host: ts.ParseConfigHost = {
    useCaseSensitiveFileNames: compiler.sys.useCaseSensitiveFileNames,
    readDirectory: () => [],
    fileExists: compiler.sys.fileExists,
    readFile,
  };
  const read = compiler.readConfigFile(root.replace(/\\/g, '/'), readFile);
  if (!read.error) {
    compiler.parseJsonConfigFileContent(read.config, host, path.dirname(root), undefined, root.replace(/\\/g, '/'));
  }
  return reads;
}
