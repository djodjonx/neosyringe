#!/usr/bin/env node
// Positional paths, and `--candidate-sources` for every `packages/*/src/**/*.ts` of the working directory.
// No arguments is a clean run.
import { readFileSync } from 'node:fs';
import * as ts from 'typescript';
import { assertNoUnsafeTypes, candidateSources } from './lib/no-unsafe-types.mjs';

const args = process.argv.slice(2);
const files = [
  ...args.filter((argument) => argument !== '--candidate-sources'),
  ...(args.includes('--candidate-sources') ? candidateSources(process.cwd()) : []),
];
try {
  for (const file of files) {
    assertNoUnsafeTypes(ts, readFileSync(file, 'utf8'), file);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
}
