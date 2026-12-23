import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { diskFiles } from '../../app/diskFiles';
import { DenoGraph } from './denoGraph';
import { parseProject, readConfigObject } from './readConfig';
import type { ClassicProject, Compiler } from './types';

/**
 * A project configured by `deno.json`: its compiler options over the defaults of Deno, its files, and the graph that resolves
 * its imports.
 */

/** What the `deno.*` libs give a program, in the libs of TypeScript. */
const DENO_LIBS = ['esnext', 'dom', 'dom.iterable', 'dom.asynciterable'];
/** Options only Deno reads. `types` names URLs that Deno resolves. */
const DENO_ONLY = new Set(['types', 'jsxImportSourceTypes', 'jsxPrecompileSkipElements']);

const graphs = new WeakMap<object, DenoGraph>();

/** The graph of a project read from a `deno.json`, by its options. */
export function graphOf(options: unknown): DenoGraph | undefined {
  return typeof options === 'object' && options !== null ? graphs.get(options) : undefined;
}

interface DenoConfig {
  compilerOptions?: Record<string, unknown>;
  exclude?: readonly string[];
  importMap?: unknown;
  lock?: unknown;
}

function readConfig(compiler: Compiler, configPath: string): DenoConfig {
  return (readConfigObject(compiler, configPath) ?? {}) as DenoConfig;
}

/** `deno.json`, the file of its `importMap` and its lock, with their texts: what the answer of Deno depends on. */
function chainOf(config: DenoConfig, configPath: string): { file: string; text: string }[] {
  const root = path.resolve(configPath);
  const beside = (name: string): string => path.resolve(path.dirname(root), name);
  const { importMap, lock } = config;
  const files = [root];
  // A URL is no file of the project.
  if (typeof importMap === 'string' && !importMap.includes('://')) files.push(beside(importMap));
  if (lock !== false) {
    const named = typeof lock === 'object' && lock !== null && 'path' in lock ? lock.path : lock;
    files.push(beside(typeof named === 'string' ? named : 'deno.lock'));
  }
  return files.map((file) => ({ file, text: diskFiles.read(file) ?? '' }));
}

export function readDenoConfigChain(compiler: Compiler, configPath: string): { file: string; text: string }[] {
  return chainOf(readConfig(compiler, configPath), configPath);
}

/** The options of `deno.json`, `strict` on, with the resolution, the target and the module fixed. */
function optionsOf(given: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const kept = Object.fromEntries(Object.entries(given).filter(([name]) => !DENO_ONLY.has(name)));
  const libs = Array.isArray(given.lib) ? (given.lib as string[]) : undefined;
  const own = libs?.filter((name) => !name.startsWith('deno.'));
  return {
    strict: true,
    ...kept,
    lib: own !== undefined && own.length === libs?.length ? own : [...new Set([...(own ?? []), ...DENO_LIBS])],
    // Deno's own JSX transform is one TypeScript does not know.
    ...(kept.jsx === 'precompile' ? { jsx: 'react-jsx' } : {}),
    target: 'esnext',
    module: 'esnext',
    moduleResolution: 'bundler',
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  };
}

export function readDenoProject(compiler: Compiler, configPath: string): ClassicProject {
  const config = readConfig(compiler, configPath);
  const excluded = (config.exclude ?? []).filter((entry) => !entry.startsWith('!'));
  const content = { compilerOptions: optionsOf(config.compilerOptions ?? {}), exclude: ['**/node_modules', 'vendor', ...excluded] };
  const project = parseProject(compiler, configPath, content, configPath);
  // An option of no compiler: the fingerprint of the options changes with the chain, so a session is opened again on a change.
  Object.assign(project.options, { neoSyringeDeno: createHash('sha256').update(JSON.stringify(chainOf(config, configPath))).digest('hex') });
  graphs.set(project.options, new DenoGraph(compiler, project.root, project.fileNames));
  return project;
}
