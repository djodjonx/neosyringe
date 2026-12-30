import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXPECTED_DIR, GOLDEN_ROOT, TSCONFIG, entryOf, goldenCases } from './helpers/golden-corpus';
import { diagnosticsText, pluginOutputFrom, validationOf, type RawDiagnostic, type RawPluginResult } from './helpers/golden-outputs';
import { GOLDEN_PARTS, goldenParts } from './helpers/golden-parts';
import {
  BAD_CONTAINER,
  OK_CONTAINER,
  assertBuilt,
  REPO,
  buildSandbox,
  compilerOf,
  projectIn,
  relabelTypeScript,
  release,
  windowsPsIn,
  runChild,
  watchContainer,
  watchImporting,
  type Compiler,
  type Sandbox,
} from './helpers/plugin-sandbox';

// Acceptance line -> test:
// A2 plugin output, map and diagnostics of golden part <i> of 4 equal the stored files on 7.1.2 (every case is in one part)
// A3 the plugin selects typescript-native on 7.1.2
// A5 a Vite watch runs the transform on the changed file and its one importer / alone / and its two importers
// A6 compiler processes live during and die after a build, a failed build and a watch close
// Library-typed tokens and computed markers (#386): the DOM token ids, augmented or not, and the computed marker diagnostic.
// A9 (#387) a Rollup watch recovers from a killed compiler
//
// The plugin runs in a child (helpers/plugin-on-ts71-child.mjs) in a sandbox: copies of the built dist of the plugin, core, ui and
// neosyringe, beside a `typescript` that is the 7.1.2 package of core (`native`) or the TypeScript of the workspace (`classic`).
// Whatever this process links, the child reads that compiler. The stored golden files are only read. Needs `pnpm build`.
// A native build holds two compiler processes: the shared one of the binding (config, parse, resolution) and the one of the session.
// Compiler processes are counted with `ps` inside the child, at the end of the transform, in its error path and after the
// first run of a watch, where the session is open; and after the build, the failure and the close of the server.

const SLOW = 900_000;
const sandboxes: Partial<Record<Compiler, Sandbox>> = {};
const COMPILERS: readonly Compiler[] = ['native', 'classic'];
/** Processes are counted with `ps`, which Git for Windows does not offer in the form the child needs. */
const COUNTED = process.platform !== 'win32';

beforeAll(() => {
  assertBuilt();
  for (const compiler of COMPILERS) sandboxes[compiler] = buildSandbox(compiler);
});

afterAll(() => {
  for (const compiler of COMPILERS) release(sandboxes[compiler]);
});

function sandboxOf(compiler: Compiler): Sandbox {
  const found = sandboxes[compiler];
  if (found === undefined) throw new Error(`no sandbox for ${compiler}`);
  return found;
}

/** The value of a child field, or the error message of the child: the assertion then fails with the reason in its diff. */
function field<T>(result: Record<string, unknown>, name: string, read: (value: unknown) => T): T | string {
  return name in result ? read(result[name]) : String(result.error ?? `the child gave no ${name}`);
}

/** The version of the TypeScript a sandbox holds, as installed. */
const versionOf = (sandbox: Sandbox): string =>
  (JSON.parse(readFileSync(path.join(compilerOf(sandbox.compiler), 'package.json'), 'utf8')) as { version: string }).version;

const countOf = (value: unknown): number => (Array.isArray(value) ? value.length : -1);

/** A container that binds a DOM interface token, and exports what resolving it gives. */
const DOM_CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'class Target extends EventTarget {}',
  'const container = defineBuilderConfig({ injections: [{ token: useInterface<EventTarget>(), provider: Target }] });',
  'export const resolved = container.resolve(useInterface<EventTarget>()) instanceof Target;',
  '',
].join('\n');

const COMPUTED_CONTAINER = [
  "import * as neo from '@djodjonx/neosyringe';",
  "const key = 'defineBuilderConfig' as const;",
  'export class Service {}',
  'export const container = neo[key]({ injections: [{ token: Service }] });',
  '',
].join('\n');

/** A container and a mark the edits of a watch change. */
const MARKED_CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Service {}',
  'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
  "export const mark = 'MARK0';",
  '',
].join('\n');

/**
 * A preload for the child: the `kill` of a compiler process stops it instead and logs its id in `KILL_LOG`, and a shell ends it two
 * seconds later, so it ends after `close()` has returned. The shell leaves its wait in the background: that wait is not below the
 * child, so it is not counted, and it runs even when the child has exited.
 */
const SLOW_END = [
  "import { ChildProcess, execFileSync } from 'node:child_process';",
  "import { appendFileSync } from 'node:fs';",
  'const kill = ChildProcess.prototype.kill;',
  'ChildProcess.prototype.kill = function (signal) {',
  "  if (!this.spawnfile.endsWith('/tsc')) return kill.call(this, signal);",
  // Throws when the process is gone, which `close()` swallows: a second call logs nothing.
  "  process.kill(this.pid, 'SIGSTOP');",
  '  appendFileSync(process.env.KILL_LOG, `${this.pid}\\n`);',
  "  execFileSync('sh', ['-c', `(sleep 2; kill -CONT ${this.pid}; kill -TERM ${this.pid}) </dev/null >/dev/null 2>&1 &`], { stdio: 'ignore' });",
  '  return true;',
  '};',
  '',
].join('\n');

describe('the plugin on TypeScript 7.1.2', () => {
  it('the plugin selects typescript-native on 7.1.2', () => {
    const project = projectIn(sandboxOf('native'), 'selects', { 'container.ts': OK_CONTAINER });
    const result = runChild(sandboxOf('native'), 'build', { project, entry: 'container.ts' });
    expect({
      version: field(result, 'version', String),
      binding: field(result, 'binding', String),
      failed: field(result, 'failed', Boolean),
      ...(COUNTED ? { compilerProcesses: field(result, 'during', countOf) } : {}),
      generatedContainerInOutput: field(result, 'output', (output) => String(output).includes('NEO_CONTAINER_DESTROYED')),
    }).toEqual({
      version: versionOf(sandboxOf('native')),
      binding: 'typescript-native',
      failed: false,
      ...(COUNTED ? { compilerProcesses: 2 } : {}),
      generatedContainerInOutput: true,
    });
  }, SLOW);

  it('refuses a 7.2 pre-release', () => {
    const version = '7.2.0-dev.20261217.1';
    const sandbox = buildSandbox('native');
    try {
      relabelTypeScript(sandbox, version);
      const project = projectIn(sandbox, 'prerelease', { 'container.ts': OK_CONTAINER });
      const output = String(field(runChild(sandbox, 'esbuild', { project, entry: 'container.ts' }), 'output', String));
      expect(output).toContain(`NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 || ~7.1.2; found ${version}.`);
      expect(output).not.toContain('Reflect.get');
    } finally {
      release(sandbox);
    }
  }, SLOW);

  it.each(goldenParts(goldenCases()).map((cases, index) => [index + 1, cases] as const))(
    `plugin output, map and diagnostics of golden part %i of ${GOLDEN_PARTS} equal the stored files on 7.1.2`, (_part, cases) => {
    const result = runChild(sandboxOf('native'), 'golden', {
      root: GOLDEN_ROOT,
      tsconfig: TSCONFIG,
      cases: cases.map((golden) => ({ name: golden.name, entry: entryOf(golden), validation: validationOf(golden) })),
      // The messages spell the files relative to the working directory, as the stored ones do from the repository.
    }, { cwd: REPO });
    const rows = (result.rows ?? {}) as Record<string, { plugin: RawPluginResult; diagnostics: RawDiagnostic[] | null; failure?: string }>;
    const different: string[] = [];
    const read = (golden: string, file: string): string => readFileSync(path.join(EXPECTED_DIR, golden, file), 'utf8');
    for (const golden of cases) {
      const row = rows[golden.name];
      if (row === undefined) {
        different.push(`${golden.name}: no result (${String(result.error ?? 'missing')})`.slice(0, 300));
        continue;
      }
      const output = pluginOutputFrom(row.plugin);
      if (output.code !== read(golden.name, 'plugin.js')) different.push(`${golden.name}: plugin.js`);
      if (output.map !== read(golden.name, 'plugin.js.map')) different.push(`${golden.name}: plugin.js.map`);
      if (row.diagnostics === null || diagnosticsText(row.diagnostics) !== read(golden.name, 'diagnostics.json')) {
        different.push(`${golden.name}: diagnostics.json ${row.failure ?? ''}`.trim().slice(0, 300));
      }
    }
    expect({ binding: field(result, 'binding', String), different }).toEqual({ binding: 'typescript-native', different: [] });
  }, SLOW);

  /** The ids the transform runs on after one file is rewritten, by binding. The files are transformed once before. */
  function idsAfterChange(name: string, files: Record<string, string>, changed: string): Record<Compiler, unknown> {
    const names = Object.keys(files);
    const out = {} as Record<Compiler, unknown>;
    for (const compiler of COMPILERS) {
      const project = projectIn(sandboxOf(compiler), name, files);
      const result = runChild(sandboxOf(compiler), 'watch', { project, files: names, changed });
      out[compiler] = field(result, 'ids', (ids) => ids);
    }
    return out;
  }

  it('a Vite watch runs the transform on the changed file and its one importer', () => {
    const ids = idsAfterChange('one-importer', { 'a.ts': watchContainer('A'), 'b.ts': watchImporting('B', 'a', 'A'), 'c.ts': watchContainer('C') }, 'a.ts');
    expect(ids).toEqual({ native: ['a.ts', 'b.ts'], classic: ['a.ts', 'b.ts'] });
  }, SLOW);

  it('a Vite watch runs the transform on the changed file alone', () => {
    const ids = idsAfterChange('no-importer', { 'a.ts': watchContainer('A'), 'b.ts': watchImporting('B', 'a', 'A'), 'c.ts': watchContainer('C') }, 'c.ts');
    expect(ids).toEqual({ native: ['c.ts'], classic: ['c.ts'] });
  }, SLOW);

  it('a Vite watch runs the transform on the changed file and its two importers', () => {
    const ids = idsAfterChange('two-importers', { 'a.ts': watchContainer('A'), 'b.ts': watchImporting('B', 'a', 'A'), 'd.ts': watchImporting('D', 'a', 'A') }, 'a.ts');
    expect(ids).toEqual({ native: ['a.ts', 'b.ts', 'd.ts'], classic: ['a.ts', 'b.ts', 'd.ts'] });
  }, SLOW);

  it('the plugin gives DOM tokens the 5.9.3 ids on 7.1.2, augmented or not', () => {
    const projects = {
      plain: { 'container.ts': DOM_CONTAINER },
      augmented: { 'container.ts': DOM_CONTAINER, 'a-aug.d.ts': 'interface EventTarget {\n  augmented?: string;\n}\n' },
    };
    const seen = {} as Record<Compiler, Record<string, unknown>>;
    for (const compiler of COMPILERS) {
      seen[compiler] = {};
      for (const [name, files] of Object.entries(projects)) {
        const project = projectIn(sandboxOf(compiler), `dom-${name}`, files);
        const result = runChild(sandboxOf(compiler), 'build', { project, entry: 'container.ts' });
        const output = String(field(result, 'output', String));
        // The bundle runs from the sandbox: what it resolves is what the user's program resolves.
        const bundle = path.join(project, 'bundle.mjs');
        writeFileSync(bundle, output);
        const ran = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(pathToFileURL(bundle).href)}).then((m) => console.log(m.resolved))`], { encoding: 'utf8', timeout: 120_000 });
        seen[compiler][name] = {
          ids: field(result, 'failed', Boolean) === false ? [...new Set(output.match(/\bEventTarget_[0-9a-f]{8}\b/g) ?? [])] : output,
          resolved: ran.stdout.trim(),
        };
      }
    }
    const expected = {
      plain: { ids: ['EventTarget_e486f750'], resolved: 'true' },
      augmented: { ids: ['EventTarget_83fa8b63'], resolved: 'true' },
    };
    expect(seen).toEqual({ native: expected, classic: expected });
  }, SLOW);

  it('the plugin reports a computed marker on 7.1.2 as on 5.9.3', () => {
    const seen = {} as Record<Compiler, unknown>;
    for (const compiler of COMPILERS) {
      const project = projectIn(sandboxOf(compiler), 'computed', { 'container.ts': COMPUTED_CONTAINER });
      const result = runChild(sandboxOf(compiler), 'failure', { project, entry: 'container.ts' });
      const output = String(field(result, 'output', String)).split(project.split(path.sep).join('/')).join('<project>');
      seen[compiler] = /NEO_CONFIG_UNSUPPORTED: [^\n]*/.exec(output)?.[0] ?? output;
    }
    const diagnostic = 'NEO_CONFIG_UNSUPPORTED: non-analysable config form at <project>/container.ts:4:26. '
      + 'Supported alternative: a direct call, an import alias, or a property access such as neo.defineBuilderConfig({ ... }).';
    expect(seen).toEqual({ native: diagnostic, classic: diagnostic });
  }, SLOW);

  // SIGKILL and the exit of a killed process are those of POSIX.
  it.skipIf(process.platform === 'win32')('a Rollup watch recovers from a killed compiler', () => {
    const project = projectIn(sandboxOf('native'), 'recovers', { 'a.ts': MARKED_CONTAINER });
    const result = runChild(sandboxOf('native'), 'rollupWatch', { project, entry: 'a.ts', source: MARKED_CONTAINER });
    const builds = field(result, 'builds', (value) => value as { failed: boolean; message?: string; output?: string }[]);
    const all = typeof builds === 'string' ? [] : builds;
    const failures = all.filter((build) => build.failed).map((build) => build.message ?? '');
    expect({
      binding: field(result, 'binding', String),
      killed: field(result, 'killed', String),
      // At most one rebuild fails, and it names the compiler process.
      unexpectedFailures: failures.filter((message, index) => index > 0 || !message.includes('The compiler process failed')),
      lastBundleHoldsTheLastEdit: all.at(-1)?.output?.includes('MARK2') ?? false,
      closed: field(result, 'closed', (value) => value),
      left: field(result, 'left', (value) => value),
    }).toEqual({
      binding: 'typescript-native',
      killed: 'the session process',
      unexpectedFailures: [],
      lastBundleHoldsTheLastEdit: true,
      closed: true,
      left: [],
    });
  }, SLOW);

  // On Windows the `ps` of Git for Windows does not know `-A`: the child does not count processes there and still reports the files.
  it.skipIf(process.platform === 'win32')('a child that runs on Windows reports the files seen without counting processes', () => {
    const files = { 'a.ts': watchContainer('A'), 'b.ts': watchImporting('B', 'a', 'A'), 'c.ts': watchContainer('C') };
    const seen = {} as Record<Compiler, unknown>;
    for (const compiler of COMPILERS) {
      const sandbox = sandboxOf(compiler);
      const project = projectIn(sandbox, 'on-windows', files);
      const env = { CHILD_PLATFORM: 'win32', PATH: `${windowsPsIn(sandbox)}${path.delimiter}${process.env.PATH ?? ''}` };
      seen[compiler] = field(runChild(sandbox, 'watch', { project, files: Object.keys(files), changed: 'a.ts' }, { env }), 'ids', (ids) => ids);
    }
    expect(seen).toEqual({ native: ['a.ts', 'b.ts'], classic: ['a.ts', 'b.ts'] });
  }, SLOW);

  it.skipIf(process.platform === 'win32')('compiler processes live during and die after a build, a failed build and a watch close', () => {
    const seen = {} as Record<Compiler, Record<string, unknown>>;
    for (const compiler of COMPILERS) {
      const sandbox = sandboxOf(compiler);
      const ok = projectIn(sandbox, 'lifetime-ok', { 'container.ts': OK_CONTAINER });
      const bad = projectIn(sandbox, 'lifetime-bad', { 'container.ts': BAD_CONTAINER });
      const served = projectIn(sandbox, 'lifetime-watch', { 'a.ts': watchContainer('A'), 'b.ts': watchImporting('B', 'a', 'A') });
      const build = runChild(sandbox, 'build', { project: ok, entry: 'container.ts' });
      const failure = runChild(sandbox, 'failure', { project: bad, entry: 'container.ts' });
      const watch = runChild(sandbox, 'watch', { project: served, files: ['a.ts', 'b.ts'], changed: 'a.ts' });
      const lifetime = (result: Record<string, unknown>): { failed: unknown; during: unknown; after: unknown } => ({
        failed: 'watch' in result ? false : field(result, 'failed', Boolean),
        during: field(result, 'during', countOf),
        after: field(result, 'after', countOf),
      });
      seen[compiler] = { build: lifetime(build), failure: lifetime(failure), watch: lifetime({ ...watch, watch: true }) };
    }
    const live = (failed: boolean, during: number) => ({ failed, during, after: 0 });
    expect(seen).toEqual({
      native: { build: live(false, 2), failure: live(true, 2), watch: live(false, 2) },
      classic: { build: live(false, 0), failure: live(true, 0), watch: live(false, 0) },
    });
  }, SLOW);

  // SIGSTOP and SIGCONT are those of POSIX.
  it.skipIf(process.platform === 'win32')('compiler processes that end after close returns are waited for', () => {
    const sandbox = sandboxOf('native');
    const preload = path.join(sandbox.root, 'slow-end.mjs');
    writeFileSync(preload, SLOW_END);
    const lifetime = (scenario: 'build' | 'failure' | 'watch', args: unknown) => {
      const log = path.join(sandbox.root, `slow-end-${scenario}.log`);
      writeFileSync(log, '');
      const env = { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(preload).href}`, KILL_LOG: log };
      const result = runChild(sandbox, scenario, args, { env });
      return {
        failed: scenario === 'watch' ? false : field(result, 'failed', Boolean),
        during: field(result, 'during', countOf),
        held: new Set(readFileSync(log, 'utf8').split('\n').filter(Boolean)).size,
        after: field(result, 'after', countOf),
      };
    };
    const ok = projectIn(sandbox, 'slow-end-ok', { 'container.ts': OK_CONTAINER });
    const bad = projectIn(sandbox, 'slow-end-bad', { 'container.ts': BAD_CONTAINER });
    const served = projectIn(sandbox, 'slow-end-watch', { 'a.ts': watchContainer('A'), 'b.ts': watchImporting('B', 'a', 'A') });
    const ended = (failed: boolean) => ({ failed, during: 2, held: 2, after: 0 });
    expect({
      build: lifetime('build', { project: ok, entry: 'container.ts' }),
      failure: lifetime('failure', { project: bad, entry: 'container.ts' }),
      watch: lifetime('watch', { project: served, files: ['a.ts', 'b.ts'], changed: 'a.ts' }),
    }).toEqual({ build: ended(false), failure: ended(true), watch: ended(false) });
  }, SLOW);
});
