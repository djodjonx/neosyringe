import path from 'node:path';
import * as esbuild from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { NEO, Workspace } from './helpers/session-harness';

/**
 * Topic 04, rebuild. esbuild has no closeBundle and no watcher event: a rebuild of one context starts a new session
 * every time. The project sources of that instance survive it, so an edit costs one parse, not one per file.
 * Another bundler frees them with the session.
 */

const workspace = new Workspace();
afterEach(() => workspace.release());

const FILES = 30;

function project(prefix: string): string {
  const dir = workspace.tempDir(prefix);
  workspace.chdir(dir);
  workspace.writeTsconfig(dir);
  const files: Record<string, string> = {};
  const imports: string[] = [];
  const tokens: string[] = [];
  for (let i = 0; i < FILES; i += 1) {
    files[`dep${i}.ts`] = `export class Dep${i} { constructor() {} }\n`;
    imports.push(`import { Dep${i} } from './dep${i}';`);
    tokens.push(`{ token: Dep${i} }`);
  }
  files['app.ts'] = `${NEO}\n${imports.join('\n')}\nexport const c = defineBuilderConfig({ injections: [${tokens.join(', ')}] });\nconsole.log(c);\n`;
  workspace.writeFiles(dir, files);
  return dir;
}

describe('T04 sources kept across rebuilds', () => {
  it('T04-R1 an esbuild rebuild parses only the edited project file', async () => {
    const dir = project('t04-r1-');
    const { plugin, hooks } = workspace.esbuild(path.join(dir, 'tsconfig.json'));
    const context = await esbuild.context({
      entryPoints: [path.join(dir, 'app.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
      plugins: [plugin],
    });
    try {
      await context.rebuild();
      const first = hooks.state.filesParsed;
      expect(first).toBeGreaterThanOrEqual(FILES + 1);
      writeFileSync(path.join(dir, 'dep7.ts'), 'export class Dep7 { constructor() {} }\nexport const edited = 1;\n');
      await context.rebuild();
      expect(hooks.state.filesParsed - first).toBe(1);
    } finally {
      await context.dispose();
    }
  });

  it('T04-R2 a rollup build retains no project source after closeBundle', () => {
    const dir = project('t04-r2-');
    const hooks = workspace.rollup(path.join(dir, 'tsconfig.json'));
    const cycle = (): number => {
      const before = hooks.state.filesParsed;
      hooks.buildStart(false);
      for (const name of ['app.ts', ...Array.from({ length: FILES }, (_, i) => `dep${i}.ts`)]) {
        hooks.transform(path.join(dir, name));
      }
      hooks.buildEnd();
      hooks.closeBundle(false);
      return hooks.state.filesParsed - before;
    };
    const first = cycle();
    const second = cycle();
    expect(first).toBeGreaterThanOrEqual(FILES + 1);
    // nothing was kept: the second build parses every project file again
    expect(second).toBe(first);
  });

  it('T04-R3 the retained sources are the files the last Program read, and no deleted file stays', async () => {
    const dir = project('t04-r3-');
    const { plugin, hooks } = workspace.esbuild(path.join(dir, 'tsconfig.json'));
    const context = await esbuild.context({
      entryPoints: [path.join(dir, 'app.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
      plugins: [plugin],
    });
    try {
      await context.rebuild();
      // the project files and the sources of the runtime the tsconfig maps in
      const before = hooks.state.projectSources?.size ?? 0;
      expect(before).toBeGreaterThanOrEqual(FILES + 1);
      // dep3.ts is deleted and no longer imported
      rmSync(path.join(dir, 'dep3.ts'));
      const app = readFileSync(path.join(dir, 'app.ts'), 'utf8')
        .replace("import { Dep3 } from './dep3';\n", '')
        .replace(', { token: Dep3 }', '');
      writeFileSync(path.join(dir, 'app.ts'), app);
      await context.rebuild();
      expect(hooks.state.projectSources?.size).toBe(before - 1);
      expect([...(hooks.state.projectSources?.keys() ?? [])].some((key) => key.endsWith('dep3.ts'))).toBe(false);
    } finally {
      await context.dispose();
    }
  });
});
