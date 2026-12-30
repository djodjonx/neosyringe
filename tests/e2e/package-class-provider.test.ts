import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { HashUtils } from '../../packages/core/src/analyzer/shared/HashUtils';
import { skipOnNative } from './helpers/native-skip';

/** A refused class of a built package, in the builds: the location, the fix, and no stack trace (#639). Needs `pnpm build`. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const TSPC = pluginRequire.resolve('ts-patch/bin/tspc.js');
const scratch: string[] = [];
const TIMEOUT = 90_000;
/** A line of a stack trace of Node. */
const STACK = /^ {4}at /m;
const HEAD = 'NEO_TOKEN_BOUNDARY_UNSUPPORTED: token-not-listed @acme/tokens Secret. ';
const FACTORY = 'useFactory: true) whose dependencies are tokens of this project or tokens a manifest lists, not Secret';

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

const DESCRIPTOR = 'v1|named|pkg/@acme/tokens/dist/index.d.ts|Mailer|';
/** The one token the manifest of `@acme/tokens` lists. */
const MAILER = {
  exportPath: 'dist/index.d.ts',
  exportName: 'MailerToken',
  runtimeKey: `Mailer_${HashUtils.hashDescriptor(DESCRIPTOR)}`,
  descriptor: DESCRIPTOR,
  typeExport: { exportPath: 'dist/index.d.ts', exportName: 'Mailer' },
};

/** An application beside `@acme/tokens`, whose `Secret` is not listed. The registration is on line 4 of `src/main.ts`. */
function project(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-package-class-e2e-')));
  scratch.push(root);
  write(root, {
    'package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', type: 'module' }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [], rootDir: 'src', outDir: 'dist',
        plugins: [{ transform: path.join(repoRoot, 'packages/unplugin/dist/transformer.cjs'), transformProgram: true }],
      },
      include: ['src'],
    }),
    'src/main.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { SecretMailer, type Mailer } from '@acme/tokens';
export const container = defineBuilderConfig({ injections: [
  { token: useInterface<Mailer>(), provider: SecretMailer },
] });
`,
    'node_modules/@acme/tokens/package.json': JSON.stringify({
      name: '@acme/tokens', version: '1.0.0', type: 'module',
      exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
      dependencies: { '@djodjonx/neosyringe': '*' },
      neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    }),
    'node_modules/@acme/tokens/dist/index.d.ts': `export interface Mailer { send(message: string): void }
export interface Secret { key: string }
export declare class SecretMailer implements Mailer { constructor(secret: Secret); send(message: string): void }
`,
    'node_modules/@acme/tokens/dist/index.js': 'export class SecretMailer { constructor(secret) { this.secret = secret; } send() {} }\n',
    'node_modules/@acme/tokens/dist/tokens-manifest.json': JSON.stringify({ schemaVersion: 1, packageName: '@acme/tokens', contractVersion: '1', tokens: [MAILER] }),
  });
  mkdirSync(path.join(root, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(repoRoot, 'packages/neosyringe'), path.join(root, 'node_modules/@djodjonx/neosyringe'), 'junction');
  return root;
}

describe('a refused class of a built package in a build', { timeout: TIMEOUT }, () => {
  it.skipIf(skipOnNative('the tsc transformer (ts-patch) is refused on 7.1'))('A2 tsc refusal has no stack trace', () => {
    const root = project();
    const ran = spawnSync(process.execPath, [TSPC, '-p', '.', '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
    const out = `${ran.stdout}${ran.stderr}`;
    expect(ran.status, out).not.toBe(0);
    expect(out).toMatch(/^src\/main\.ts\(4,\d+\): error TS\d+: /m);
    expect(out).toContain(HEAD);
    expect(out).toContain(FACTORY);
    expect(out).not.toMatch(STACK);
  });

  it('A2 Vite refusal has no stack trace', async () => {
    const root = project();
    const { neoSyringePlugin } = pluginRequire('./dist/index.cjs') as { neoSyringePlugin: { vite(options: { project: string }): unknown } };
    const { build } = pluginRequire('vite') as { build(config: object): Promise<unknown> };
    let message = 'built';
    try {
      await build({
        root, configFile: false, logLevel: 'silent', plugins: [neoSyringePlugin.vite({ project: path.join(root, 'tsconfig.json') })],
        build: { ssr: path.join(root, 'src/main.ts'), write: false, minify: false },
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/src\/main\.ts:4:\d+/);
    expect(message).toContain(HEAD);
    expect(message).toContain(FACTORY);
    expect(message).not.toMatch(STACK);
  });
});
