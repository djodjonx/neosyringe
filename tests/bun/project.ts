import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assertBuilt, buildSandbox, release, type Compiler, type Sandbox } from '../e2e/helpers/plugin-sandbox';
import { findBun } from './binary';

/**
 * Projects built by the real `Bun.build` with the built plugin, in a temporary folder with its own `node_modules`. The driver is
 * a script Bun runs: one plugin instance, then one `Bun.build` for each entry of the list, in the given working directory.
 */

const DRIVER = `import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
const { options, builds } = JSON.parse(process.argv[2]);
const plugin = neoSyringePlugin.bun(options);
const results = [];
for (const config of builds) {
  try {
    const built = await Bun.build({ target: 'bun', ...config, plugins: [plugin] });
    results.push({ success: built.success, message: built.logs.map(String).join('\\n') });
  } catch (error) {
    results.push({ success: false, message: [String(error), ...(error.errors ?? []).map(String)].join('\\n') });
  }
}
console.log('RESULT ' + JSON.stringify(results));
`;

/** What `Bun.build` is given, but the plugins. Relative paths start at the working directory of the driver. */
export interface BuildConfig {
  readonly entrypoints: readonly string[];
  readonly outdir?: string;
  readonly root?: string;
  readonly sourcemap?: 'linked' | 'inline';
  readonly compile?: { readonly outfile: string };
  readonly minify?: boolean;
  readonly define?: Readonly<Record<string, string>>;
}

export interface Built {
  readonly success: boolean;
  readonly message: string;
}

export interface Ran {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface BunSandbox {
  readonly sandbox: Sandbox;
  readonly bun: string;
}

export function bunSandbox(compiler: Compiler = 'classic'): BunSandbox {
  const bun = findBun().path;
  assertBuilt();
  const sandbox = buildSandbox(compiler);
  writeFileSync(path.join(sandbox.root, 'build.mjs'), DRIVER);
  return { sandbox, bun };
}

export function releaseBun(made: BunSandbox | undefined): void {
  release(made?.sandbox);
}

/** A project of the sandbox: a tsconfig and the files, whose names may hold folders. */
export function project(made: BunSandbox, name: string, files: Readonly<Record<string, string>>, compilerOptions: object = {}): string {
  const directory = path.join(made.sandbox.root, 'projects', name);
  const tsconfig = `${JSON.stringify({
    compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', experimentalDecorators: true, strict: true, skipLibCheck: true, noEmit: true, ...compilerOptions },
    include: ['**/*.ts', '**/*.tsx'],
  }, null, 2)}\n`;
  for (const [file, text] of Object.entries({ 'tsconfig.json': tsconfig, ...files })) {
    const target = path.join(directory, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return directory;
}

function ran(command: string, args: readonly string[], cwd: string, env: Record<string, string>): Ran {
  const child = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, ...env } });
  return { status: child.status, stdout: child.stdout ?? '', stderr: `${child.stderr ?? ''}${child.error?.message ?? ''}` };
}

/** One plugin instance, one `Bun.build` for each config, in `cwd`. A driver that dies answers one failed build with its output. */
export function build(made: BunSandbox, cwd: string, builds: readonly BuildConfig[], options: { project?: string } = {}): Built[] {
  return buildOutput(made, cwd, builds, options).built;
}

/** The same, with everything the driver wrote on its two streams. */
export function buildOutput(made: BunSandbox, cwd: string, builds: readonly BuildConfig[], options: { project?: string } = {}): { built: Built[]; output: string } {
  const child = ran(made.bun, [path.join(made.sandbox.root, 'build.mjs'), JSON.stringify({ options, builds })], cwd, {});
  const output = `${child.stdout}${child.stderr}`;
  const line = child.stdout.split('\n').find((text) => text.startsWith('RESULT '));
  if (line === undefined) return { built: [{ success: false, message: `exit ${String(child.status)}\n${child.stderr}` }], output };
  return { built: JSON.parse(line.slice('RESULT '.length)) as Built[], output };
}

/** Runs the Bun of the sandbox in `cwd`, which is where it reads its `bunfig.toml`. The output is plain text. */
export function bunIn(made: BunSandbox, cwd: string, args: readonly string[]): Ran {
  return ran(made.bun, args, cwd, { NO_COLOR: '1', FORCE_COLOR: '0' });
}

/** Runs a bundle with Bun, or an executable when `file` is one. */
export function run(made: BunSandbox, file: string, args: readonly string[] = [], env: Record<string, string> = {}): Ran {
  const executable = !file.endsWith('.js');
  return ran(executable ? file : made.bun, executable ? args : [file, ...args], path.dirname(file), env);
}
