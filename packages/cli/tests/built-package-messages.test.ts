import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HashUtils } from '@djodjonx/neosyringe-core/testing';
import { afterEach, describe, expect, it } from 'vitest';

/** What `neosyringe-check` says of a built package. Runs the built binary (needs `pnpm build`). */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const scratch: string[] = [];
const TEST_TIMEOUT = 60_000;
const BUILT = 'built packages share no partial: register its classes in the application, or export TypeScript source in a workspace';

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

function link(target: string, at: string): void {
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(target, at, 'junction');
}

/** A built `@acme/unit`: declarations only, and a tokens manifest. */
function unit(contractVersion = 'v1'): Record<string, string> {
  const descriptor = 'v1|named|pkg/@acme/unit/dist/index.d.ts|User|';
  return {
    'package.json': JSON.stringify({
      name: '@acme/unit', version: '1.0.0', type: 'module', types: './dist/index.d.ts',
      neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    }),
    'dist/index.d.ts': `import type { InterfaceToken } from '@djodjonx/neosyringe';
export interface User { id: string }
export declare const UserToken: InterfaceToken<User>;
export declare const infraPartial: { injections: never[] };
`,
    'dist/tokens-manifest.json': JSON.stringify({
      schemaVersion: 1,
      packageName: '@acme/unit',
      contractVersion,
      tokens: [{
        exportPath: 'dist/index.d.ts',
        exportName: 'UserToken',
        runtimeKey: `User_${HashUtils.hashDescriptor(descriptor)}`,
        descriptor,
        typeExport: { exportPath: 'dist/index.d.ts', exportName: 'User' },
      }],
    }),
  };
}

/** `app` beside `unit`. `installed`: the package is copied into node_modules, else linked there. */
function project(main: string, { installed = true, files = {} as Record<string, string> } = {}): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-built-cli-')));
  scratch.push(root);
  const app = path.join(root, 'app');
  write(app, {
    'package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', type: 'module' }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, skipLibCheck: true, types: [] },
      include: ['src'],
    }),
    'src/main.ts': main,
    ...files,
  });
  link(path.join(repoRoot, 'packages/neosyringe'), path.join(app, 'node_modules/@djodjonx/neosyringe'));
  if (installed) {
    write(path.join(app, 'node_modules/@acme/unit'), unit());
  } else {
    const folder = path.join(root, 'unit');
    write(folder, unit());
    link(path.join(repoRoot, 'packages/neosyringe'), path.join(folder, 'node_modules/@djodjonx/neosyringe'));
    link(folder, path.join(app, 'node_modules/@acme/unit'));
  }
  return app;
}

function check(cwd: string): { status: number | null; out: string } {
  const ran = spawnSync(process.execPath, [cli, '--project', 'tsconfig.json'], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { status: ran.status, out: `${ran.stdout}${ran.stderr}` };
}

const EXTENDS = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { infraPartial } from '@acme/unit';
export const container = defineBuilderConfig({ extends: [infraPartial] });
`;

describe('the CLI on a built package', { timeout: TEST_TIMEOUT }, () => {
  it('A1 cli', () => {
    const ran = check(project(EXTENDS));
    expect(ran.out).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(ran.out).toContain(BUILT);
  });

  it('A1 linked, not own dts', () => {
    const linked = check(project(EXTENDS, { installed: false }));
    const own = check(project(`import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { ownPartial } from './own';
export const container = defineBuilderConfig({ extends: [ownPartial] });
`, { files: { 'src/own.d.ts': 'export declare const ownPartial: { injections: never[] };\n' } }));
    expect(linked.out).toContain(BUILT);
    expect(own.out).toContain('an extends element must be written inline in defineBuilderConfig');
    expect(own.out).not.toContain('built packages');
  });

  it('A2 own dts under a root tsconfig', () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-built-cli-root-')));
    scratch.push(root);
    write(root, {
      'package.json': JSON.stringify({ name: 'mono', private: true, version: '0.0.0' }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, skipLibCheck: true, types: [] },
        include: ['packages/*/src'],
      }),
      'packages/app/package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', type: 'module' }),
      'packages/app/src/own.d.ts': 'export declare const ownPartial: { injections: never[] };\n',
      'packages/app/src/main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { ownPartial } from './own';
export const container = defineBuilderConfig({ extends: [ownPartial] });
`,
    });
    link(path.join(repoRoot, 'packages/neosyringe'), path.join(root, 'node_modules/@djodjonx/neosyringe'));
    const ran = check(root);
    expect(ran.out).toContain('an extends element must be written inline in defineBuilderConfig');
    expect(ran.out).not.toContain('built packages');
  });

  it('A3 cli', () => {
    const ran = check(project(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { UserToken, type User } from '@acme/unit';
interface Account { id: string }
export const container = defineBuilderConfig({ injections: [
  { token: UserToken, useValue: { id: 'u' } },
  { token: useInterface<Account>(), useExisting: UserToken },
] });
export const read: User[] = [container.resolve(UserToken), container.resolve(useInterface<User>())];
`));
    expect(ran.out).not.toContain('NEO_');
    expect(ran.status).toBe(0);
  });

  it('A5 cli', () => {
    const linked = check(project(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { User } from '@acme/unit';
export const container = defineBuilderConfig({ injections: [{ token: useInterface<User>(), useValue: { id: 'u' } }] });
`, { installed: false }));
    expect(linked.out).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link');
    expect(linked.out).toMatch(/Fix: Install the package from its archive.*"preserveSymlinks": true/);

    // The second copy names no version: TypeScript would answer one file for two copies of one version.
    const nested = 'node_modules/other/node_modules/@acme/unit';
    const second = unit('v2');
    second['package.json'] = JSON.stringify({ name: '@acme/unit', types: './dist/index.d.ts', neosyringe: { tokensManifest: './dist/tokens-manifest.json' } });
    const twice = project(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { User } from '@acme/unit';
import type { User as Other } from '../node_modules/other/node_modules/@acme/unit/dist/index';
export const first = defineBuilderConfig({ injections: [{ token: useInterface<User>(), useValue: { id: 'u' } }] });
export const second = defineBuilderConfig({ injections: [{ token: useInterface<Other>(), useValue: { id: 'u' } }] });
`, { files: Object.fromEntries(Object.entries(second).map(([name, text]) => [`${nested}/${name}`, text])) });
    const ran = check(twice);
    expect(ran.out).toMatch(/NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version .*keep one installed version of the package/);
    expect(ran.out).toMatch(/Fix: Keep one installed version of the package/);
  });
});
