import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

// Acceptance line -> test: A11 both bindings. The same project, checked by the built CLI of the workspace (its compiler) and by
// a copy of it beside the 7.1.2 package of core, as packages/cli/tests/cli-on-ts71.test.ts does. Needs `pnpm build`.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scratch: string[] = [];

const PACKAGES = [['cli', 'neosyringe-cli'], ['core', 'neosyringe-core'], ['ui', 'neosyringe-ui'], ['unplugin', 'neosyringe-plugin']] as const;
/** What the dist of the plugin imports at run time and does not hold. */
const PLUGIN_RUNTIME = ['unplugin', '@jridgewell/trace-mapping'] as const;

const HEAD = "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n";
const PORT = "import type { A, IA } from './k';\nconst port = useInterface<IA>();";
const factory = (entry: string): string => `{ token: port, useFactory: true, dependencies: [${entry}], provider: () => ({ id: 'x' }) }`;

/** One container file per case: what comes before it, its registration, and the name its refusal gives (none: accepted). */
const CASES: Record<string, readonly [before: string, registration: string, name?: string]> = {
  token: ["import type { A } from './k';", '{ token: A }', 'A'],
  provider: [PORT, '{ token: port, provider: A }', 'A'],
  dependency: [PORT, factory('A'), 'A'],
  all: [PORT, factory('{ all: A }'), 'A'],
  shorthand: ["import type { A } from './k';\nconst T = { A };", '{ token: T.A }', 'A'],
  held: ["import { T } from './held';", '{ token: T }', 'A'],
  byDefault: ["import type D from './d';", '{ token: D }', 'D'],
  namespace: ["import type * as ns from './k';", '{ token: ns.A }', 'ns.A'],
  named: ["import { A } from './named';", '{ token: A }', 'A'],
  star: ["import { A } from './star';", '{ token: A }', 'A'],
  namespaceOfNamed: ["import * as ns from './named';", '{ token: ns.A }', 'ns.A'],
  value: ["import { A } from './k';", '{ token: A }'],
  valueShorthand: ["import { A } from './k';\nconst T = { A };", '{ token: T.A }'],
};

const MODULES: Record<string, string> = {
  'k.ts': "export interface IA { id: string }\nexport class A implements IA { id = 'a' }\n",
  'd.ts': "export default class D { id = 'd' }\n",
  'named.ts': "export type { A } from './k';\n",
  'star.ts': "export type * from './k';\n",
  'held.ts': "import type { A } from './k';\nexport const T = A;\n",
};

afterAll(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temporary(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  scratch.push(dir);
  return dir;
}

/** The CLI beside a `typescript` that is the native 7.1 package of core. */
function nativeCli(): string {
  const modules = path.join(temporary('neosyringe-type-only-native-'), 'node_modules');
  for (const [folder, name] of PACKAGES) {
    const target = path.join(modules, '@djodjonx', name);
    mkdirSync(target, { recursive: true });
    cpSync(path.join(repo, 'packages', folder, 'package.json'), path.join(target, 'package.json'));
    cpSync(path.join(repo, 'packages', folder, 'dist'), path.join(target, 'dist'), { recursive: true });
  }
  symlinkSync(realpathSync(path.join(repo, 'packages/core/node_modules/typescript-native')), path.join(modules, 'typescript'), 'dir');
  for (const name of PLUGIN_RUNTIME) {
    mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
    symlinkSync(realpathSync(path.join(repo, 'packages/unplugin/node_modules', name)), path.join(modules, name), 'dir');
  }
  return path.join(modules, '@djodjonx/neosyringe-cli/dist/index.mjs');
}

function project(): string {
  const root = temporary('neosyringe-type-only-');
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [], noEmit: true,
      paths: { '@djodjonx/neosyringe': [path.join(repo, 'packages/neosyringe/dist/index.d.mts')] },
    },
    include: ['src'],
  }));
  mkdirSync(path.join(root, 'src'));
  for (const [file, text] of Object.entries(MODULES)) writeFileSync(path.join(root, 'src', file), text);
  for (const [name, [before, registration]] of Object.entries(CASES)) {
    writeFileSync(path.join(root, 'src', `case-${name}.ts`), `${HEAD}${before}\nexport const ${name}Box = defineBuilderConfig({ injections: [${registration}] });\n`);
  }
  return root;
}

/** `file: message` of every error `check --json` reports, sorted. */
function errorsOf(cli: string, root: string): string[] {
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const report = JSON.parse(ran.stdout) as { errors: Array<{ file: string; message: string }> };
  return report.errors.map((error) => `${path.basename(error.file)}: ${error.message}`).sort();
}

describe('a class imported as a type only on both bindings', () => {
  it('A11 both bindings', () => {
    const root = project();
    const expected = Object.entries(CASES)
      .filter(([, [, , refused]]) => refused !== undefined)
      .map(([name, [, , refused]]) => `case-${name}.ts: NEO_TOKEN_UNSUPPORTED: type-only-class '${refused}' is imported as a type only, so this name holds no class at run time.`)
      .sort();

    const found = { workspace: errorsOf(path.join(repo, 'packages/cli/dist/index.mjs'), root), native: errorsOf(nativeCli(), root) };

    expect(found).toEqual({ workspace: expected, native: expected });
  }, 120_000);
});
