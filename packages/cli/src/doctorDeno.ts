/**
 * The `typescript` and package checks of a project that a `deno.json` configures and that has no `node_modules`: what Deno
 * resolved, read from the text of its lock. Nothing is run and nothing is written.
 *
 * Only a package the project asks for counts: `deno run` of this tool adds its own packages, and their peers, to the lock
 * before it starts.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { satisfies, SUPPORTED_TYPESCRIPT } from '@djodjonx/neosyringe-core/context';

/** A check of `doctor`, written here too: `doctor.ts` imports this module, so this one does not import it back. */
interface DenoCheck {
  readonly id: string;
  readonly status: 'ok' | 'error' | 'unknown';
  readonly message: string;
  readonly remedy?: string;
}

export interface DenoChecks {
  readonly typescript: DenoCheck;
  /** The locked TypeScript is outside the range: the tsconfig is then not read with it. */
  readonly outside: boolean;
  readonly packages: DenoCheck;
  readonly exports: DenoCheck;
}

const CONFIGS = ['deno.json', 'deno.jsonc'];
/** What Deno runs: the range of the product without TypeScript 7. Its parts are written lowest first. */
const RANGES = SUPPORTED_TYPESCRIPT.split('||').map((part) => part.trim()).filter((part) => !part.startsWith('~7.'));
const RANGE = RANGES.join(' || ');
const ADD_TYPESCRIPT = `deno add -D "npm:typescript@${RANGES.at(-1) ?? RANGE}"`;
const ADD_PACKAGES = 'deno add npm:@djodjonx/neosyringe && deno add -D npm:@djodjonx/neosyringe-plugin';
/** What `deno run -A npm:@djodjonx/neosyringe-cli` itself writes in the lock. */
const OWN_RUN = 'npm:@djodjonx/neosyringe-cli@*';
const LOCK_VERSIONS = ['4', '5'];

/** `folder` and each folder above it. */
function upward(folder: string): string[] {
  const parent = path.dirname(folder);
  return parent === folder ? [folder] : [folder, ...upward(parent)];
}

function nearest(cwd: string, names: readonly string[]): string | undefined {
  return upward(path.resolve(cwd)).flatMap((folder) => names.map((name) => path.join(folder, name))).find((file) => existsSync(file));
}

/** The `deno.json` the `tsconfig` check reads, or `undefined` when it reads another file. */
function denoConfigOf(cwd: string, project: string | undefined): string | undefined {
  if (project === undefined) return nearest(cwd, ['tsconfig.json']) === undefined ? nearest(cwd, CONFIGS) : undefined;
  const given = path.resolve(cwd, project);
  return CONFIGS.includes(path.basename(given)) && existsSync(given) ? given : undefined;
}

/** A `node_modules` between the working folder and the folder of the configuration, both included. */
function hasNodeModules(cwd: string, root: string): boolean {
  const from = path.resolve(cwd);
  const folders = [root, ...upward(from).filter((folder) => folder === from || folder.startsWith(`${root}${path.sep}`))];
  return folders.some((folder) => existsSync(path.join(folder, 'node_modules')));
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : undefined;
}

/** JSON with comments and trailing commas, or `undefined`. A string is kept whole: `"./src/*"` opens no comment. */
function readJsonc(file: string): Record<string, unknown> | undefined {
  try {
    const bare = readFileSync(file, 'utf8')
      .replace(/^\uFEFF/, '')
      .replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, '$1')
      .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, '$1');
    return asRecord(JSON.parse(bare));
  } catch {
    return undefined;
  }
}

/** The package of an `npm:` specifier. */
function npmName(specifier: unknown): string | undefined {
  return typeof specifier === 'string' ? /^npm:\/?((?:@[^/@]+\/)?[^/@]+)/.exec(specifier)?.[1] : undefined;
}

/** The `imports` of the configuration, or of its `importMap`. `undefined` when the import map is not read. */
function importsOf(config: Record<string, unknown>, root: string): Record<string, unknown> | undefined {
  const { imports, importMap } = config;
  if (imports !== undefined || typeof importMap !== 'string') return asRecord(imports) ?? {};
  const map = importMap.includes('://') ? undefined : readJsonc(path.resolve(root, importMap));
  return map === undefined ? undefined : asRecord(map.imports) ?? {};
}

/** The lock the `lock` field names, else `deno.lock` beside the configuration. `undefined` with `lock: false`. */
function lockFileOf(config: Record<string, unknown>, root: string): string | undefined {
  const { lock } = config;
  if (lock === false) return undefined;
  const named = asRecord(lock)?.path ?? lock;
  return path.resolve(root, typeof named === 'string' ? named : 'deno.lock');
}

/** What the project asks for, and the versions Deno locked, by package name. */
interface Resolved {
  readonly lock: string;
  readonly asked: ReadonlySet<string>;
  /** False when a file that may ask for more was not read. */
  readonly complete: boolean;
  readonly versions: ReadonlyMap<string, readonly string[]>;
}

/** What the lock and the configuration say, or why they prove nothing. */
function resolvedOf(cwd: string, configPath: string): Resolved | string {
  const config = readJsonc(configPath);
  if (config === undefined) return `${path.basename(configPath)} cannot be read`;
  const root = path.dirname(configPath);
  const file = lockFileOf(config, root);
  if (file === undefined) return `${path.basename(configPath)} turns the lock off`;
  const lock = path.relative(cwd, file).split(path.sep).join('/');
  if (!existsSync(file)) return `${lock} does not exist`;
  const content = readJsonc(file);
  if (content === undefined || !LOCK_VERSIONS.includes(String(content.version))) return `${lock} cannot be read as a lock of version ${LOCK_VERSIONS.join(' or ')}`;

  const imports = importsOf(config, root);
  const workspace = asRecord(content.workspace)?.dependencies;
  const specifiers = Object.entries(asRecord(content.specifiers) ?? {});
  const requests = [
    ...Object.values(imports ?? {}),
    ...(Array.isArray(workspace) ? workspace : []),
    ...specifiers.map(([specifier]) => specifier).filter((specifier) => specifier !== OWN_RUN),
  ];
  const versions = new Map<string, string[]>();
  for (const [specifier, value] of specifiers) {
    const name = npmName(specifier);
    // The peers of a version follow it after `_`.
    const version = typeof value === 'string' ? value.split('_')[0] : undefined;
    if (name !== undefined && version !== undefined) versions.set(name, [...new Set([...(versions.get(name) ?? []), version])]);
  }
  return { lock, asked: new Set(requests.flatMap((request) => npmName(request) ?? [])), complete: imports !== undefined, versions };
}

function unknown(id: string, reason: string): DenoCheck {
  return { id, status: 'unknown', message: `${reason}: what Deno resolved is not proven.` };
}

function typescriptCheck(resolved: Resolved): { typescript: DenoCheck; outside: boolean } {
  const { lock, asked, complete } = resolved;
  const id = 'typescript';
  if (!asked.has(id)) {
    const typescript: DenoCheck = complete
      ? { id, status: 'error', message: `typescript is not asked for by this project: neither its imports nor ${lock} name it.`, remedy: ADD_TYPESCRIPT }
      : unknown(id, 'the import map cannot be read');
    return { typescript, outside: false };
  }
  const versions = resolved.versions.get(id) ?? [];
  if (versions.length === 0) return { typescript: unknown(id, `typescript is asked for, and ${lock} holds no version of it`), outside: false };
  const found = `typescript ${versions.join(', ')} (${lock})`;
  const verdicts = versions.map((version) => satisfies(version, RANGE));
  if (verdicts.every((verdict) => verdict === true)) {
    return { typescript: { id, status: 'ok', message: `${found} satisfies ${RANGE}, the range on Deno.` }, outside: false };
  }
  if (verdicts.every((verdict) => verdict === false)) {
    return { typescript: { id, status: 'error', message: `${found} is outside the range ${RANGE} supported on Deno.`, remedy: ADD_TYPESCRIPT }, outside: true };
  }
  return { typescript: unknown(id, `${found}: doctor cannot tell that the one loaded is in the range ${RANGE}`), outside: false };
}

function packagesCheck(resolved: Resolved, names: readonly string[]): DenoCheck {
  const { lock, asked, complete, versions } = resolved;
  const id = 'neosyringe-packages';
  const wanted = names.filter((name) => asked.has(name));
  if (wanted.length === 0) {
    if (!complete) return unknown(id, 'the import map cannot be read');
    return { id, status: 'error', message: `no NeoSyringe package is asked for by this project: neither its imports nor ${lock} name one.`, remedy: `Add the runtime and the build plugin: ${ADD_PACKAGES}` };
  }
  const unlocked = wanted.filter((name) => !versions.has(name));
  if (unlocked.length > 0) return unknown(id, `${unlocked.join(', ')} asked for, and ${lock} holds no version`);
  const list = wanted.flatMap((name) => (versions.get(name) ?? []).map((version) => `${name}@${version}`)).join(', ');
  return { id, status: 'ok', message: `${list}. Read from ${lock}: Deno resolved them.` };
}

/** The checks of a Deno project with no `node_modules`, or `undefined` for every other project. `names` are the NeoSyringe packages. */
export function checkDenoProject(cwd: string, project: string | undefined, names: readonly string[]): DenoChecks | undefined {
  const configPath = denoConfigOf(cwd, project);
  if (configPath === undefined || hasNodeModules(cwd, path.dirname(configPath))) return undefined;
  const resolved = resolvedOf(cwd, configPath);
  const exports: DenoCheck = { id: 'package-exports', status: 'unknown', message: 'the packages of a Deno project are in the cache of Deno: their export targets were not checked.' };
  if (typeof resolved === 'string') {
    return { typescript: unknown('typescript', resolved), outside: false, packages: unknown('neosyringe-packages', resolved), exports };
  }
  return { ...typescriptCheck(resolved), packages: packagesCheck(resolved, names), exports };
}
