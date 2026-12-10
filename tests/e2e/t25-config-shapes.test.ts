import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { bundleApp, runBundle } from './helpers/t21-bundle';

// T25: a shape the collector cannot read is the same NEO_CONFIG_UNSUPPORTED in the plugin, the
// transformer, the CLI and the editor. Runtime rows load the real plugin bundle. Needs dist.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const lspRequire = createRequire(path.join(repoRoot, 'packages/lsp/package.json'));

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

function messageOf(diagnostic: ts.Diagnostic): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

function project(files: Record<string, string>): { dir: string; app: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 't25-shapes-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      noEmit: true,
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [syringe] },
      lib: ['ES2022'],
      types: [],
      skipLibCheck: true,
    },
    include: ['**/*.ts'],
  }));
  return { dir, app: path.join(dir, 'app.ts') };
}

function programOf(dir: string, app: string): ts.Program {
  const configPath = path.join(dir, 'tsconfig.json');
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dir);
  return ts.createProgram({ rootNames: [app], options: parsed.options });
}

function transformerOf(program: ts.Program): string {
  const loaded = pluginRequire('./dist/transformer.cjs') as { default?: unknown };
  const fn = typeof loaded.default === 'function' ? loaded.default : loaded;
  if (typeof fn !== 'function') throw new Error('transformer default export missing');
  const returned = (fn as (program: ts.Program, host: undefined, config: object, extras: object) => ts.Program)(
    program,
    undefined,
    {},
    { ts },
  );
  return returned.getGlobalDiagnostics()
    .map((item) => (typeof item.messageText === 'string' ? item.messageText : messageOf(item)))
    .join('\n');
}

function editorTexts(program: ts.Program, app: string): string[] {
  const init: (modules: { typescript: typeof ts }) => { create: (info: never) => ts.LanguageService } = lspRequire('./dist/index.cjs');
  const plugin = init({ typescript: ts });
  const service = plugin.create({
    languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
    project: { projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
  } as never);
  const read = () => service.getSemanticDiagnostics(app).map(messageOf);
  const first = read();
  const second = read();
  expect(second).toEqual(first);
  return first;
}

function cliCodes(dir: string): { status: number | null; codes: string[] } {
  const result = spawnSync(process.execPath, [cli, '--json'], { cwd: dir, encoding: 'utf8' });
  const report = JSON.parse(result.stdout || '{}') as { errors?: { code?: string }[] };
  return { status: result.status, codes: (report.errors ?? []).map((error) => error.code ?? '') };
}

const REFUSED: { label: string; files: Record<string, string> }[] = [
  {
    label: 'injections variable',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
const injections = [{ token: Db }];
export const container = defineBuilderConfig({ name: 'A', injections });
`,
    },
  },
  {
    label: 'satisfies',
    files: {
      'app.ts': `import { defineBuilderConfig, type BuilderConfig } from '@djodjonx/neosyringe';
class Db {}
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] } satisfies BuilderConfig);
`,
    },
  },
  {
    label: 'spread',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
const common = [{ token: Db }];
export const container = defineBuilderConfig({ name: 'A', injections: [...common, { token: Db }] });
`,
    },
  },
  {
    label: 'shorthand',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
const token = Db;
export const container = defineBuilderConfig({ name: 'A', injections: [{ token }] });
`,
    },
  },
  {
    label: 'typed lifecycle',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
declare const life: string;
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db, lifecycle: life }] });
`,
    },
  },
  {
    label: 'partial variable',
    files: {
      'app.ts': `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
class Db {}
const cfg = { injections: [{ token: Db }] };
export const part = definePartialConfig(cfg);
export const container = defineBuilderConfig({ name: 'A', extends: [part], injections: [] });
`,
    },
  },
  {
    label: 'element variable',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
const extra = { token: Db };
export const container = defineBuilderConfig({ name: 'A', injections: [extra] });
`,
    },
  },
  {
    label: 'conditional',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
const flag = true;
export const container = defineBuilderConfig({ name: 'A', injections: [flag ? { token: Db } : { token: Db }] });
`,
    },
  },
  {
    label: 'satisfies element',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
type Reg = { token: typeof Db };
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db } satisfies Reg] });
`,
    },
  },
  {
    label: 'quoted key',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
export const container = defineBuilderConfig({ name: 'A', injections: [{ 'token': Db }] });
`,
    },
  },
  {
    label: 'config quoted key',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
export const container = defineBuilderConfig({ name: 'A', 'injections': [{ token: Db }] });
`,
    },
  },
  {
    label: 'config variable',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
const cfg = { name: 'A', injections: [{ token: Db }] };
export const container = defineBuilderConfig(cfg);
`,
    },
  },
  {
    label: 'config as const',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] } as const);
`,
    },
  },
  {
    label: 'config spread',
    files: {
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Db {}
const base = { name: 'B' };
export const container = defineBuilderConfig({ name: 'A', ...base, injections: [{ token: Db }] });
`,
    },
  },
  {
    label: 'extends variable',
    files: {
      'app.ts': `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
class Db {}
export const part = definePartialConfig({ injections: [{ token: Db }] });
const parts = [part];
export const container = defineBuilderConfig({ name: 'A', extends: parts, injections: [] });
`,
    },
  },
  {
    label: 'extends spread',
    files: {
      'app.ts': `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
class Db {}
export const part = definePartialConfig({ injections: [{ token: Db }] });
const parts = [part];
export const container = defineBuilderConfig({ name: 'A', extends: [...parts], injections: [] });
`,
    },
  },
  {
    label: 'extends call',
    files: {
      'app.ts': `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
class Db {}
export const part = definePartialConfig({ injections: [{ token: Db }] });
function pick() { return part; }
export const container = defineBuilderConfig({ name: 'A', extends: [pick()], injections: [] });
`,
    },
  },
  {
    label: 'multi typed boolean',
    files: {
      'app.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface Svc { n: number }
class Impl implements Svc { n = 1 }
declare const flag: boolean;
export const container = defineBuilderConfig({
  name: 'A',
  injections: [{ token: useInterface<Svc>(), provider: Impl, multi: flag }],
});
`,
    },
  },
];

const EXTENDS_INLINE_PARTIAL: Record<string, string> = {
  'app.ts': `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
class Db {}
export const container = defineBuilderConfig({
  name: 'A',
  extends: [definePartialConfig({ injections: [{ token: Db }] })],
  injections: [],
});
`,
};

describe('T25 config shapes across the four tools', { timeout: 30_000 }, () => {
  it('T25-P4 transient via as const / string constant gives two instances', async () => {
    const bundled = await bundleApp({
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class ViaAs { id = 1 }
class ViaConst { id = 2 }
class Once { id = 3 }
const LIFE = 'transient';
export const container = defineBuilderConfig({
  name: 'Life',
  injections: [
    { token: ViaAs, lifecycle: 'transient' as const },
    { token: ViaConst, lifecycle: LIFE },
    { token: Once, lifecycle: 'singleton' as const },
  ],
});
export async function run() {
  try {
    return {
      asConst: container.resolve(ViaAs) !== container.resolve(ViaAs),
      constant: container.resolve(ViaConst) !== container.resolve(ViaConst),
      singleton: container.resolve(Once) === container.resolve(Once),
    };
  } finally {
    await container.destroy();
  }
}
`,
    });
    const value = await runBundle(bundled.code) as { asConst: boolean; constant: boolean; singleton: boolean };

    expect(value.asConst).toBe(true);
    expect(value.constant).toBe(true);
    expect(value.singleton).toBe(true);
  });

  it('T25-P4 singleton control gives one instance', async () => {
    const bundled = await bundleApp({
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Once { id = 1 }
export const container = defineBuilderConfig({ name: 'Once', injections: [{ token: Once }] });
export async function run() {
  try {
    return container.resolve(Once) === container.resolve(Once);
  } finally {
    await container.destroy();
  }
}
`,
    });
    const same = await runBundle(bundled.code);

    expect(same).toBe(true);
  });

  it('T25-P4 multi constant resolveAll returns both', async () => {
    const bundled = await bundleApp({
      'app.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface Svc { n: number }
class A implements Svc { n = 1 }
class B implements Svc { n = 2 }
const MULTI = true;
const token = useInterface<Svc>();
export const container = defineBuilderConfig({
  name: 'Multi',
  injections: [
    { token: token, provider: A, multi: MULTI },
    { token: token, provider: B, multi: MULTI },
  ],
});
export async function run() {
  try {
    return container.resolveAll(token).length;
  } finally {
    await container.destroy();
  }
}
`,
    });
    const length = await runBundle(bundled.code) as number;

    expect(length).toBe(2);
  });

  it('T25-P4 Lifecycle annotation gives two instances', async () => {
    const bundled = await bundleApp({
      'app.ts': `import { defineBuilderConfig, type Lifecycle } from '@djodjonx/neosyringe';
class Db { id = 1 }
const L: Lifecycle = 'transient';
export const container = defineBuilderConfig({
  name: 'Life',
  injections: [{ token: Db, lifecycle: L }],
});
export async function run() {
  try {
    return container.resolve(Db) !== container.resolve(Db);
  } finally {
    await container.destroy();
  }
}
`,
    });
    const distinct = await runBundle(bundled.code);

    expect(distinct).toBe(true);
  });

  it('T25-P6 namespace-qualified class tokens resolve', async () => {
    const bundled = await bundleApp({
      'types.ts': `export class Db { q(): number { return 1; } }
export class UserService { run(): string { return 'ran'; } }
`,
      'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import * as t from './types';
export const container = defineBuilderConfig({
  name: 'Ns',
  injections: [{ token: t.Db }, { token: t.UserService }],
});
export async function run() {
  try {
    return {
      db: container.resolve(t.Db) instanceof t.Db,
      user: container.resolve(t.UserService) instanceof t.UserService,
    };
  } finally {
    await container.destroy();
  }
}
`,
    });
    const value = await runBundle(bundled.code) as { db: boolean; user: boolean };

    expect(value.db).toBe(true);
    expect(value.user).toBe(true);
  });

  it('T25-P9 inline partial multi contribution is refused and the const form resolves from-inline', async () => {
    const source = (extend: string, decl: string) => `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
export interface Svc { n: string }
class Own implements Svc { n = 'own' }
class FromInline implements Svc { n = 'from-inline' }
const token = useInterface<Svc>();
${decl}
export const container = defineBuilderConfig({
  name: 'P9',
  extends: [${extend}],
  injections: [{ token: token, provider: Own, multi: true }],
});
export async function run() {
  try {
    return container.resolveAll(token).map((svc) => svc.n);
  } finally {
    await container.destroy();
  }
}
`;
    const inline = source(
      'definePartialConfig({ injections: [{ token: token, provider: FromInline, multi: true }] })',
      '',
    );
    const withConst = source(
      'part',
      'const part = definePartialConfig({ injections: [{ token: token, provider: FromInline, multi: true }] });',
    );
    let refused = '';
    try {
      await bundleApp({ 'app.ts': inline });
      refused = 'build succeeded';
    } catch (error) {
      refused = String(error);
    }
    const bundled = await bundleApp({ 'app.ts': withConst });
    const names = await runBundle(bundled.code) as string[];

    expect(refused).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(refused).toContain('a definePartialConfig(...) call inside extends');
    expect(names).toContain('from-inline');
  });

  async function expectAgreement(files: Record<string, string>): Promise<void> {
    let plugin = '';
    try {
      await bundleApp(files);
      plugin = 'build succeeded';
    } catch (error) {
      plugin = String(error);
    }
    const { dir, app } = project(files);
    const program = programOf(dir, app);
    const transformer = transformerOf(program);
    const cli = cliCodes(dir);
    const editor = editorTexts(program, app);

    expect(plugin).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(transformer).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(cli.status).toBe(1);
    expect(cli.codes).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(editor.some((text) => text.includes('NEO_CONFIG_UNSUPPORTED'))).toBe(true);
  }

  it.each(REFUSED)('T25-P7 plugin, transformer, CLI and editor agree on $label', async ({ files }) => {
    await expectAgreement(files);
  });

  it('T25-P7 plugin, transformer, CLI and editor agree on extends inline partial', async () => {
    await expectAgreement(EXTENDS_INLINE_PARTIAL);
  });
});
