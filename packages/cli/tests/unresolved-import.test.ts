import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  containerFile,
  didYouMean,
  LOGGER,
  needsExtension,
  removeProjects,
  unresolvedAt,
  unresolvedNameAt,
  writeProject,
} from '../../core/tests/helpers/unresolvedProject';

// Acceptance line -> test: A11 CLI message, A1 bad resolve. Needs `pnpm build`.

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.mjs');

afterEach(removeProjects);

/** Exports the interface and the container the token calls ask for. */
const K = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export interface ILog {}',
  "export const app = defineBuilderConfig({ name: 'K', injections: [] });",
  '',
].join('\n');

describe('an import that names no module on the command line', () => {
  it('CLI message', () => {
    const container = containerFile(["import { Logger } from './logger';"], ['{ token: Logger }']);
    const root = writeProject({ 'src/logger.ts': LOGGER, 'src/container.ts': container });

    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

    const report = JSON.parse(ran.stdout) as { errors: Array<{ file: string; message: string }> };
    expect(report.errors.map((error) => [error.file, error.message])).toEqual([
      ['src/container.ts', unresolvedAt('src/container.ts', container, './logger', needsExtension('./logger'))],
    ]);
    expect(ran.status).toBe(1);
  }, 60_000);
});

describe('a token call over a broken import on the command line', () => {
  it('bad resolve', () => {
    const app = [
      "import { useInterface } from '@djodjonx/neosyringe';",
      "import type { ILogg } from './k.js';",
      "import { app } from './k.js';",
      'export const log = app.resolve(useInterface<ILogg>());',
      '',
    ].join('\n');
    const root = writeProject({ 'src/k.ts': K, 'src/app.ts': app });

    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

    const report = JSON.parse(ran.stdout) as { errors: Array<{ file: string; message: string; hint?: string }> };
    const message = unresolvedNameAt('src/app.ts', app, 'ILogg', app.indexOf('ILogg'), didYouMean('./k.js', 'ILogg', 'ILog'));
    expect(report.errors.map((error) => [error.file, error.message])).toEqual([['src/app.ts', message]]);
    expect(report.errors[0]?.hint).toMatch(/check that its import resolves/);
    expect(ran.status).toBe(1);
  }, 60_000);
});
