import { mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { HashUtils } from '@djodjonx/neosyringe-core/testing';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import { afterEach, describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '../src/index';
import { answerOf, monorepo, workspace, type Package } from './helpers/check-and-run';
import { repoRoot } from './helpers/session-harness';

/** What a build says of a built package, and of a script it does not compile. Needs `pnpm build` (core and neosyringe). */

const SLOW = 60_000;
/** Read once, from the folder of the run: a build leaves the process in the project it built. */
const REPO = repoRoot();
const BUILT = 'built packages share no partial: register its classes in the application, or export TypeScript source in a workspace';

afterEach(async () => {
  await workspace.release();
  TSContext.reset();
});

/** A built `@acme/unit`: a declaration, its JavaScript and a tokens manifest. */
function unit(): Package {
  const descriptor = 'v1|named|pkg/@acme/unit/dist/index.d.ts|User|';
  return {
    manifest: {
      exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
      neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    },
    files: {
      'dist/index.d.ts': 'export interface User { id: string }\nexport declare const infraPartial: { injections: never[] };\n',
      'dist/index.js': 'export const infraPartial = { injections: [] };\n',
      'dist/tokens-manifest.json': JSON.stringify({
        schemaVersion: 1,
        packageName: '@acme/unit',
        contractVersion: 'v1',
        tokens: [{
          exportPath: 'dist/index.d.ts',
          exportName: 'UserToken',
          runtimeKey: `User_${HashUtils.hashDescriptor(descriptor)}`,
          descriptor,
          typeExport: { exportPath: 'dist/index.d.ts', exportName: 'User' },
        }],
      }),
    },
  };
}

/** A package of JavaScript the build would have to transform. */
function raw(file: string): Package {
  return {
    manifest: { exports: `./${file}` },
    files: { [file]: "import { useInterface } from '@djodjonx/neosyringe';\nexport const token = useInterface();\n" },
  };
}

async function said(main: string, packages: Record<string, Package>, files: Record<string, string> = {}): Promise<string> {
  return String(await answerOf(monorepo({ 'src/main.ts': main, ...files }, packages), 'esbuild'));
}

/** A build started from a monorepo root that has a name, with the `project` option. */
async function fromRoot(project: string, tsconfig: Record<string, unknown>): Promise<string> {
  const root = workspace.tempDir('neosyringe-root-build-');
  workspace.writeFiles(root, {
    'package.json': JSON.stringify({ name: 'mono', private: true }),
    [project]: JSON.stringify(tsconfig),
    'packages/app/package.json': JSON.stringify({ name: '@acme/app', private: true, type: 'module' }),
    'packages/app/src/main.ts': "import { token } from './helper.js';\nexport const answer = token;\n",
    'packages/app/src/helper.js': "import { useInterface } from '@djodjonx/neosyringe';\nexport const token = useInterface();\n",
  });
  mkdirSync(path.join(root, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(REPO, 'packages/neosyringe'), path.join(root, 'node_modules/@djodjonx/neosyringe'), 'junction');
  workspace.chdir(root);
  try {
    await esbuild.build({ entryPoints: [path.join(root, 'packages/app/src/main.ts')], bundle: true, write: false, format: 'esm', logLevel: 'silent', plugins: [neoSyringePlugin.esbuild({ project })] });
    return 'built';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe('a build on a built package', { timeout: SLOW }, () => {
  it('A1 build', async () => {
    const message = await said(`import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { infraPartial } from '@acme/unit';
const container = defineBuilderConfig({ extends: [infraPartial] });
export const answer = container;
`, { '@acme/unit': unit() });
    expect(message).toContain(BUILT);
  });

  it('A5 build', async () => {
    const workspaceLink = await said(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { User } from '../../packages/unit/dist/index';
const container = defineBuilderConfig({ injections: [{ token: useInterface<User>(), useValue: { id: 'u' } }] });
export const answer = container;
`, { '@acme/unit': unit() });
    expect(workspaceLink).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link');
    expect(workspaceLink).toMatch(/Fix: Install the package from its archive.*"preserveSymlinks": true/);

    const built = unit();
    const other = (name: string): string => built.files[name]!;
    const nested = 'node_modules/other/node_modules/@acme/unit';
    const twice = await said(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { User } from '@acme/unit';
import type { User as Other } from '../node_modules/other/node_modules/@acme/unit/dist/index';
const first = defineBuilderConfig({ injections: [{ token: useInterface<User>(), useValue: { id: 'u' } }] });
const second = defineBuilderConfig({ injections: [{ token: useInterface<Other>(), useValue: { id: 'u' } }] });
export const answer = [first, second];
`, { '@acme/unit': built }, {
      [`${nested}/package.json`]: JSON.stringify({ name: '@acme/unit', neosyringe: { tokensManifest: './dist/tokens-manifest.json' } }),
      [`${nested}/dist/index.d.ts`]: other('dist/index.d.ts'),
      [`${nested}/dist/tokens-manifest.json`]: other('dist/tokens-manifest.json').replace('"contractVersion":"v1"', '"contractVersion":"v2"'),
    });
    expect(twice).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version');
    expect(twice).toMatch(/Fix: Keep one installed version of the package/);
  });

  it('A7 package js', async () => {
    for (const file of ['index.js', 'index.jsx', 'index.mjs', 'index.cjs']) {
      const message = await said("import { token } from '@acme/raw';\nexport const answer = token;\n", { '@acme/raw': raw(file) });
      expect(message).toContain(path.join('packages/raw', file).replace(/\\/g, '/'));
      expect(message).toContain('compile the package with the transformer');
    }
  });

  it('A7 project js', async () => {
    const own = await said("import { token } from './helper.js';\nexport const answer = token;\n", {}, {
      'src/helper.js': "import { useInterface } from '@djodjonx/neosyringe';\nexport const token = useInterface();\n",
    });
    expect(own).toContain('src/helper.js');
    expect(own).toContain('Supported extensions: .ts, .tsx.');
    expect(own).not.toContain('transformer');

    // The package of the project is the one of its tsconfig, not the one of the folder the build starts in. A tsconfig of the
    // root that lists the files of a package makes that package one of the project too.
    const compilerOptions = { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [] };
    for (const [project, include] of [['packages/app/tsconfig.json', ['src']], ['tsconfig.json', ['packages/*/src']]] as const) {
      const message = await fromRoot(project, { compilerOptions, include });
      expect(message).toContain('packages/app/src/helper.js. Supported extensions: .ts, .tsx.');
      expect(message).not.toContain('transformer');
    }

    for (const file of ['index.mts', 'index.cts']) {
      const message = await said("import { token } from '@acme/raw';\nexport const answer = token;\n", { '@acme/raw': raw(file) });
      expect(message).toContain(file);
      expect(message).toContain('Supported extensions: .ts, .tsx.');
    }
  });
});
