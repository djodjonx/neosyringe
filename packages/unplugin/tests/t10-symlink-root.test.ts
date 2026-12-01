import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';
import { NEO, Workspace } from './helpers/session-harness';

/**
 * Topic 10, build path. The ids of a bundle come from the project-relative path of each file. A tsconfig given through
 * a symlink and the same tsconfig given by its real path name one project: the bundles are the same bytes.
 */

const workspace = new Workspace();
const links: string[] = [];

afterEach(async () => {
  await workspace.release();
  for (const dir of links.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FILES: Record<string, string> = {
  'logger.ts': 'export interface ILogger { log(message: string): string }\n',
  'impl.ts': "import type { ILogger } from './logger';\nexport class Logger implements ILogger { log(message: string): string { return `log:${message}`; } }\n",
  'app.ts': `${NEO}
import { useInterface } from '@djodjonx/neosyringe';
import type { ILogger } from './logger';
import { Logger } from './impl';
export const container = defineBuilderConfig({ injections: [{ token: useInterface<ILogger>(), provider: Logger }] });
export const answer = container.resolve(useInterface<ILogger>()).log('x');
`,
};

async function bundle(project: string, entry: string, minify: boolean): Promise<string> {
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    minify,
    plugins: [neoSyringePlugin.esbuild({ project })],
  });
  return result.outputFiles[0].text;
}

describe('T10 build path through a symlink', () => {
  it('T10-R1 a project reached through a symlink gets the ids of its real path', async () => {
    const base = realpathSync(mkdtempSync(path.join(tmpdir(), 't10-r1-')));
    links.push(base);
    const real = path.join(base, 'real');
    mkdirSync(real);
    workspace.writeTsconfig(real);
    workspace.writeFiles(real, FILES);
    const link = path.join(base, 'link');
    symlinkSync(real, link, 'junction');
    workspace.chdir(real);
    const entry = path.join(real, 'app.ts');
    for (const minify of [false, true]) {
      const direct = await bundle(path.join(real, 'tsconfig.json'), entry, minify);
      const linked = await bundle(path.join(link, 'tsconfig.json'), entry, minify);
      expect(direct).toContain('log:');
      expect(linked).toBe(direct);
    }
  });
});
