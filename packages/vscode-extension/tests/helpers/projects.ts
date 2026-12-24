import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const TSCONFIG = {
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [], noEmit: true, lib: ['ES2022'] },
  include: ['src'],
};

const roots: string[] = [];

/** A project on disk with `files` below `src`. Removed by `removeProjects`. */
export function projectOf(files: Record<string, string>): { root: string; tsconfig: string; file: (name: string) => string } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-map-')));
  roots.push(root);
  const tsconfig = path.join(root, 'tsconfig.json');
  writeFileSync(tsconfig, JSON.stringify(TSCONFIG));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, 'src', name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return { root, tsconfig, file: (name) => path.join(root, 'src', name).replaceAll('\\', '/') };
}

export function removeProjects(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}

/** One registration of each kind, in two containers: `requests` is a child of `app`. */
export const KINDS = `import { defineBuilderConfig, definePartialConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
import { Pool } from './db/pool';
export interface ILogger { log(m: string): void }
export class ConsoleLogger implements ILogger { log(m: string) { console.log(m); } }
export class Api { constructor(public readonly pool: Pool, public readonly logger: ILogger) {} }
export class PluginA { readonly a = 1 }
export class PluginB extends PluginA {}
export class Lost { readonly l = 1 }
export class Host { constructor(public readonly api: Api, public readonly maybe?: Lost) {} }
export class Router { constructor(public readonly plugins: PluginA[]) {} }
export class Later { readonly n = 1 }
export interface IFront { f: number }
export interface IReq { r: number }
export abstract class Port { abstract p(): void }
export class Adapter extends Port { p() {} }
export const dbUrl = useProperty<string>(Pool, 'url');
export const base = definePartialConfig({ injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });
export const app = defineBuilderConfig({ name: 'App', extends: [base], injections: [
  { token: dbUrl, provider: () => 'postgres://', dependencies: [] },
  { token: Pool },
  { token: Api, lifecycle: 'transient' },
  { token: useInterface<IFront>(), useValue: { f: 1 }, ownership: 'borrowed' },
  { token: Adapter },
  { token: Port, useExisting: Adapter },
  { token: Later, provider: async () => new Later(), useFactory: true, dependencies: [] },
] });
export const requests = defineBuilderConfig({ useContainer: app, scopeInputs: [useInterface<IReq>()], injections: [
  { token: Host },
  { token: PluginA, provider: PluginA, multi: true },
  { token: PluginA, provider: PluginB, multi: true },
  { token: Router, provider: (c) => new Router(c.resolveAll(PluginA)), useFactory: true, dependencies: [{ all: PluginA }] },
] });
`;

export const POOL = 'export class Pool { constructor(public readonly url: string) {} }\n';
