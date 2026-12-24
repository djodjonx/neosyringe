import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertDistFresh } from './execute-fixture';

/**
 * A sandbox for the built plugin: copies of the dist of the plugin, core, ui and neosyringe in a temporary `node_modules`, beside a
 * `typescript` that is the compiler under test. The plugin reads that compiler whatever the workspace holds, as the CLI of
 * `cli-on-ts71.test.ts` does. A child runs in it (`plugin-on-ts71-child.mjs`) and answers with one JSON value.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(here, '../../..');

/** `native` is the 7.1.2 package of core (`typescript-native`); `classic` is the TypeScript of the workspace. */
export type Compiler = 'native' | 'classic';

const COPIED = [
  ['core', 'neosyringe-core'],
  ['ui', 'neosyringe-ui'],
  ['neosyringe', 'neosyringe'],
  ['unplugin', 'neosyringe-plugin'],
] as const;

export interface Sandbox {
  readonly root: string;
  readonly compiler: Compiler;
}

/** The compiler package of a sandbox, as a real path. */
export function compilerOf(compiler: Compiler): string {
  return realpathSync(compiler === 'native'
    ? path.join(REPO, 'packages/core/node_modules/typescript-native')
    : path.join(REPO, 'node_modules/typescript'));
}

/** Throws when a dist is missing or older than its sources: the sandbox would then run an old plugin. */
export function assertBuilt(): void {
  for (const [folder] of COPIED) {
    const dist = path.join(REPO, 'packages', folder, 'dist');
    if (!existsSync(dist)) throw new Error(`packages/${folder}/dist is missing: run \`pnpm build\` before this test.`);
  }
  assertDistFresh(path.join(REPO, 'packages/unplugin/dist/index.mjs'), path.join(REPO, 'packages/unplugin/src'));
  assertDistFresh(path.join(REPO, 'packages/core/dist/TSContext.mjs'), path.join(REPO, 'packages/core/src'));
}

export function buildSandbox(compiler: Compiler): Sandbox {
  // The long name of the folder: on Windows the temporary folder is spelled `RUNNER~1`, which Vite does not allow to load from.
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), `plugin-on-ts71-${compiler}-`)));
  try {
    const modules = path.join(root, 'node_modules');
    for (const [folder, name] of COPIED) {
      const source = path.join(REPO, 'packages', folder);
      const target = path.join(modules, '@djodjonx', name);
      mkdirSync(target, { recursive: true });
      cpSync(path.join(source, 'package.json'), path.join(target, 'package.json'));
      cpSync(path.join(source, 'dist'), path.join(target, 'dist'), { recursive: true });
    }
    const own = path.join(REPO, 'packages/unplugin/node_modules');
    for (const name of ['unplugin', 'vite', 'rollup', 'esbuild', '@jridgewell/trace-mapping', '@vitejs/plugin-react', 'react', 'react-dom']) {
      mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
      symlinkSync(realpathSync(path.join(own, name)), path.join(modules, name), 'dir');
    }
    symlinkSync(compilerOf(compiler), path.join(modules, 'typescript'), 'dir');
    cpSync(path.join(here, 'plugin-on-ts71-child.mjs'), path.join(root, 'child.mjs'));
    return { root, compiler };
  } catch (error: unknown) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Replaces the `typescript` of a native sandbox with a copy of that package that says `version`. The copy finds its platform
 * package (the compiler executable) beside itself: it is linked there.
 */
export function relabelTypeScript(sandbox: Sandbox, version: string): void {
  const source = compilerOf(sandbox.compiler);
  const modules = path.join(sandbox.root, 'node_modules');
  const target = path.join(modules, 'typescript');
  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true });
  const manifest = path.join(target, 'package.json');
  writeFileSync(manifest, JSON.stringify({ ...(JSON.parse(readFileSync(manifest, 'utf8')) as object), version }));
  const platform = `@typescript/typescript-${process.platform}-${process.arch}`;
  const installed = path.dirname(createRequire(path.join(source, 'package.json')).resolve(`${platform}/package.json`));
  mkdirSync(path.join(modules, '@typescript'), { recursive: true });
  symlinkSync(realpathSync(installed), path.join(modules, platform), 'dir');
}

/** A project folder in the sandbox, so `node_modules` is found from it. */
export function projectIn(sandbox: Sandbox, name: string, files: Readonly<Record<string, string>>): string {
  const directory = path.join(sandbox.root, 'projects', name);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'tsconfig.json'), `${JSON.stringify({
    compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', experimentalDecorators: true, strict: true, skipLibCheck: true, noEmit: true },
    include: ['*.ts'],
  }, null, 2)}\n`);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    writeFileSync(path.join(directory, file), text);
  }
  return directory;
}

/**
 * Runs a scenario of the child in the sandbox. What goes wrong becomes `{ error }`: the test then fails on its assertion, with the
 * message in the diff, and not on a thrown error.
 */
export function runChild(sandbox: Sandbox, scenario: string, args: unknown, options: { cwd?: string; timeout?: number; env?: Record<string, string> } = {}): Record<string, unknown> {
  const ran = spawnSync(process.execPath, [path.join(sandbox.root, 'child.mjs'), scenario, JSON.stringify(args)], {
    cwd: options.cwd ?? sandbox.root,
    encoding: 'utf8',
    timeout: options.timeout ?? 300_000,
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, ...options.env },
  });
  const line = `${ran.stdout ?? ''}`.split('\n').reverse().find((text) => text.startsWith('RESULT '));
  if (line === undefined) {
    return { error: `the child printed no result (exit ${String(ran.status)}, signal ${String(ran.signal)})\n${ran.stderr ?? ''}`.slice(0, 4000) };
  }
  return JSON.parse(line.slice('RESULT '.length)) as Record<string, unknown>;
}

/**
 * A folder with a `ps` that fails as the one of Git for Windows does (`unknown option -- A`), to put first in the `PATH` of a child
 * that says it runs on Windows.
 */
export function windowsPsIn(sandbox: Sandbox): string {
  const directory = path.join(sandbox.root, 'fakebin');
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'ps'), '#!/bin/sh\necho "ps: unknown option -- A" >&2\nexit 1\n', { mode: 0o755 });
  return directory;
}

export function release(sandbox: Sandbox | undefined): void {
  if (sandbox !== undefined) rmSync(sandbox.root, { recursive: true, force: true });
}

// The sources of the small projects the scenarios build.
const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";

/** A container with one class: the build keeps it and prints the generated container. */
export const OK_CONTAINER = `${NEO}class Logger { log(message: string) { return message; } }\nexport const container = defineBuilderConfig({ name: 'App', injections: [{ token: Logger }] });\n`;

/** A class that needs a token nobody registered: NEO_MISSING_PROVIDER, the build fails. */
export const BAD_CONTAINER = `${NEO}class Ghost {}\nclass Service { constructor(public ghost: Ghost) {} }\nexport const container = defineBuilderConfig({ name: 'App', injections: [{ token: Service }] });\n`;

/** a.ts holds a container, `importing` ones use it, others stand alone: the files of the watch scenarios. */
export const watchContainer = (name: string): string =>
  `${NEO}export class ${name} {}\nexport const c = defineBuilderConfig({ injections: [{ token: ${name} }] });\n`;

export const watchImporting = (name: string, from: string, imported: string): string =>
  `${NEO}import { ${imported} } from './${from}';\nexport class ${name} { constructor(public dep: ${imported}) {} }\n`
  + `export const c = defineBuilderConfig({ injections: [{ token: ${imported} }, { token: ${name} }] });\n`;
