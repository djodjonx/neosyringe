import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// The installers of the B5 workspace (tests/ci/workspace-consumer.test.ts). Each one gets the specifiers it reads: pnpm
// links a directory with `link:`, npm has no such protocol (EUNSUPPORTEDPROTOCOL) and links a directory with `file:`.

export type Installer = 'pnpm' | 'npm';

export interface Attempt {
  installer: Installer;
  offline: boolean;
}

/** One failed attempt, as the installer left it. */
export interface Failure {
  attempt: Attempt;
  status: number | null;
  stdout: string;
  stderr: string;
}

export interface WorkspaceInput {
  /** The root of the workspace: its package.json (and pnpm-workspace.yaml) are written here. */
  dir: string;
  /** Dev dependencies that are archives: name -> path of the .tgz. Each one is also an override, so that a transitive dependency gets the same archive. */
  archives: Readonly<Record<string, string>>;
  /** Dev dependencies that are directories, linked and not copied: name -> directory. */
  linked: Readonly<Record<string, string>>;
  /** The workspace packages, as globs. */
  workspaces: readonly string[];
}

export interface Installed {
  attempt: Attempt;
  /** The attempts that failed before it, in order; empty when the first one worked. */
  failed: Failure[];
}

/** Longest stderr, and longest stdout, kept per failed attempt in a thrown error: the end of each, where the installers print the reason. */
const KEPT = 4000;

/** pnpm offline, pnpm with the network, npm offline, npm with the network: the first one that works is the one used. */
export const ATTEMPTS: readonly Attempt[] = [
  { installer: 'pnpm', offline: true },
  { installer: 'pnpm', offline: false },
  { installer: 'npm', offline: true },
  { installer: 'npm', offline: false },
];

/** The installer asked for by `value` (an env var of the tests), or undefined for the default order. */
export function forcedInstaller(value: string | undefined): Installer | undefined {
  if (value === undefined || value === '') return undefined;
  if (value === 'pnpm' || value === 'npm') return value;
  throw new Error(`NEOSYRINGE_WORKSPACE_INSTALLER must be pnpm or npm, got ${value}`);
}

export function attemptsFor(forced: Installer | undefined): Attempt[] {
  return ATTEMPTS.filter((attempt) => forced === undefined || attempt.installer === forced);
}

export function label(attempt: Attempt): string {
  return `${attempt.installer} install${attempt.offline ? ' --offline' : ''}`;
}

/** The specifier of an archive, the same for both installers. */
export function archiveSpec(file: string): string {
  return `file:${file}`;
}

/** The specifier of a directory that stays where it is: `link:` for pnpm, `file:` (a symlink for a directory) for npm. */
export function linkedSpec(installer: Installer, directory: string): string {
  return `${installer === 'pnpm' ? 'link' : 'file'}:${directory}`;
}

/** Every archive of the run, pinned by name: a dependency of one archive on another never comes from the registry. */
function pins(input: WorkspaceInput): Record<string, string> {
  return Object.fromEntries(Object.entries(input.archives).map(([name, file]) => [name, archiveSpec(file)]));
}

function manifest(input: WorkspaceInput, installer: Installer): Record<string, unknown> {
  const dev: Record<string, string> = {};
  for (const [name, file] of Object.entries(input.archives)) dev[name] = archiveSpec(file);
  for (const [name, directory] of Object.entries(input.linked)) dev[name] = linkedSpec(installer, directory);
  const overrides = pins(input);
  return {
    name: 'ws-root',
    private: true,
    devDependencies: dev,
    ...(installer === 'pnpm' ? { pnpm: { overrides } } : { overrides, workspaces: [...input.workspaces] }),
  };
}

/**
 * With pnpm 12, `pnpm.overrides` in package.json is not applied. That was observed
 * locally with pnpm 12, and it matches https://github.com/pnpm/pnpm/issues/13315
 * (pnpm 11 warns that `pnpm.overrides` is ignored; pnpm 12 ignores it and prints
 * nothing). The same pins go in `pnpm-workspace.yaml`, which pnpm 10 and pnpm 12
 * both apply (https://pnpm.io/settings/dependency-resolution).
 */
function pnpmWorkspace(input: WorkspaceInput): string {
  const packages = `packages:\n${input.workspaces.map((glob) => `  - '${glob}'`).join('\n')}\n`;
  const overrides = Object.entries(pins(input)).map(([name, spec]) => `  '${name}': '${spec}'`);
  if (overrides.length === 0) return packages;
  return `${packages}overrides:\n${overrides.join('\n')}\n`;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** What an earlier attempt, or an earlier installer, left in the root: nothing of it may steer the next one. */
function clean(dir: string): void {
  for (const name of ['node_modules', 'package-lock.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) rmSync(path.join(dir, name), { recursive: true, force: true });
}

function command(attempt: Attempt): { file: string; args: string[] } {
  // A CI runner sets CI=true, which makes pnpm refuse to change the lockfile it wrote on the first install.
  if (attempt.installer === 'pnpm') return { file: 'pnpm', args: ['install', ...(attempt.offline ? ['--offline'] : []), '--ignore-scripts', '--no-frozen-lockfile'] };
  return { file: 'npm', args: ['install', ...(attempt.offline ? ['--offline'] : []), '--ignore-scripts', '--no-audit', '--no-fund'] };
}

function attemptOnce(input: WorkspaceInput, attempt: Attempt, env: NodeJS.ProcessEnv): Failure | undefined {
  write(path.join(input.dir, 'package.json'), `${JSON.stringify(manifest(input, attempt.installer), null, 2)}\n`);
  if (attempt.installer === 'pnpm') write(path.join(input.dir, 'pnpm-workspace.yaml'), pnpmWorkspace(input));
  const { file, args } = command(attempt);
  const ran = spawnSync(file, args, { cwd: input.dir, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  if (ran.status === 0) return undefined;
  // `spawnSync` leaves the reason in `error` when the program did not start (not installed): keep it with the stderr.
  const started = ran.error === undefined ? '' : `${ran.error.message}\n`;
  return { attempt, status: ran.status, stdout: ran.stdout, stderr: `${started}${ran.stderr}` };
}

/** Longest stderr, and longest stdout, kept per failed attempt in a log line: short, but cut per attempt, so every attempt keeps its reason. */
const LOGGED = 300;

/** The failures as a message: each attempt, its exit code and the end of its stderr and stdout (pnpm prints its errors on stdout), in the order they ran. */
export function describeFailures(failed: readonly Failure[], kept = KEPT): string {
  return failed.map((failure) => `--- ${label(failure.attempt)} (exit ${String(failure.status)})\n${failure.stderr.slice(-kept)}\n${failure.stdout.slice(-kept)}`).join('\n');
}

/** The failures of the attempts that ran before the one that worked, for a log: each one is cut alone to its end, where the reason is, then they are joined. */
export function logFailures(failed: readonly Failure[]): string {
  return describeFailures(failed, LOGGED);
}

/**
 * Installs the workspace with the first of `attempts` that works and returns it, with the ones that failed before it. When
 * none works, throws an error that holds the stderr and stdout of every attempt. The root is cleaned between two attempts, not before the first.
 */
export function installWorkspace(input: WorkspaceInput, attempts: readonly Attempt[], env: NodeJS.ProcessEnv = process.env): Installed {
  const failed: Failure[] = [];
  for (const attempt of attempts) {
    if (failed.length > 0) clean(input.dir);
    const failure = attemptOnce(input, attempt, env);
    if (failure === undefined) return { attempt, failed };
    failed.push(failure);
  }
  throw new Error(`workspace install failed with every installer\n${describeFailures(failed)}`);
}
