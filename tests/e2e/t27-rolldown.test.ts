import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildWithRolldown,
  rolldownBuildErrors,
  rolldownProject,
  watchWithRolldown,
  type RolldownWatcher,
} from './helpers/bundler-builds';

// T27: Rolldown is a supported bundler. Real Rolldown builds with the plugin from the sources and no TypeScript plugin:
// Rolldown strips the TypeScript itself.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
interface TraceMapApi {
  TraceMap: new (map: string) => object;
  originalPositionFor: (map: object, position: { line: number; column: number }) => { source: string | null; line: number | null };
}
const { TraceMap, originalPositionFor } = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'))(
  '@jridgewell/trace-mapping',
) as TraceMapApi;
const exampleDir = path.join(repoRoot, 'examples/getting-started');
const EXAMPLE_FILES = ['services/logger.ts', 'services/user.service.ts', 'container.ts', 'main.ts'];
const scratch: string[] = [];
const watchers: RolldownWatcher[] = [];

afterEach(async () => {
  for (const watcher of watchers.splice(0)) await watcher.close();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratchDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** Runs a cjs bundle in a Node process of its own, so that the positions of a stack are those of the bundle. */
function runCjs(dir: string, code: string): { status: number | null; stdout: string; stderr: string } {
  const file = path.join(dir, 'bundle.cjs');
  writeFileSync(file, code);
  const env: Record<string, string | undefined> = { ...process.env, NO_COLOR: '1' };
  delete env.FORCE_COLOR;
  const ran = spawnSync(process.execPath, [file], { cwd: dir, encoding: 'utf8', env });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

const MISSING_DEPENDENCY = {
  'logger.ts': 'export interface ILogger { log(message: string): void }\n',
  'user.service.ts': [
    "import type { ILogger } from './logger';",
    'export class UserService { constructor(private logger: ILogger) {} }',
    '',
  ].join('\n'),
  'app.ts': [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    "import { UserService } from './user.service';",
    'export const container = defineBuilderConfig({ name: "App", injections: [{ token: UserService }] });',
    'console.log(container.resolve(UserService));',
    '',
  ].join('\n'),
};

const USAGE_FILES = {
  'types.ts': 'export interface IFromA { id: number }\n',
  'container.ts': [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export const c = defineBuilderConfig({ injections: [] });',
    '',
  ].join('\n'),
  'usage.ts': [
    "import { useInterface } from '@djodjonx/neosyringe';",
    "import type { IFromA } from './types';",
    "import { c } from './container';",
    'export const read = () => c.resolve(useInterface<IFromA>());',
    '',
  ].join('\n'),
  'app.ts': "import './usage';\n",
};

describe('T27 rolldown', () => {
  it('T27 rolldown builds the README example and the bundle prints John Doe', async () => {
    const files: Record<string, string> = {};
    for (const name of EXAMPLE_FILES) files[name] = readFileSync(path.join(exampleDir, name), 'utf8');
    const built = await buildWithRolldown(files, {
      entry: 'main.ts',
      compilerOptions: { verbatimModuleSyntax: true, erasableSyntaxOnly: true },
    });
    const dir = scratchDir('t27-run-');
    const ran = runCjs(dir, built.code);
    expect(ran.status, ran.stderr).toBe(0);
    expect(ran.stdout).toContain('[LOG] Creating user: John Doe');
  }, 60_000);

  it('T27 rolldown rejects a missing constructor dependency with NEO_MISSING_PROVIDER', async () => {
    const text = await rolldownBuildErrors(MISSING_DEPENDENCY);
    expect(text).toContain('ILogger');
    expect(text).toContain('UserService');
    expect(text).toContain('NEO_MISSING_PROVIDER');
  }, 60_000);

  it('T27 rolldown rejects an unregistered resolve token with its position', async () => {
    const text = await rolldownBuildErrors(USAGE_FILES);
    expect(text).toContain('NEO_MISSING_PROVIDER');
    expect(text.replace(/\u001b\[[0-9;]*m/g, '')).toMatch(/usage\.ts:4:\d+/);
  }, 60_000);

  it('T27 rolldown alias only fails NEO_CONFIG_UNSUPPORTED and tsconfig paths builds', async () => {
    const files = {
      'src/di.ts': "export { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n",
      'src/types.ts': 'export class Db { q() { return 1; } }\n',
      'src/container.ts': [
        "import { defineBuilderConfig } from '@/di';",
        "import { Db } from './types';",
        "export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] });",
        'export function run() {',
        '  return container.resolve(Db).q();',
        '}',
        '',
      ].join('\n'),
    };
    const text = await rolldownBuildErrors(files, { alias: { '@': 'src' }, entry: 'src/container.ts' });
    expect(text).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(text).toContain("'@/di'");
    const built = await buildWithRolldown(files, {
      alias: { '@': 'src' },
      paths: { '@/*': ['./src/*'] },
      entry: 'src/container.ts',
    });
    const record: { exports: { run?: () => unknown } } = { exports: {} };
    new Function('module', 'exports', 'require', built.code)(record, record.exports, (id: string) => {
      throw new Error(`unexpected require ${id}`);
    });
    expect(record.exports.run?.()).toBe(1);
  }, 60_000);

  it('T27 rolldown watch rewrites the call, then ERROR, then END', async () => {
    const services = (constructor: string): string => [
      'export class Dep { value = 1; }',
      `export class Service { ${constructor} }`,
      '',
    ].join('\n');
    const dir = rolldownProject({
      'services.ts': services('constructor() {}'),
      'container.ts': [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        "import { Dep, Service } from './services';",
        "export const container = defineBuilderConfig({ name: 'W', injections: [{ token: Dep }, { token: Service }] });",
        '',
      ].join('\n'),
      'app.ts': [
        "import { container } from './container';",
        "import { Service } from './services';",
        'export const service = container.resolve(Service);',
        '',
      ].join('\n'),
    });
    scratch.push(dir);
    const outFile = path.join(dir, 'dist/app.js');
    const outcomes: { code: string; text: string }[] = [];
    let wake: (() => void) | undefined;
    vi.stubEnv('NODE_ENV', 'production');
    const watcher = watchWithRolldown(dir);
    watchers.push(watcher);
    watcher.on('event', (event) => {
      if (event.code === 'END' || event.code === 'ERROR') {
        const error = event.error;
        const text = error instanceof Error ? error.message : String(error ?? '');
        outcomes.push({ code: event.code, text });
        wake?.();
      }
    });
    const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    const outcomeNumber = async (count: number): Promise<{ code: string; text: string }> => {
      while (outcomes.length < count) await new Promise<void>((resolve) => { wake = resolve; });
      wake = undefined;
      return outcomes[count - 1] as { code: string; text: string };
    };
    // The file watcher may not be ready when a build ends: write again until a new outcome arrives. A build that is slower than the
    // wait (the 7.1 compiler answers through a process) ends once more for each write. So an edit starts when the builds of the
    // previous one have stopped, and its outcome is the first one after its write: a late end of the previous edit is never taken for it.
    const edit = async (text: string): Promise<{ code: string; text: string }> => {
      let seen: number;
      do {
        seen = outcomes.length;
        await settle(1500);
      } while (seen !== outcomes.length);
      const before = outcomes.length;
      for (let attempt = 1; outcomes.length === before; attempt += 1) {
        writeFileSync(path.join(dir, 'services.ts'), `${text}// edit ${attempt}\n`);
        await settle(700);
      }
      return outcomes[before] as { code: string; text: string };
    };
    try {
      expect((await outcomeNumber(1)).code).toBe('END');
      expect(readFileSync(outFile, 'utf8')).toContain('new Service()');
      const rewritten = await edit(services('constructor(public dep: Dep) {}'));
      expect(rewritten.code).toBe('END');
      const output = readFileSync(outFile, 'utf8');
      expect(output).not.toContain('new Service()');
      expect(output).toMatch(/new Service\(\s*\w[^)]*\)/);
      const broken = await edit(
        "export class Dep { value = 1; }\nexport class Unregistered {}\nexport class Service { constructor(public other: Unregistered) {} }\n",
      );
      expect(broken.code).toBe('ERROR');
      expect(broken.text).toContain('NEO_MISSING_PROVIDER');
      // Restoring the text of the first edit: the call of that edit comes back in the unchanged container.
      const restored = await edit(services('constructor(public dep: Dep) {}'));
      expect(restored.code).toBe('END');
      expect(readFileSync(outFile, 'utf8')).toMatch(/new Service\(\s*\w[^)]*\)/);
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  it('T27 rolldown maps a copied factory to part.ts:4 minified and not', async () => {
    const files = {
      'part.ts': [
        "import { definePartialConfig } from '@djodjonx/neosyringe';",
        'export class Box { value = 1; }',
        'export const part = definePartialConfig({',
        "  injections: [{ token: Box, useFactory: true, dependencies: [], provider: () => { throw new Error('T27_BOOM'); } }],",
        '});',
        '',
      ].join('\n'),
      'app.ts': [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        "import { Box, part } from './part';",
        'export const container = defineBuilderConfig({ extends: [part], injections: [] });',
        'container.resolve(Box);',
        '',
      ].join('\n'),
    };
    for (const minify of [false, true]) {
      const built = await buildWithRolldown(files, { minify });
      expect(built.map, `map of the ${minify ? 'minified' : 'plain'} chunk`).not.toBe('');
      const dir = scratchDir('t27-map-');
      const ran = runCjs(dir, built.code);
      expect(ran.stderr).toContain('T27_BOOM');
      const tracer = new TraceMap(built.map);
      const bundle = path.join(dir, 'bundle.cjs').replace(/\\/g, '/');
      const frames = ran.stderr.split('\n').flatMap((frame) => {
        const normalized = frame.replace(/\\/g, '/');
        if (!normalized.includes(bundle)) return [];
        const match = [...normalized.matchAll(/:(\d+):(\d+)/g)].pop();
        if (!match) return [];
        const original = originalPositionFor(tracer, { line: Number(match[1]), column: Number(match[2]) - 1 });
        return original.source === null || original.line === null
          ? []
          : [`${path.basename(original.source)}:${original.line}`];
      });
      expect(frames, `${minify ? 'minified' : 'plain'} stack`).toContain('part.ts:4');
    }
  }, 60_000);

  it('T27 the plugin package pins rolldown exactly and names it in its description', () => {
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'packages/unplugin/package.json'), 'utf8')) as {
      description: string;
      devDependencies: Record<string, string>;
    };
    expect(manifest.devDependencies.rolldown).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.description).toContain('Rolldown');
  });
});
