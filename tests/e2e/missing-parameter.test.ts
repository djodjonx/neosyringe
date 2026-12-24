import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import init from '../../packages/lsp/src/index';
import { buildViteAt, errorText } from './helpers/bundler-builds';
import { containerFile, removeProjects, writeProject } from '../../packages/core/tests/helpers/unresolvedProject';

// Acceptance line -> test: A11 same fix. Needs `pnpm build`.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');

const CONTAINER = containerFile(
  ["import Clock from './clock.js';", 'class Api { constructor(public url: string) {} }', 'class Dated { constructor(public clock: Clock) {} }'],
  ['{ token: Api }', '{ token: Dated }'],
);

const EXPECTED = [
  {
    chain: 'Api -> string',
    fix:
      "Register useProperty(Api, 'url') with a factory that returns the value, not useValue: " +
      "{ token: useProperty(Api, 'url'), useFactory: true, dependencies: [], provider: () => value }.",
  },
  {
    chain: 'Dated -> Clock',
    fix: "Register 'Clock' in the same container as 'Dated', in a parent container (useContainer) or in an extended partial.",
  },
];

/** The chain and the fix of each `Dependency chain:` and `Fix:` pair of a text, sorted by chain. */
function pairsOf(text: string): Array<{ chain: string; fix: string }> {
  const pairs = [...text.matchAll(/Dependency chain: (.*)\nFix: (.*)/g)].map((match) => ({ chain: match[1]!, fix: match[2]! }));
  // Vite repeats a message in the error it wraps: each pair once.
  return [...new Map(pairs.map((pair) => [pair.chain, pair])).values()].sort((left, right) => left.chain.localeCompare(right.chain));
}

function editorText(root: string): string {
  const config = ts.getParsedCommandLineOfConfigFile(`${root}/tsconfig.json`, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  })!;
  const service = ts.createLanguageService({
    getScriptFileNames: () => config.fileNames,
    getScriptVersion: () => '1',
    getScriptSnapshot: (name) => {
      const content = ts.sys.readFile(name);
      return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
    },
    getCurrentDirectory: () => root,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCompilationSettings: () => config.options,
    getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
  });
  try {
    const proxy = init({ typescript: ts }).create({ languageService: service, project: { getCurrentDirectory: () => root } } as never);
    return proxy
      .getSemanticDiagnostics(`${root}/src/app.ts`)
      .flatMap((diagnostic) => (diagnostic.relatedInformation ?? []).map((related) => String(related.messageText)))
      .join('\n');
  } finally {
    service.dispose();
  }
}

describe('a parameter nothing provides, end to end', () => {
  beforeAll(() => {
    expect(existsSync(cli), 'run pnpm build').toBe(true);
  });
  afterEach(removeProjects);

  it('same fix', async () => {
    const root = writeProject({ 'src/clock.ts': 'export default class Clock {}\n', 'src/app.ts': CONTAINER });

    const ran = spawnSync(process.execPath, [cli], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const fromCli = pairsOf(`${ran.stdout}\n${ran.stderr}`);
    let fromPlugin: ReturnType<typeof pairsOf> = [];
    try {
      await buildViteAt({ dir: root, root, cwd: root, project: `${root}/tsconfig.json`, entry: 'src/app.ts' });
    } catch (error) {
      fromPlugin = pairsOf(errorText(error));
    }
    const fromEditor = pairsOf(editorText(root));

    expect({ cli: fromCli, plugin: fromPlugin, editor: fromEditor }).toEqual({ cli: EXPECTED, plugin: EXPECTED, editor: EXPECTED });
  }, 120_000);
});
