import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OK_CONTAINER, assertBuilt, buildSandbox, release, type Sandbox } from './helpers/plugin-sandbox';

// Acceptance line A6 of #588: on TypeScript 7.1.2 a references-only tsconfig names the project that lists the file. Needs `pnpm build`.

let sandbox: Sandbox | undefined;
beforeAll(() => {
  assertBuilt();
  sandbox = buildSandbox('native');
});
afterAll(() => release(sandbox));

/** A root tsconfig of two references, one of which lists `src/main.ts`, and a file that neither lists. */
function referencesProject(root: string): string {
  const directory = path.join(root, 'projects/references');
  mkdirSync(path.join(directory, 'src'), { recursive: true });
  const json = (name: string, value: object): void => writeFileSync(path.join(directory, name), JSON.stringify(value));
  const options = { composite: true, target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, noEmit: true };
  json('tsconfig.json', { files: [], references: [{ path: './tsconfig.node.json' }, { path: './tsconfig.app.json' }] });
  json('tsconfig.node.json', { compilerOptions: options, files: ['build.ts'] });
  json('tsconfig.app.json', { compilerOptions: options, include: ['src'] });
  writeFileSync(path.join(directory, 'build.ts'), 'export {};\n');
  writeFileSync(path.join(directory, 'src/main.ts'), OK_CONTAINER);
  writeFileSync(path.join(directory, 'alone.ts'), OK_CONTAINER);
  writeFileSync(path.join(directory, 'run.mjs'), `import { readFileSync } from 'node:fs';
const { neoSyringePlugin } = await import('@djodjonx/neosyringe-plugin');
const said = [];
for (const name of ['src/main.ts', 'alone.ts']) {
  const plugin = neoSyringePlugin.vite({});
  const transform = typeof plugin.transform === 'function' ? plugin.transform : plugin.transform.handler;
  const id = process.cwd() + '/' + name;
  try {
    await transform.call({ warn() {}, addWatchFile() {} }, readFileSync(id, 'utf8'), id);
    said.push('no error');
  } catch (error) {
    said.push(error.message);
  }
}
process.stdout.write(JSON.stringify(said), () => process.exit(0));
`);
  return directory;
}

describe('a tsconfig of references only', () => {
  it('A6 on 7.1', () => {
    const directory = referencesProject(sandbox!.root);

    const ran = spawnSync(process.execPath, ['run.mjs'], { cwd: directory, encoding: 'utf8', timeout: 120_000 });
    expect(ran.status, ran.stderr).toBe(0);
    const [listed, unlisted] = JSON.parse(ran.stdout) as [string, string];

    expect(listed).toContain('Set the plugin option project to "tsconfig.app.json".');
    expect(unlisted).toContain('None of them lists alone.ts.');
  }, 300_000);
});
