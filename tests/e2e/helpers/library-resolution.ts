import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectIn, runChild, type Sandbox } from './plugin-sandbox';

/** The projects of `library-resolution.test.ts`, and the `library` scenario of the child that builds them. */

/** One build: what the bundle holds, and what the import filter did for it. */
export interface Build {
  failed: boolean;
  output: string;
  /** `'no counter'` when the plugin counts none. */
  resolutions: number | string;
  parses: number;
  /** The (specifier, importer, options) pairs resolved more than once in this build. */
  duplicates: string[];
  /** The files `transform` ran on. */
  ids: string[];
}

export interface Step {
  write?: Record<string, string>;
  /** Package links to retarget: the link, then the folder it now names. */
  link?: Record<string, string>;
  /** Rollup only: the text the bundle of the answering build holds. */
  until?: string;
}

/** The builds of a project, the first one then one per step. A child that failed gives no build, and says why. */
export function buildsOf(sandbox: Sandbox, project: string, entry: string, steps: Step[] = [], tool: 'esbuild' | 'rollup' = 'esbuild'): Build[] | string {
  const result = runChild(sandbox, 'library', { project, entry, steps, tool });
  return Array.isArray(result.builds) ? (result.builds as Build[]) : String(result.error ?? 'the child gave no build');
}

export { projectIn };

/** What a bundle prints for an expression over its exports, run by Node from the sandbox. */
export function run(project: string, output: string, expression: string): string {
  const bundle = path.join(project, 'bundle.mjs');
  writeFileSync(bundle, output);
  const code = `import(${JSON.stringify(pathToFileURL(bundle).href)}).then((m) => console.log(${expression}))`;
  const ran = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 120_000 });
  return (ran.status === 0 ? ran.stdout : ran.stderr).trim();
}

/** A package `lib` of `count` modules that re-export each other, from its index. */
export function libraryOf(count: number): Record<string, string> {
  const files: Record<string, string> = {
    'node_modules/lib/package.json': JSON.stringify({ name: 'lib', type: 'module', main: 'index.ts' }),
    'node_modules/lib/index.ts': "export * from './m0';\n",
  };
  for (let index = 0; index < count; index += 1) {
    const next = index + 1 < count ? `export * from './m${index + 1}';\n` : '';
    files[`node_modules/lib/m${index}.ts`] = `export function f${index}(n: number): number { return n + 1; }\n${next}`;
  }
  return files;
}

/** A service that calls into the package: the filter follows both calls through every module. */
export const serviceOf = (count: number, mark: string): string =>
  `import { f${count - 1}, f${count - 2} } from 'lib';\n`
  + `export const mark = '${mark}';\n`
  + `export const value = f${count - 1}(0) + f${count - 2}(0);\n`;

export const CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Logger {}',
  'export const container = defineBuilderConfig({ injections: [{ token: Logger }] });',
  '',
].join('\n');

export const MAIN = "export * from './container';\nexport * from './service';\n";

/** A container made through `make`, which the module `from` gives: generated when `make` is `defineBuilderConfig`. */
export const appOf = (from: string): string =>
  `import { make } from '${from}';\nclass Service {}\nexport const container = make({ injections: [{ token: Service }] });\n`;

/** `make` of NeoSyringe, and a `make` of the project: the call of the first is generated, the other is left alone. */
export const NEO_MAKE = "export { defineBuilderConfig as make } from '@djodjonx/neosyringe';\n";
export const PLAIN_MAKE = 'export function make(config: unknown): unknown { return config; }\n';

export const generated = (build: Build): boolean => !build.failed && build.output.includes('NEO_CONTAINER_DESTROYED');
