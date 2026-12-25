import type { Browser } from 'playwright';

export interface TemplateSpec {
  name: string;
  kind: 'vite' | 'nest';
  generator: 'create-vite' | '@nestjs/cli';
  /** The entry file of the page, which imports the page value. */
  entry?: string;
  /** The tsconfig the plugin reads, when it is not `tsconfig.json`. */
  project?: string;
}

export interface Template {
  name: string;
  /** The line of versions, from what is on disk. Never throws. */
  versions(): string;
  run(): Promise<void>;
}

export interface TemplateContext {
  repo: string;
  /** The folder of the committed projects and of `versions.json`. */
  pinnedDir: string;
  /** A folder outside the repository: each project is copied or generated in `<work>/<name>`. */
  work: string;
  /** The folder of the product archives, under their stable names. */
  archives: string;
  browser: () => Promise<Browser>;
  env?: Record<string, string>;
}

export interface Manifest {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

export declare const TEMPLATES: readonly TemplateSpec[];
export declare function runTemplates(templates: readonly Template[], options?: { log?: (line: string) => void }): Promise<number>;
export declare function pinnedTemplate(spec: TemplateSpec, context: TemplateContext): Template;
export declare function latestTemplate(spec: TemplateSpec, context: TemplateContext): Template;
/** Copies the committed project to the work folder and runs `npm ci` on it. Returns the copy. */
export declare function installPinned(spec: TemplateSpec, context: TemplateContext): Promise<string>;
export declare function productManifests(repo: string): Record<string, Manifest>;
export declare function staleProducts(lock: unknown, manifests: Record<string, Manifest>): string[];
export declare function archiveName(name: string): string;
export declare function placeProducts(dest: string, repo: string, candidate?: string): void;
