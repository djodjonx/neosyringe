import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { expect } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { diskFiles } from '../../src/app/diskFiles';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding } from '../../src/bindings/typescript-native';
import type { CompilerSession, SourceFiles } from '../../src/compiler';

export type BindingId = 'typescript-classic' | 'typescript-native';
export const BINDINGS: readonly BindingId[] = ['typescript-classic', 'typescript-native'];

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const neosyringeEntry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');

const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';";
export const container = (name: string): string =>
  `${NEO}\nexport class ${name} {}\nexport const c = defineBuilderConfig({ injections: [{ token: ${name} }] });\n`;
export const importing = (name: string, from: string, imported: string): string =>
  `${NEO}\nimport { ${imported} } from './${from}';\nexport class ${name} { constructor(public dep: ${imported}) {} }\n`
  + `export const c = defineBuilderConfig({ injections: [{ token: ${imported} }, { token: ${name} }] });\n`;

/** What the native binding gives a session: the tsconfig read by the 7.1 API, and the session itself. The compiler's options stay opaque. */
export interface NativeSessionBinding {
  readProject(configPath: string): { options: unknown; fileNames: readonly string[]; root: string };
  openSession(
    project: { options: unknown; fileNames: readonly string[]; root: string },
    files?: SourceFiles,
  ): CompilerSession & { readonly pid: number };
}

/** The native binding built from the modules of the 7.1 package, the way a host hands them over. */
export async function loadNative(): Promise<NativeSessionBinding> {
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const fs = await import('typescript-native/fs');
  // The fourth module is what a session needs to serve its own files; a binding that does not take it ignores it.
  return createNativeBinding({ sync, ast, is, fs } as Parameters<typeof createNativeBinding>[0]) as unknown as NativeSessionBinding;
}

const sessions: CompilerSession[] = [];
const directories: string[] = [];

/** Closes every session and removes every directory the opener made. */
export function releaseProjects(): void {
  for (const session of sessions.splice(0)) session.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
}

export function trackSession<S extends CompilerSession>(session: S): S {
  sessions.push(session);
  return session;
}

export function mkdtempProject(): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neosyringe-session-')));
  directories.push(dir);
  return dir;
}

/** The text of a `tsconfig.json` that lists `names` as `files`, with the options of the session cases. `extra` is merged over them. */
export function tsconfigOf(names: readonly string[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    compilerOptions: {
      target: 'es2022',
      module: 'esnext',
      moduleResolution: 'bundler',
      strict: true,
      noLib: true,
      types: [],
      skipLibCheck: true,
      paths: { '@djodjonx/neosyringe': [neosyringeEntry] },
      ...extra,
    },
    files: names,
  }, null, 2);
}

/** Writes `files` (relative name -> text) and a `tsconfig.json` that lists them. */
export function writeProject(files: Record<string, string>, dir: string, extra: Record<string, unknown> = {}): string {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  writeFileSync(path.join(dir, 'tsconfig.json'), tsconfigOf(Object.keys(files), extra));
  return dir;
}

export interface Project {
  dir: string;
  file(name: string): string;
  session: CompilerSession;
}

/** A project on the disk, every file a root, its tsconfig read by the binding under test, one session opened on it. */
export async function openProject(id: BindingId, files: Record<string, string>, dir = mkdtempProject()): Promise<Project> {
  writeProject(files, dir);
  const file = (name: string): string => path.join(dir, name).replace(/\\/g, '/');
  const configPath = file('tsconfig.json');
  let session: CompilerSession;
  if (id === 'typescript-classic') {
    const binding = createClassicBinding(ts);
    expect(typeof binding.openSession, 'the classic binding opens a session').toBe('function');
    const project = binding.resolveProject({ cwd: dir, project: configPath });
    session = binding.openSession({ root: dir, options: project.options, fileNames: project.fileNames }, diskFiles);
  } else {
    const binding = await loadNative();
    expect(typeof binding.readProject, 'the native binding reads a tsconfig').toBe('function');
    expect(typeof binding.openSession, 'the native binding opens a session').toBe('function');
    session = binding.openSession(binding.readProject(configPath), diskFiles);
  }
  trackSession(session);
  return { dir, file, session };
}

export function analyse(project: Project, scope?: { entry: string }) {
  const view = project.session.view(scope);
  return new Analyzer(view, { root: project.dir, validation: 'strict' }).extractAll();
}

/** The classes the registrations of these graphs name. */
export function registered(graphs: ReturnType<typeof analyse>): string[] {
  return graphs.flatMap((graph) => [...graph.nodes.values()].map((node) => node.service.tokenClass?.name ?? '')).sort();
}

/** The id of the compiler process a native session holds. */
export function pidOf(session: CompilerSession): number {
  const pid: unknown = Reflect.get(session, 'pid');
  expect(typeof pid, 'the native session names its process').toBe('number');
  return pid as number;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** True once the process has exited. The exit is a signal and a reap, so it is waited for, up to `limitMs`. */
export async function exited(pid: number, limitMs = 10_000): Promise<boolean> {
  const start = performance.now();
  while (isAlive(pid) && performance.now() - start < limitMs) await new Promise((resolve) => setTimeout(resolve, 10));
  return !isAlive(pid);
}

export function aliveNow(pid: number): boolean {
  return isAlive(pid);
}
