import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildViteAt, errorText } from './helpers/bundler-builds';
import {
  containerFile,
  LOGGER,
  needsExtension,
  noSuchModule,
  removeProjects,
  unresolvedAt,
  writeProject,
} from '../../packages/core/tests/helpers/unresolvedProject';

// Acceptance line -> test: A11 agree. The job `TypeScript 7.1` runs it on the native binding. Needs `pnpm build`.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');

describe('an import that names no module, end to end', () => {
  beforeAll(() => {
    expect(existsSync(cli), 'run pnpm build').toBe(true);
  });
  afterEach(removeProjects);

  it('agree', async () => {
    const container = containerFile(
      ["import { Logger } from './logger';", "import { Gone } from './gone.js';", 'class Service { constructor(public gone: Gone) {} }'],
      ['{ token: Logger }', '{ token: Service }'],
    );
    const root = writeProject({ 'src/logger.ts': LOGGER, 'src/container.ts': container });

    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const fromCli = (JSON.parse(ran.stdout) as { errors: Array<{ message: string }> }).errors.map((error) => error.message).sort();
    let fromPlugin: string[] = [];
    try {
      await buildViteAt({ dir: root, root, cwd: root, project: `${root}/tsconfig.json`, entry: 'src/container.ts' });
    } catch (error) {
      // Vite repeats a message in the error it wraps: each line once.
      fromPlugin = [...new Set(errorText(error).match(/^NEO_[A-Z_]+: .*$/gm))].sort();
    }

    const expected = [
      unresolvedAt('src/container.ts', container, './logger', needsExtension('./logger')),
      unresolvedAt('src/container.ts', container, './gone.js', noSuchModule('./gone.js')),
    ].sort();
    expect({ cli: fromCli, plugin: fromPlugin }).toEqual({ cli: expected, plugin: expected });
  }, 120_000);
});
