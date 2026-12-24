#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { version } from 'typescript';
import { typescriptGuard } from '../tscGuard';

// Imports `version` only: the main entry of typescript 7 exports nothing else.
// The folder of the same `typescript`, resolved from the plugin and not from the working directory.
const typescriptDir = path.dirname(createRequire(import.meta.url).resolve('typescript/package.json'));
const result = typescriptGuard(version, typescriptDir);
if (result.stderr !== '') process.stderr.write(`${result.stderr}\n`);
process.exitCode = result.exitCode;
