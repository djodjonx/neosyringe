import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { DiagnosticCode } from '@djodjonx/neosyringe-core/analyzer';
import { assertDistFresh } from './helpers/execute-fixture';
import { executeCompatible } from './helpers/t20-compat';
import { bundleApp } from './helpers/t21-bundle';

// T07-2, topic 07: every stable diagnostic code has a snippet that fails with that code and the fix its hint gives,
// applied, that builds (and runs). The real built plugin, the real built core. Needs a fresh `pnpm build`.
// `Record<DiagnosticCode, Fixture>` makes a code without a fixture a compile error.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));

const HEADER = "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n";

interface BuildPlugin {
  transform(code: string, id: string): unknown;
  buildEnd(): void;
}

interface PluginModule {
  neoSyringePlugin: { vite: (options?: { validation?: 'strict' | 'compatible' }) => BuildPlugin };
}

/** One way a snippet is built and judged. */
type Variant =
  /** A single file through the plugin transform and buildEnd, then `run()`. */
  | { how: 'plugin'; source: string }
  /** The same source through the core analyzer with `validation: 'compatible'` (the plugin has no such path). */
  | { how: 'compatible'; source: string }
  /** A project of several files bundled by esbuild with the plugin (a package in node_modules). */
  | { how: 'bundle'; files: Record<string, string> };

interface Fixture {
  /** Fails with the code at build time (`build`), or `run()` returns a text that holds the code (`run`). */
  readonly seen: 'build' | 'run';
  readonly bad: Variant;
  readonly fixed: Variant;
}

const plugin = (source: string): Variant => ({ how: 'plugin', source: `${HEADER}${source}` });

const FIXTURES: Record<DiagnosticCode, Fixture> = {
  NEO_CONFIG_UNSUPPORTED: {
    seen: 'build',
    bad: plugin(`class A {}
export const c = defineBuilderConfig({ name: 'T07Config', optimization: { mode: 'open', roots: [A] }, injections: [{ token: A }] });
export function run() { return c.resolve(A) instanceof A; }`),
    fixed: plugin(`class A {}
export const c = defineBuilderConfig({ name: 'T07Config', injections: [{ token: A }] });
export function run() { return c.resolve(A) instanceof A; }`),
  },
  NEO_FACTORY_DEPENDENCIES_REQUIRED: {
    seen: 'build',
    bad: plugin(`interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'T07Deps', injections: [{ token: tok, useFactory: true, provider: () => ({ n: 1 }) }] });
export function run() { return c.resolve(tok).n; }`),
    fixed: plugin(`interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'T07Deps', injections: [{ token: tok, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) }] });
export function run() { return c.resolve(tok).n; }`),
  },
  NEO_DUPLICATE_PROVIDER: {
    seen: 'build',
    bad: plugin(`class A {}
export const c = defineBuilderConfig({ name: 'T07Dup', injections: [{ token: A }, { token: A }] });
export function run() { return c.resolve(A) instanceof A; }`),
    fixed: plugin(`class A {}
export const c = defineBuilderConfig({ name: 'T07Dup', injections: [{ token: A }] });
export function run() { return c.resolve(A) instanceof A; }`),
  },
  NEO_MISSING_PROVIDER: {
    seen: 'build',
    bad: plugin(`class A {}
class B { constructor(public a: A) {} }
export const c = defineBuilderConfig({ name: 'T07Missing', injections: [{ token: B }] });
export function run() { return c.resolve(B).a instanceof A; }`),
    fixed: plugin(`class A {}
class B { constructor(public a: A) {} }
export const c = defineBuilderConfig({ name: 'T07Missing', injections: [{ token: A }, { token: B }] });
export function run() { return c.resolve(B).a instanceof A; }`),
  },
  NEO_UNKNOWN_CONTAINER: {
    seen: 'build',
    bad: plugin(`class A {}
export const c = defineBuilderConfig({ name: 'T07Unknown', injections: [{ token: A }] });
export function run() { return [c][0].resolve(A) instanceof A; }`),
    fixed: plugin(`class A {}
export const c = defineBuilderConfig({ name: 'T07Unknown', injections: [{ token: A }] });
export function run() { return c.resolve(A) instanceof A; }`),
  },
  NEO_MULTI_REQUIRES_RESOLVE_ALL: {
    seen: 'build',
    bad: plugin(`interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'T07Multi', injections: [{ token: tok, multi: true, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) }] });
export function run() { return c.resolve(tok); }`),
    fixed: plugin(`interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'T07Multi', injections: [{ token: tok, multi: true, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) }] });
export function run() { return c.resolveAll(tok).length; }`),
  },
  NEO_CYCLE: {
    seen: 'build',
    bad: plugin(`class B { constructor(public a: A) {} }
class A { constructor(public b: B) {} }
export const c = defineBuilderConfig({ name: 'T07Cycle', injections: [{ token: A }, { token: B }] });
export function run() { return 1; }`),
    fixed: plugin(`class B { constructor() {} }
class A { constructor(public b: B) {} }
export const c = defineBuilderConfig({ name: 'T07Cycle', injections: [{ token: A }, { token: B }] });
export function run() { return c.resolve(A).b instanceof B; }`),
  },
  NEO_UNDECLARED_FACTORY_DEP: {
    seen: 'build',
    bad: plugin(`interface O { n: number }
interface M { n: number }
const other = useInterface<O>();
const main = useInterface<M>();
export const c = defineBuilderConfig({ name: 'T07Undeclared', injections: [
  { token: other, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: main, useFactory: true, dependencies: [other], provider: () => ({ n: c.resolve(other).n }) },
] });
export function run() { return c.resolve(main).n; }`),
    fixed: plugin(`interface O { n: number }
interface M { n: number }
const other = useInterface<O>();
const main = useInterface<M>();
export const c = defineBuilderConfig({ name: 'T07Undeclared', injections: [
  { token: other, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: main, useFactory: true, dependencies: [other], provider: (context) => ({ n: context.resolve(other).n }) },
] });
export function run() { return c.resolve(main).n; }`),
  },
  NEO_FACTORY_CONTEXT_EXPIRED: {
    seen: 'run',
    bad: plugin(`interface O { n: number }
interface M { n: number }
const other = useInterface<O>();
const main = useInterface<M>();
let kept: { resolve: (token: typeof other) => O } | undefined;
export const c = defineBuilderConfig({ name: 'T07Expired', injections: [
  { token: other, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: main, useFactory: true, dependencies: [other], provider: (context) => { kept = context; return { n: 1 }; } },
] });
export function run() {
  c.resolve(main);
  try { return String(kept?.resolve(other).n); } catch (error) { return (error as Error).message; }
}`),
    fixed: plugin(`interface O { n: number }
interface M { n: number }
const other = useInterface<O>();
const main = useInterface<M>();
export const c = defineBuilderConfig({ name: 'T07Expired', injections: [
  { token: other, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: main, useFactory: true, dependencies: [other], provider: (context) => ({ n: context.resolve(other).n }) },
] });
export function run() { return String(c.resolve(main).n); }`),
  },
  NEO_FACTORY_RETURNED_PROMISE: {
    seen: 'run',
    bad: plugin(`interface C { ping(): string }
const tok = useInterface<C>();
const lib: any = { connect: async () => ({ ping: () => 'pong' }) };
export const c = defineBuilderConfig({ name: 'T07Promise', injections: [{ token: tok, useFactory: true, dependencies: [], provider: () => lib.connect() }] });
export function run() {
  try { return c.resolve(tok).ping(); } catch (error) { return (error as Error).message; }
}`),
    fixed: plugin(`interface C { ping(): string }
const tok = useInterface<C>();
const lib: any = { connect: async () => ({ ping: () => 'pong' }) };
export const c = defineBuilderConfig({ name: 'T07Promise', injections: [{ token: tok, useFactory: true, dependencies: [], provider: async () => lib.connect() }] });
export async function run() {
  await c.initialize();
  return c.resolve(tok).ping();
}`),
  },
  NEO_ASYNC_TRANSIENT: {
    seen: 'build',
    bad: plugin(`interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'T07Async', injections: [{ token: tok, useFactory: true, dependencies: [], lifecycle: 'transient', provider: async () => ({ n: 1 }) }] });
export function run() { return 1; }`),
    fixed: plugin(`interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'T07Async', injections: [{ token: tok, useFactory: true, dependencies: [], provider: async () => ({ n: 1 }) }] });
export async function run() { await c.initialize(); return c.resolve(tok).n; }`),
  },
  NEO_TOKEN_BOUNDARY_UNSUPPORTED: {
    seen: 'build',
    bad: {
      how: 'bundle',
      files: {
        'node_modules/@acme/tokens/package.json': JSON.stringify({ name: '@acme/tokens', version: '1.0.0', types: 'index.d.ts', dependencies: { '@djodjonx/neosyringe': '*' } }),
        'node_modules/@acme/tokens/index.d.ts': 'export interface Greeter { greet(): string }\n',
        'app.ts': `${HEADER}import type { Greeter } from '@acme/tokens';
const tok = useInterface<Greeter>();
export const c = defineBuilderConfig({ name: 'T07Boundary', injections: [{ token: tok, useFactory: true, dependencies: [], provider: () => ({ greet: () => 'hi' }) }] });
export function run() { return c.resolve(tok).greet(); }
`,
      },
    },
    fixed: {
      how: 'bundle',
      files: {
        'app.ts': `${HEADER}interface Greeter { greet(): string }
const tok = useInterface<Greeter>();
export const c = defineBuilderConfig({ name: 'T07Boundary', injections: [{ token: tok, useFactory: true, dependencies: [], provider: () => ({ greet: () => 'hi' }) }] });
export function run() { return c.resolve(tok).greet(); }
`,
      },
    },
  },
  NEO_TOKEN_UNSUPPORTED: {
    seen: 'build',
    bad: plugin(`class Service { constructor(public dep: Absent) {} }
export const c = defineBuilderConfig({ name: 'T07Unsupported', injections: [{ token: Service }] });
export function run() { return 1; }`),
    fixed: plugin(`class Absent {}
class Service { constructor(public dep: Absent) {} }
export const c = defineBuilderConfig({ name: 'T07Unsupported', injections: [{ token: Absent }, { token: Service }] });
export function run() { return c.resolve(Service).dep instanceof Absent; }`),
  },
  NEO_TOKEN_COLLISION: {
    seen: 'build',
    bad: {
      how: 'bundle',
      files: {
        'node_modules/@acme/a/package.json': JSON.stringify({
          name: '@acme/a',
          version: '1.0.0',
          types: 'index.d.ts',
          peerDependencies: { '@djodjonx/neosyringe': '*' },
          neosyringe: { tokensManifest: './tokens-manifest.json' },
        }),
        'node_modules/@acme/a/index.d.ts': 'export interface User { id: string }\n',
        'node_modules/@acme/a/tokens-manifest.json': JSON.stringify({
          schemaVersion: 1,
          packageName: '@acme/a',
          contractVersion: 'tokens-v1',
          tokens: [{
            exportPath: 'index.d.ts',
            exportName: 'User',
            runtimeKey: 'User_4157d09e',
            descriptor: 'v1|named|app.ts|User|',
            typeExport: { exportPath: 'index.d.ts', exportName: 'User' },
          }],
        }),
        'app.ts': `${HEADER}import type { User as Foreign } from '@acme/a';
export interface User { id: string }
const local = useInterface<User>();
const foreign = useInterface<Foreign>();
export const c = defineBuilderConfig({ name: 'T07Collision', injections: [
  { token: local, useFactory: true, dependencies: [], provider: () => ({ id: 'a' }) },
  { token: foreign, useFactory: true, dependencies: [], provider: () => ({ id: 'b' }) },
] });
export function run() { return c.resolve(local).id; }
`,
      },
    },
    fixed: plugin(`export interface User { id: string }
const local = useInterface<User>();
export const c = defineBuilderConfig({ name: 'T07Collision', injections: [
  { token: local, useFactory: true, dependencies: [], provider: () => ({ id: 'a' }) },
] });
export function run() { return c.resolve(local).id; }`),
  },
  NEO_ROOT_NOT_EXPORTED: {
    seen: 'build',
    bad: plugin(`interface RA { n: number }
interface RB { n: number }
const ra = useInterface<RA>();
const rb = useInterface<RB>();
export const c = defineBuilderConfig({ name: 'T07Root', optimization: { mode: 'closed', roots: [rb] }, injections: [
  { token: ra, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: rb, useFactory: true, dependencies: [ra], provider: (context) => ({ n: context.resolve(ra).n }) },
] });
export function run() { return c.resolve(ra).n; }`),
    fixed: plugin(`interface RA { n: number }
interface RB { n: number }
const ra = useInterface<RA>();
const rb = useInterface<RB>();
export const c = defineBuilderConfig({ name: 'T07Root', optimization: { mode: 'closed', roots: [rb] }, injections: [
  { token: ra, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: rb, useFactory: true, dependencies: [ra], provider: (context) => ({ n: context.resolve(ra).n }) },
] });
export function run() { return c.resolve(rb).n; }`),
  },
  NEO_CLOSED_REQUIRES_STRICT: {
    seen: 'build',
    bad: {
      how: 'compatible',
      source: `${HEADER}class Only {}
export const c = defineBuilderConfig({ name: 'T07Closed', optimization: { mode: 'closed', roots: [Only] }, injections: [{ token: Only }] });
export function run() { return 1; }
`,
    },
    fixed: {
      how: 'compatible',
      source: `${HEADER}class Only {}
export const c = defineBuilderConfig({ name: 'T07Closed', injections: [{ token: Only }] });
export function run() { return 1; }
`,
    },
  },
  NEO_DISPOSABLE_TRANSIENT_CAPTURED: {
    seen: 'build',
    bad: plugin(`class Connection { dispose(): void {} }
class Repository { constructor(public connection: Connection) {} }
export const c = defineBuilderConfig({ name: 'T07Disposable', injections: [{ token: Connection, lifecycle: 'transient' }, { token: Repository }] });
export function run() { return c.resolve(Repository).connection instanceof Connection; }`),
    fixed: plugin(`class Connection { dispose(): void {} }
class Repository { constructor(public connection: Connection) {} }
export const c = defineBuilderConfig({ name: 'T07Disposable', injections: [{ token: Connection }, { token: Repository }] });
export function run() { return c.resolve(Repository).connection instanceof Connection; }`),
  },
};

/** What building a variant did: the stable codes it failed with, or what `run()` returned. */
type Result =
  | { phase: 'build'; codes: string[]; text: string }
  | { phase: 'ok'; value: unknown };

function codesOf(error: unknown): string[] {
  const found = new Set<string>();
  const text = error instanceof Error ? error.message : String(error);
  for (const match of text.matchAll(/NEO_[A-Z_]+/g)) found.add(match[0]);
  const analysis: unknown = typeof error === 'object' && error !== null && 'analysisErrors' in error ? error.analysisErrors : undefined;
  if (Array.isArray(analysis)) {
    for (const item of analysis) {
      if (typeof item === 'object' && item !== null && 'code' in item && typeof item.code === 'string') found.add(item.code);
    }
  }
  return [...found];
}

/** Runs the transformed source of `app.ts` like the e2e harness does and returns what `run()` gives. */
async function runGenerated(code: string): Promise<unknown> {
  const javascript = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const fromPackage = createRequire(path.join(repoRoot, 'packages/neosyringe/package.json'));
  const runtime: unknown = fromPackage('@djodjonx/neosyringe');
  const exported: { run?: () => unknown } = {};
  const execute = new Function('exports', 'require', javascript) as (exports: typeof exported, require: (id: string) => unknown) => void;
  execute(exported, (id) => (id === '@djodjonx/neosyringe' ? runtime : fromPackage(id)));
  if (typeof exported.run !== 'function') throw new Error('the fixture did not export run');
  return exported.run();
}

/** A small project of one file: the plugin reads its tsconfig from the working directory, as in a build. */
function inProject<T>(source: string, work: (dir: string) => T): T {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 't07-fix-')));
  const previous = process.cwd();
  try {
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        strict: true,
        skipLibCheck: true,
        types: [],
        baseUrl: '.',
        paths: { '@djodjonx/neosyringe': [path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/')] },
      },
      include: ['**/*.ts'],
    }));
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'app.ts'), source);
    process.chdir(dir);
    return work(dir);
  } finally {
    process.chdir(previous);
    rmSync(dir, { recursive: true, force: true });
  }
}

async function attempt(variant: Variant): Promise<Result> {
  if (variant.how === 'compatible') {
    const outcome = await executeCompatible(variant.source, false);
    if (outcome.phase === 'build') return { phase: 'build', codes: outcome.errors.flatMap((message) => codesOf(message)), text: outcome.errors.join('\n') };
    if (outcome.phase === 'ok') return { phase: 'ok', value: outcome.value };
    return { phase: 'ok', value: outcome.error };
  }
  if (variant.how === 'bundle') {
    try {
      const built = await bundleApp(variant.files);
      return { phase: 'ok', value: built.code.length > 0 };
    } catch (error) {
      return { phase: 'build', codes: codesOf(error), text: error instanceof Error ? error.message : String(error) };
    }
  }
  const module = pluginRequire('./dist/index.cjs') as PluginModule;
  const transformed = inProject(variant.source, (dir) => {
    const built = module.neoSyringePlugin.vite();
    try {
      const output = built.transform(variant.source, path.join(dir, 'app.ts'));
      built.buildEnd();
      if (typeof output === 'string') return { code: output };
      if (typeof output === 'object' && output !== null && 'code' in output && typeof output.code === 'string') return { code: output.code };
      return { code: variant.source };
    } catch (error) {
      return { error };
    }
  });
  if ('error' in transformed) {
    const message = transformed.error instanceof Error ? transformed.error.message : String(transformed.error);
    return { phase: 'build', codes: codesOf(transformed.error), text: message };
  }
  return { phase: 'ok', value: await runGenerated(transformed.code) };
}

describe('T07 fix snippets', () => {
  it('T07-2 every diagnostic code has a bad fixture that fails with its code and a fixed one that builds', async () => {
    assertDistFresh(path.join(repoRoot, 'packages/unplugin/dist/index.cjs'), path.join(repoRoot, 'packages/unplugin/src'));
    const problems: string[] = [];
    for (const [code, fixture] of Object.entries(FIXTURES)) {
      const bad = await attempt(fixture.bad);
      if (fixture.seen === 'build') {
        if (bad.phase !== 'build' || !bad.codes.includes(code)) {
          problems.push(`${code}: bad fixture did not fail with the code (${bad.phase === 'build' ? bad.codes.join(',') || bad.text.slice(0, 120) : `built, value ${String(bad.value)}`})`);
        }
      } else if (bad.phase !== 'ok' || !String(bad.value).includes(code)) {
        problems.push(`${code}: bad fixture did not return the code at run time (${bad.phase === 'ok' ? String(bad.value) : bad.text.slice(0, 120)})`);
      }
      const fixed = await attempt(fixture.fixed);
      if (fixed.phase !== 'ok') problems.push(`${code}: fixed fixture does not build (${fixed.codes.join(',') || fixed.text.slice(0, 160)})`);
      else if (String(fixed.value).includes('NEO_')) problems.push(`${code}: fixed fixture still returns a NEO code (${String(fixed.value)})`);
    }
    expect(problems).toEqual([]);
  }, 120_000);
});
