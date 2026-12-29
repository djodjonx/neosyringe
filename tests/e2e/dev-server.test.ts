import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, assertBuilt, buildSandbox, projectIn, release, runChild, type Compiler, type Sandbox } from './helpers/plugin-sandbox';

// Acceptance line -> test (#464):
// A1 serves every module of the quick start page
// A2 serves every module of the React page
// A3 reuses the dependency cache on a second start
// A4 refuses a JavaScript file that calls the builder
// A5 refuses a builder imported through a local JavaScript barrel
//
// A real Vite dev server over HTTP, in a child (helpers/plugin-on-ts71-child.mjs, scenario `serve`) of a sandbox that holds the built
// dist of the packages. `native` is TypeScript 7.1.2; `classic` is the TypeScript of the workspace, which these cases must not change.
// Needs `pnpm build`.

const SLOW = 900_000;
const COMPILERS: readonly Compiler[] = ['native', 'classic'];
const BINDINGS: Record<Compiler, string> = { native: 'typescript-native', classic: 'typescript-classic' };
/** The package as Vite pre-bundles it: a `.js` file that names the package, so the plugin reads it. */
const DEPENDENCY = '/node_modules/.vite/deps/@djodjonx_neosyringe.js';
/** The refusal of the script `name` of the project. */
const refusalOf = (name: string): unknown =>
  expect.stringMatching(new RegExp(`^\\[NeoSyringe\\] \\.js is not supported: \\S*/${name}\\. Supported extensions: \\.ts, \\.tsx\\.$`));

/**
 * The flags of the Vite TypeScript template. `verbatimModuleSyntax` keeps the import of the package in the served container: without
 * it Vite drops the import, and the page never asks for the pre-bundled package.
 */
const FLAGS = {
  target: 'ES2022',
  lib: ['ES2022', 'DOM'],
  module: 'ESNext',
  moduleResolution: 'bundler',
  verbatimModuleSyntax: true,
  erasableSyntaxOnly: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
};

const sandboxes: Partial<Record<Compiler, Sandbox>> = {};

beforeAll(() => {
  assertBuilt();
  for (const compiler of COMPILERS) sandboxes[compiler] = buildSandbox(compiler);
});

afterAll(() => {
  for (const compiler of COMPILERS) release(sandboxes[compiler]);
});

function sandboxOf(compiler: Compiler): Sandbox {
  const found = sandboxes[compiler];
  if (found === undefined) throw new Error(`no sandbox for ${compiler}`);
  return found;
}

const example = (file: string): string => readFileSync(path.join(REPO, 'examples/getting-started', file), 'utf8');

const page = (entry: string): string =>
  `<!doctype html>\n<html lang="en">\n  <head><meta charset="UTF-8" /><title>App</title></head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="${entry}"></script>\n  </body>\n</html>\n`;

/** A project of its own: its `package.json` puts the dependency cache of Vite in `node_modules/.vite` of the folder. */
function project(compiler: Compiler, name: string, files: Readonly<Record<string, string>>, options: Record<string, unknown> = {}): string {
  return projectIn(sandboxOf(compiler), name, {
    'package.json': `${JSON.stringify({ name, private: true, type: 'module' })}\n`,
    'tsconfig.json': `${JSON.stringify({ compilerOptions: { ...FLAGS, ...options }, include: ['**/*.ts', '**/*.tsx'] })}\n`,
    ...files,
  });
}

const quickStart = (compiler: Compiler, name: string): string =>
  project(compiler, name, {
    'index.html': page('/main.ts'),
    'main.ts': example('main.ts'),
    'container.ts': example('container.ts'),
    'services/logger.ts': example('services/logger.ts'),
    'services/user.service.ts': example('services/user.service.ts'),
  });

const reactPage = (compiler: Compiler): string =>
  project(compiler, 'dev-react', {
    'index.html': page('/src/main.tsx'),
    'src/main.tsx': [
      "import { StrictMode } from 'react';",
      "import { createRoot } from 'react-dom/client';",
      "import { App } from './App';",
      '',
      "createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);",
      '',
    ].join('\n'),
    'src/App.tsx': [
      "import { container } from './container';",
      "import { UserService } from './services/user.service';",
      '',
      'export function App() {',
      "  return <p>{container.resolve(UserService).createUser('John Doe').name}</p>;",
      '}',
      '',
    ].join('\n'),
    'src/container.ts': example('container.ts'),
    'src/services/logger.ts': example('services/logger.ts'),
    'src/services/user.service.ts': example('services/user.service.ts'),
  }, { jsx: 'react-jsx' });

interface Answer {
  readonly path: string;
  readonly status: number;
  readonly type: string;
  readonly message?: string;
  readonly text?: string;
}

/** What the dev server of `directory` answers from `entry`, or the error of the child: the assertion then shows it in its diff. */
function serve(compiler: Compiler, directory: string, entry: string, more: { react?: boolean; keep?: string[] } = {}): { binding: string; answers: Answer[] } {
  const result = runChild(sandboxOf(compiler), 'serve', { project: directory, entry, ...more }, { cwd: directory });
  if (result.error !== undefined) return { binding: String(result.error), answers: [] };
  return { binding: String(result.binding), answers: result.answers as Answer[] };
}

/**
 * What a page served as it should shows: no refused module (an unknown path answers 200 with the page, so the type counts too),
 * the pre-bundled package reached by the imports, and the generated container in place of the call.
 */
function outcome(served: { binding: string; answers: Answer[] }, container: string): object {
  const text = served.answers.find((answer) => answer.path === container)?.text ?? '';
  return {
    binding: served.binding,
    refused: served.answers.filter((answer) => answer.status !== 200 || (answer.path !== '/' && !answer.type.endsWith('javascript'))),
    dependency: served.answers.some((answer) => answer.path === DEPENDENCY),
    transformed: text.includes('class NeoContainer') && !text.includes('defineBuilderConfig({'),
  };
}

const servedAsItShould = (compiler: Compiler): object => ({ binding: BINDINGS[compiler], refused: [], dependency: true, transformed: true });

/** The dependency cache of a project: a second bundling of the dependencies writes its metadata again. */
function cacheOf(directory: string): { written: number; hash: unknown } | string {
  const file = path.join(directory, 'node_modules/.vite/deps/_metadata.json');
  try {
    return { written: statSync(file).mtimeMs, hash: (JSON.parse(readFileSync(file, 'utf8')) as { browserHash?: unknown }).browserHash };
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe.each(COMPILERS)('a Vite dev server on the %s compiler', (compiler) => {
  it('serves every module of the quick start page', () => {
    const served = serve(compiler, quickStart(compiler, 'dev-quick-start'), '/', { keep: ['/container.ts'] });

    expect(outcome(served, '/container.ts')).toEqual(servedAsItShould(compiler));
  }, SLOW);

  it('serves every module of the React page', () => {
    const served = serve(compiler, reactPage(compiler), '/', { react: true, keep: ['/src/container.ts'] });

    expect({ ...outcome(served, '/src/container.ts'), react: served.answers.some((answer) => answer.path === '/node_modules/.vite/deps/react-dom_client.js') })
      .toEqual({ ...servedAsItShould(compiler), react: true });
  }, SLOW);

  it('reuses the dependency cache on a second start', () => {
    const directory = quickStart(compiler, 'dev-restart');
    serve(compiler, directory, '/');
    const first = cacheOf(directory);
    const again = serve(compiler, directory, '/', { keep: ['/container.ts'] });

    expect({ ...outcome(again, '/container.ts'), cache: cacheOf(directory) })
      .toEqual({ ...servedAsItShould(compiler), cache: first });
    expect(first).toEqual({ written: expect.any(Number), hash: expect.any(String) });
  }, SLOW);

  it('refuses a JavaScript file that calls the builder', () => {
    const directory = project(compiler, 'dev-javascript', {
      'own.js': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nclass Logger {}\nexport const container = defineBuilderConfig({ injections: [{ token: Logger }] });\n",
    });

    const served = serve(compiler, directory, '/own.js');

    expect({ binding: served.binding, answers: served.answers.map(({ status, message }) => ({ status, message })) })
      .toEqual({ binding: BINDINGS[compiler], answers: [{ status: 500, message: refusalOf('own\\.js') }] });
  }, SLOW);

  it('refuses a builder imported through a local JavaScript barrel', () => {
    // The barrel renames the builder: a callee named `defineBuilderConfig` is refused by its name alone. The calling file names the
    // package in a comment only: a JavaScript file without that text is let through on purpose, and a call of the package itself
    // would be refused without reading the barrel.
    const directory = project(compiler, 'dev-barrel', {
      'barrel.js': "export { defineBuilderConfig as buildContainer } from '@djodjonx/neosyringe';\n",
      'caller.js': "// Built with @djodjonx/neosyringe.\nimport { buildContainer } from './barrel.js';\nclass Logger {}\nexport const container = buildContainer({ injections: [{ token: Logger }] });\n",
    });

    const served = serve(compiler, directory, '/caller.js');

    expect({ binding: served.binding, answers: served.answers.map(({ status, message }) => ({ status, message })).slice(0, 1) })
      .toEqual({ binding: BINDINGS[compiler], answers: [{ status: 500, message: refusalOf('caller\\.js') }] });
  }, SLOW);
});
