#!/usr/bin/env node
import { version } from 'typescript';
import { typescriptGuard } from '../tscGuard';

// Imports `version` only: the main entry of typescript 7 exports nothing else.
const result = typescriptGuard(version);
if (result.stderr !== '') process.stderr.write(`${result.stderr}\n`);
process.exitCode = result.exitCode;
