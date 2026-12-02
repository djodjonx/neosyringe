import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as ts from 'typescript';
import { neoSyringePlugin } from '../src/index';

// Minimal tsconfig mock (same pattern as unplugin.test.ts)
vi.mock('typescript', async (importOriginal) => {
  const actual = await importOriginal<typeof import('typescript')>();
  return {
    ...actual,
    findConfigFile: vi.fn().mockReturnValue('/project/tsconfig.json'),
    readConfigFile: vi.fn().mockReturnValue({ config: {} }),
    parseJsonConfigFileContent: vi.fn().mockReturnValue({ options: {}, fileNames: [], errors: [] }),
  };
});

// A TypeScript Program built in the worker takes about 2 s here and up to 7.4 s under CPU load and coverage (6.6 s on CI run
// 46172197382, job 141072392480), and the 5 s default of vitest cuts it on a slow runner: the test says its own limit,
// as tests/ci/workspace-consumer.test.ts:23-25 does.
const TEST_TIMEOUT = 30_000;

const FILE = '/project/src/container.ts';

type PluginHooks = {
  transform: (code: string, id: string) => unknown;
  buildEnd: () => void;
};

function hasCallableHooks(plugin: object): plugin is PluginHooks {
  if (!('transform' in plugin) || !('buildEnd' in plugin)) return false;
  return typeof plugin.transform === 'function' && typeof plugin.buildEnd === 'function';
}

function pluginHooks(): PluginHooks {
  const plugin = neoSyringePlugin.vite();
  if (Array.isArray(plugin) || !hasCallableHooks(plugin)) {
    throw new Error('hooks transform et buildEnd attendus');
  }
  return plugin;
}

function resultCode(result: unknown): string | undefined {
  if (typeof result === 'string') return result;
  if (result && typeof result === 'object' && 'code' in result && typeof (result as { code: unknown }).code === 'string') {
    return (result as { code: string }).code;
  }
  return undefined;
}

function makeTransform() {
  // Fresh plugin instance per test to reset registeredTokens / usedTokens
  const { transform } = pluginHooks();
  return (code: string, id: string): string | undefined => resultCode(transform(code, id));
}

function makeBuildEnd() {
  const hooks = pluginHooks();
  return {
    transform: (code: string, id: string): string | undefined => resultCode(hooks.transform(code, id)),
    buildEnd: hooks.buildEnd,
  };
}

const SAME_FILE_CODE = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

  interface ICache { get(k: string): any; }
  interface IToken { verify(t: string): boolean; }
  class RedisCache implements ICache { get(k: string) { return null; } }
  class JwtToken implements IToken { verify(t: string) { return true; } }

  export const sharedKernel = defineBuilderConfig({
    name: 'SharedKernel',
    injections: [
      { token: useInterface<ICache>(), provider: RedisCache },
      { token: useInterface<IToken>(), provider: JwtToken },
    ],
  });

  export const container = defineBuilderConfig({
    useContainer: sharedKernel,
  });
`;

describe('Plugin — multi-container per file', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does NOT leave any raw defineBuilderConfig() call in the emitted output', () => {
    const transform = makeTransform();
    const result = transform(SAME_FILE_CODE, FILE) ?? SAME_FILE_CODE;
    expect(result).not.toContain('defineBuilderConfig(');
  });

  it('emits a NeoContainer class for the parent (sharedKernel)', () => {
    const transform = makeTransform();
    const result = transform(SAME_FILE_CODE, FILE) ?? SAME_FILE_CODE;
    // Generator produces class NeoContainer that is instantiated for the parent
    expect(result).toContain('class NeoContainer');
    // S5a: a shared module installs asyncDispose from the pure new, so the class name is the argument.
    expect(result).toMatch(/const sharedKernel = \/\* @__PURE__ \*\/ new \(NeoContainer\w*\.__neoInstalled \?\?= __neoSharedInstallAsyncDispose\(NeoContainer/);
  });

  it('emits a NeoContainer class for the child (container)', () => {
    const transform = makeTransform();
    const result = transform(SAME_FILE_CODE, FILE) ?? SAME_FILE_CODE;
    // Both containers must be present with NeoContainer classes
    const containerClassMatches = (result.match(/class NeoContainer\w*/g) ?? []);
    expect(containerClassMatches.length).toBeGreaterThanOrEqual(2);
  });

  it('gives the two same-file container classes distinct names (regression: duplicate-declaration SyntaxError)', () => {
    // Two defineBuilderConfig() calls sharing a module scope used to each emit an
    // identically-named `class NeoContainer` / `class NeoServiceNotFoundError`,
    // which is a SyntaxError (duplicate lexical declaration) once bundled — the
    // exact failure from the reported doc example (two containers in one file).
    const transform = makeTransform();
    const result = transform(SAME_FILE_CODE, FILE) ?? SAME_FILE_CODE;

    const containerClassNames = [...result.matchAll(/class (NeoContainer_\w+) \{/g)].map(m => m[1]);
    const errorClassNames = [...result.matchAll(/class (NeoServiceNotFoundError\w*) extends Error/g)].map(m => m[1]);

    expect(containerClassNames.length).toBe(2);
    expect(new Set(containerClassNames).size).toBe(2);
    expect(errorClassNames.length).toBe(2);
    expect(new Set(errorClassNames).size).toBe(2);

    // Decisive check: the emitted code must actually compile without a
    // duplicate-declaration error (the real-world failure mode was an esbuild
    // "already been declared" error at bundle time, not caught by string checks).
    const virtualFile = '/project/src/__generated_container.ts';
    const host = ts.createCompilerHost({});
    const originalGetSourceFile = host.getSourceFile;
    host.getSourceFile = (name, version) =>
      name === virtualFile ? ts.createSourceFile(name, result, version, true) : originalGetSourceFile(name, version);

    const program = ts.createProgram(
      [virtualFile],
      { noEmit: true, skipLibCheck: true, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
      host
    );
    const diagnostics = ts.getPreEmitDiagnostics(program).filter(d => d.file?.fileName === virtualFile);
    const redeclarations = diagnostics.filter(d =>
      ts.flattenDiagnosticMessageText(d.messageText, ' ').includes('Cannot redeclare')
    );
    expect(redeclarations).toHaveLength(0);
  }, TEST_TIMEOUT);

  it('regression: the exact doc example (two defineBuilderConfig calls in one file) compiles and wires correctly', () => {
    // Copied from the JSDoc example on Injection.scoped (packages/neosyringe/src/types.ts) —
    // the one documented usage of a parent/child useContainer pair. It used to fail with
    // "The symbol NeoServiceNotFoundError has already been declared" at the esbuild step.
    const DOC_EXAMPLE_CODE = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

      interface Logger { log(msg: string): string; }
      class ConsoleLogger implements Logger { log(msg: string) { return \`console:\${msg}\`; } }
      class ConsumerA {
        constructor(private readonly logger: Logger) {}
        run() { return this.logger.log('A'); }
      }

      export const parent = defineBuilderConfig({
        injections: [{ token: useInterface<Logger>(), provider: ConsoleLogger }],
      });

      export const child = defineBuilderConfig({
        useContainer: parent,
        injections: [{ token: ConsumerA }],
      });
    `;

    const transform = makeTransform();
    const result = transform(DOC_EXAMPLE_CODE, '/project/src/doc-example.ts') ?? DOC_EXAMPLE_CODE;

    // Bug 1: same-scope class name collision
    const containerClassNames = [...result.matchAll(/class (NeoContainer_\w+) \{/g)].map(m => m[1]);
    expect(new Set(containerClassNames).size).toBe(2);

    // Bug 2: ConsumerA's Logger dependency must be wired to the parent, not undefined
    expect(result).not.toContain('new ConsumerA(undefined)');
    expect(result).toMatch(/const __neoArg0 = this\._neoCtorArg<ConstructorParameters<typeof ConsumerA>\[0\]>\("Logger_[a-f0-9]+"\); const __neoBuilt = new ConsumerA\(__neoArg0\)/);
  });

  it('buildEnd does not throw when a parent token is used at an injection site', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neo-parent-token-'));
    const tokensFile = path.join(dir, 'tokens.ts');
    const containerFile = path.join(dir, 'container.ts');
    const graphqlFile = path.join(dir, 'graphql.ts');
    writeFileSync(tokensFile, 'export interface IToken { verify(t: string): boolean; }\n');
    const containerCode = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      import { IToken } from './tokens';
      class JwtToken implements IToken { verify(t: string) { return true; } }
      export const sharedKernel = defineBuilderConfig({
        name: 'SharedKernel',
        injections: [{ token: useInterface<IToken>(), provider: JwtToken }],
      });
      export const container = defineBuilderConfig({ useContainer: sharedKernel });
    `;
    const graphqlCode = `
      import { useInterface } from '@djodjonx/neosyringe';
      import { IToken } from './tokens';
      const token = useInterface<IToken>();
    `;
    writeFileSync(containerFile, containerCode);
    writeFileSync(graphqlFile, graphqlCode);

    try {
      const { transform, buildEnd } = makeBuildEnd();
      transform(containerCode, containerFile);
      transform(graphqlCode, graphqlFile);
      expect(() => buildEnd()).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('buildEnd does not throw for an exported token that is never resolved', () => {
    const GRAPHQL_FILE = '/project/src/plugins/graphql.ts';
    const GRAPHQL_CODE = `
      import { useInterface } from '@djodjonx/neosyringe';
      interface IUnknown { x(): void; }
      const token = useInterface<IUnknown>();
    `;

    const { transform, buildEnd } = makeBuildEnd();
    transform(SAME_FILE_CODE, FILE);
    transform(GRAPHQL_CODE, GRAPHQL_FILE);
    expect(() => buildEnd()).not.toThrow();
  });
});
