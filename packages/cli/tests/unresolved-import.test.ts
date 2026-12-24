import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  containerFile,
  LOGGER,
  needsExtension,
  removeProjects,
  unresolvedAt,
  writeProject,
} from '../../core/tests/helpers/unresolvedProject';

// Acceptance line -> test: A11 CLI message. Needs `pnpm build`.

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.mjs');

afterEach(removeProjects);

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
