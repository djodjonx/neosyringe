import { describe, it, expect } from 'vitest';
import { Generator } from '../../src/generator/Generator';
import { CELLS, thrown, use, withEnv } from '../helpers/e18-build';
import { DependencyGraph, DependencyNode, ServiceDefinition, TokenId } from '../../src/analyzer/types';
import * as ts from 'typescript';

// Helper to create a mock symbol
function createMockSymbol(name: string, filePath: string): ts.Symbol {
  return {
    getName: () => name,
    declarations: [
      {
        getSourceFile: () => ({ fileName: filePath }),
      },
    ],
  } as unknown as ts.Symbol;
}

// Helper to create a mock node
function createMockNode(id: TokenId, dependencies: TokenId[], implName: string, filePath: string, lifecycle: 'singleton' | 'transient' = 'singleton'): DependencyNode {
  return {
    service: {
      tokenId: id,
      implementationSymbol: createMockSymbol(implName, filePath),
      registrationNode: {} as ts.Node,
      type: 'explicit',
      lifecycle: lifecycle,
    } as ServiceDefinition,
    dependencies,
  };
}

describe('Generator', () => {
  it('should generate factories and container class', () => {
    // Graph: Service -> Logger
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['ILogger', createMockNode('ILogger', [], 'ConsoleLogger', '/src/logger.ts')],
        ['UserService', createMockNode('UserService', ['ILogger'], 'UserService', '/src/user.ts')],
      ]),
      roots: ['UserService'],
    };

    const generator = new Generator(graph, false, '/src', true, false, 'reference');
    const code = generator.generate();

    // Verify Imports — paths are relative to outputDir ('/src')
    expect(code).toContain(`import * as Import_0 from './logger.ts';`);
    expect(code).toContain(`import * as Import_1 from './user.ts';`);

    // Verify Factory Functions
    // C depends on nothing -> new Import_0.ConsoleLogger()
    expect(code).toContain('private create_ILogger(): InstanceType<typeof Import_0.ConsoleLogger> {');
    expect(code).toContain('return new Import_0.ConsoleLogger();');

    // B depends on C -> new Import_1.UserService(this.resolve(Import_0.ConsoleLogger))
    expect(code).toContain('private create_UserService(): InstanceType<typeof Import_1.UserService> {');
    expect(code).toContain('return new Import_1.UserService(this.resolve(Import_0.ConsoleLogger));');

    // Verify Container Class
    // S5a installs asyncDispose from the pure new, so the class does not extend a base.
    expect(code).toContain('class NeoContainer {');
    expect(code).toContain('function NeoContainerInstallAsyncDispose');
    expect(code).not.toContain('export class NeoContainer ');
    expect(code).toContain('constructor(');
    expect(code).toContain('private name: string = \'NeoContainer\'');
    expect(code).toContain('throw new NeoServiceNotFoundError(`[${this.name}] Service not found');
  });

  it('exposes _dependencyGraph with per-token dependency edges (not just a flat token list)', () => {
    const graph: DependencyGraph = {
      containerId: 'TestContainer',
      nodes: new Map([
        ['ILogger', createMockNode('ILogger', [], 'ConsoleLogger', '/src/logger.ts')],
        ['UserService', createMockNode('UserService', ['ILogger'], 'UserService', '/src/user.ts')],
      ]),
      roots: ['UserService'],
    };

    const code = new Generator(graph, false, '/src').generate();

    expect(code).toContain('public get _dependencyGraph() {');
    expect(code).toContain(JSON.stringify([
      { token: 'ILogger', dependencies: [] },
      { token: 'UserService', dependencies: ['ILogger'] },
    ]));
    // _graph itself keeps its existing flat-list shape (no breaking change).
    expect(code).toContain(JSON.stringify(['ILogger', 'UserService']));
  });

  it('emitDebugHelpers=false strips the embedded data at build time (not just a runtime check)', () => {
    // Regression test: the previous approach only guarded access at runtime
    // (`if (NODE_ENV === 'production') return []`) — the literal token/edge
    // data was always written into the source, relying entirely on a
    // bundler's dead-code elimination to remove it. That doesn't help at all
    // for the no-bundler tsc/ts-patch path. With emitDebugHelpers=false, the
    // data must never appear in the output at all, while the getters
    // themselves still exist (so container._graph stays defined, not undefined).
    const graph: DependencyGraph = {
      containerId: 'TestContainer',
      nodes: new Map([
        ['ILogger', createMockNode('ILogger', [], 'ConsoleLogger', '/src/logger.ts')],
        ['UserService', createMockNode('UserService', ['ILogger'], 'UserService', '/src/user.ts')],
      ]),
      roots: ['UserService'],
    };

    const code = new Generator(graph, false, '/src', false).generate();

    expect(code).toContain('public get _graph() { return []; }');
    expect(code).toContain('public get _dependencyGraph() { return []; }');
    // The debug payload itself — the token-id/edge array literals that
    // `emitDebugHelpers: true` would embed — must not be present anywhere in
    // the output. (Token ids legitimately still appear elsewhere, e.g. in
    // factory method names — that's the actual wiring, not debug data.)
    expect(code).not.toContain('["ILogger","UserService"]');
    expect(code).not.toContain('"dependencies"');
  });

  it('should handle scopes correctly', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['Singleton', createMockNode('Singleton', [], 'S', '/src/s.ts', 'singleton')],
        ['Transient', createMockNode('Transient', [], 'T', '/src/t.ts', 'transient')],
      ]),
      roots: [],
    };

    const generator = new Generator(graph, false, undefined, true, false, 'reference');
    const code = generator.generate();

    // Singleton Logic: Check cache
    // if (token === Import_0.S) { if (!this.instances.has(Import_0.S)) ... }
    expect(code).toContain('if (!this.instances.has(Import_0.S))');

    // Transient Logic: Always call factory
    // if (token === Import_1.T) { return this.create_Transient(); }
    expect(code).toContain('return this.create_Transient();');
    expect(code).not.toContain('!this.instances.has(Import_1.T)');
  });

  it('should sanitize variable names for factories', () => {
      const graph: DependencyGraph = {
          containerId: "TestContainer", nodes: new Map([
              ['@scope/Package', createMockNode('@scope/Package', [], 'Pkg', '/src/pkg.ts')]
          ]),
          roots: []
      };

      const generator = new Generator(graph);
      const code = generator.generate();

      expect(code).toContain('private _get__scope_Package(): InstanceType<typeof Import_0.Pkg>');
      expect(code).not.toContain('create__scope_Package');
  });

  it('should respect export modifiers for container variable', () => {
    // Test 'export' modifier
    const graphExport: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['Service', createMockNode('Service', [], 'S', '/src/s.ts')]
      ]),
      roots: [],
      exportedVariableName: 'myContainer',
      variableExportModifier: 'export'
    };
    const codeExport = new Generator(graphExport).generate();
    expect(codeExport).toContain('export const myContainer = /* @__PURE__ */ new (NeoContainer');
    expect(codeExport).not.toContain('export default');

    // Test 'export default' modifier
    const graphDefault: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['Service', createMockNode('Service', [], 'S', '/src/s.ts')]
      ]),
      roots: [],
      exportedVariableName: 'container',
      variableExportModifier: 'export default'
    };
    const codeDefault = new Generator(graphDefault).generate();
    expect(codeDefault).toContain('const container = /* @__PURE__ */ new (NeoContainer');
    expect(codeDefault).toContain('export default container;');

    // Test 'none' modifier (no export)
    const graphNone: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['Service', createMockNode('Service', [], 'S', '/src/s.ts')]
      ]),
      roots: [],
      exportedVariableName: 'privateContainer',
      variableExportModifier: 'none'
    };
    const codeNone = new Generator(graphNone).generate();
    expect(codeNone).toContain('const privateContainer = /* @__PURE__ */ new (NeoContainer');
    expect(codeNone).not.toContain('export');

    // Test undefined (defaults to export for backward compatibility)
    const graphUndefined: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['Service', createMockNode('Service', [], 'S', '/src/s.ts')]
      ]),
      roots: [],
      exportedVariableName: 'legacyContainer'
    };
    const codeUndefined = new Generator(graphUndefined).generate();
    expect(codeUndefined).toContain('export const legacyContainer = /* @__PURE__ */ new (NeoContainer');
  });

  it('should handle export default without variable name', () => {
    // When user writes: export default defineBuilderConfig({ ... })
    // We should generate: export default /* @__PURE__ */ new (NeoContainerInstallAsyncDispose(NeoContainer))(...)
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['Service', createMockNode('Service', [], 'S', '/src/s.ts')]
      ]),
      roots: [],
      variableExportModifier: 'export default'
      // Note: no exportedVariableName
    };
    const code = new Generator(graph).generate();
    expect(code).toContain('export default /* @__PURE__ */ new (NeoContainer');
    expect(code).not.toContain('const container =');
  });

  describe('on(\'resolve\', ...) notifies on every successful resolve path', () => {
    // The runtime execution tests (OnResolve.test.ts) cover the override and
    // local-resolve paths end-to-end; this checks the third path — delegation
    // to a parent/legacy container — since exercising that one for real would
    // need extracting the raw class to control constructor args, which isn't
    // worth the complexity given the notify-then-return shape is identical
    // (and independently proven) in all three branches.
    it('notifies before returning a legacy-delegated result', () => {
      // The loop exists only when the graph has a parent. This one names one.
      const graph: DependencyGraph = {
        containerId: 'Test',
        nodes: new Map([['Service', createMockNode('Service', [], 'S', '/src/s.ts')]]),
        roots: [],
        legacyContainers: ['parentContainer'],
      };
      const code = new Generator(graph).generate();

      expect(code).toContain('const legacyResult = legacyContainer.resolve(token);');
      expect(code).toMatch(/const legacyResult = legacyContainer\.resolve\(token\);\s*this\._neoBorrow\(legacyResult\);\s*this\.notifyResolve\(token, legacyResult\);\s*return legacyResult;/);
    });
  });

  describe('runtime error messages use formatToken(), not a raw interpolation', () => {
    // Regression test: `${token}` was interpolated directly into the thrown
    // NeoServiceNotFoundError message. For a class token this means the ENTIRE
    // stringified class source (all its methods) landed in the error message;
    // for an interface/string token it showed the raw hashed id
    // ("ILogger_a1b2c3d4") instead of a readable name.
    it('routes the thrown token through the static formatToken() helper', () => {
      const graph: DependencyGraph = {
        containerId: 'Test',
        nodes: new Map([['Service', createMockNode('Service', [], 'S', '/src/s.ts')]]),
        roots: [],
      };
      const code = new Generator(graph).generate();

      expect(code).toContain('throw new NeoServiceNotFoundError(`[${this.name}] Service not found or token not registered: ${NeoContainer.formatToken(token)}`);');
      expect(code).toContain('private static formatToken(token: unknown): string {');
      // Class tokens: use the declared name, not the whole stringified class body.
      expect(code).toContain(`if (typeof token === 'function') return token.name || '(anonymous)';`);
      // String tokens: drop a trailing _<hex> content-hash suffix.
      expect(code).toContain(`return token.replace(/_[a-f0-9]{6,12}$/i, '');`);
    });

    it('formatToken prints (anonymous) for a nameless function', async () => {
      const arrow = ((): (() => string) => () => {
        const secret = 'a long function body';
        return secret;
      })();
      const anon = ((): new () => { secret(): string } => class { secret(): string { const secret = 'a long class body'; return secret; } })();
      const cells = CELLS.filter((cell) => cell.mode === 'open' && cell.timing === 'sync');
      for (const cell of cells) {
        await withEnv(cell, {}, (env) => {
          const scope = env.scope();
          const arrowFailure = thrown(() => use(scope, 'resolve', arrow));
          expect(arrowFailure.message.endsWith('(anonymous)'), cell.emitter).toBe(true);
          expect(arrowFailure.message, cell.emitter).not.toContain('a long function body');
          const classFailure = thrown(() => use(scope, 'resolve', anon));
          expect(classFailure.message.endsWith('(anonymous)'), cell.emitter).toBe(true);
          expect(classFailure.message, cell.emitter).not.toContain('a long class body');
        });
      }
    });
  });

  describe('initialize() cascades into a useContainer parent/legacy chain', () => {
    // Regression test: a child container with no async factories of its own,
    // but whose useContainer parent has them, never got an initialize() method
    // at all — nothing cascaded the parent's async setup, leaving the caller to
    // discover and manually sequence `await parent.initialize()` themselves.
    it('generates initialize() purely to cascade when parentHasAsyncInitialize is set, even with zero local async factories', () => {
      const graph: DependencyGraph = {
        containerId: 'Test',
        nodes: new Map([['Service', createMockNode('Service', [], 'S', '/src/s.ts')]]),
        roots: [],
        parentHasAsyncInitialize: true,
      };
      const code = new Generator(graph).generate();

      expect(code).toMatch(/public initialize\(options\?: \{ readonly signal\?: \w+Signal \}\): Promise<void>/);
      expect(code).toContain(`if (this.legacy) { for (const c of this.legacy) { if (typeof c?.initialize === 'function') { await c.initialize(); } } }`);
      // The resolve() guard must also activate, or resolve() could run before
      // this container's own (cascade-only) initialize() completes.
      expect(code).toContain('this._guardPublic()');
      expect(code).toContain('NEO_NOT_INITIALIZED');
    });

    it('does not generate initialize() when neither this container nor its parent has async factories', () => {
      const graph: DependencyGraph = {
        containerId: 'Test',
        nodes: new Map([['Service', createMockNode('Service', [], 'S', '/src/s.ts')]]),
        roots: [],
      };
      const code = new Generator(graph).generate();

      expect(code).not.toContain('public async initialize(');
      expect(code).not.toContain('if (!this._initialized)');
      expect(code).not.toContain('_state');
    });
  });

  describe('useDirectSymbolNames=true: per-call-site class name uniqueness', () => {
    // Regression test: two defineBuilderConfig() calls inlined into the same
    // module scope (e.g. a parent and a child container in one file) each used
    // to emit an identically-named `class NeoContainer` / `class
    // NeoServiceNotFoundError`, which is a SyntaxError (duplicate lexical
    // declaration) once both land in the same scope.
    function makeGraph(sourceFileName: string, defineBuilderConfigStart: number): DependencyGraph {
      return {
        containerId: 'TestContainer',
        nodes: new Map([
          ['Service', createMockNode('Service', [], 'S', '/src/s.ts')]
        ]),
        roots: [],
        sourceFileName,
        defineBuilderConfigStart,
      };
    }

    it('gives two call sites in the same file distinct class names', () => {
      const codeA = new Generator(makeGraph('/src/container.ts', 100), true).generate();
      const codeB = new Generator(makeGraph('/src/container.ts', 250), true).generate();

      const classNameA = codeA.match(/class (NeoContainer\w*) \{/)?.[1];
      const classNameB = codeB.match(/class (NeoContainer\w*) \{/)?.[1];

      expect(classNameA).toBeDefined();
      expect(classNameB).toBeDefined();
      expect(classNameA).not.toBe(classNameB);

      const errNameA = codeA.match(/class (NeoServiceNotFoundError\w*) extends Error/)?.[1];
      const errNameB = codeB.match(/class (NeoServiceNotFoundError\w*) extends Error/)?.[1];
      expect(errNameA).not.toBe(errNameB);

      // Instantiation and class declaration must agree on the same name.
      const instantiationA = new Generator(makeGraph('/src/container.ts', 100), true).generateInstantiation();
      expect(instantiationA).toContain(`(${classNameA})`);
    });

    it('is deterministic for the same call site (stable across separate builds)', () => {
      const codeA1 = new Generator(makeGraph('/src/container.ts', 100), true).generate();
      const codeA2 = new Generator(makeGraph('/src/container.ts', 100), true).generate();
      expect(codeA1).toBe(codeA2);
    });

    it('does not suffix class names in useDirectSymbolNames=false (separate-file) mode', () => {
      const graph = makeGraph('/src/container.ts', 100);
      const code = new Generator(graph, false, '/src').generate();
      // S5a installs asyncDispose from the pure new, so the class does not extend a base.
      expect(code).toContain('class NeoContainer {');
      expect(code).toContain('function NeoContainerInstallAsyncDispose');
    });
  });

  describe('default export class', () => {
    // Creates a symbol whose getName() returns 'default' but whose declaration
    // is a ClassDeclaration with name.text = className. This matches what
    // TypeScript produces for: export default class AuthService {}
    // (the 'default' export symbol has name "default", not the class name).
    function createDefaultExportSymbol(className: string, fileName = '/src/auth.ts'): ts.Symbol {
      const classDecl = {
        kind: ts.SyntaxKind.ClassDeclaration,
        name: { text: className },
        getSourceFile: () => ({ fileName }),
      };
      return {
        getName: () => 'default',
        declarations: [classDecl],
      } as unknown as ts.Symbol;
    }

    function makeDefaultExportGraph(
      depName: string,
      depSymbolName: string,
      implLocalName?: string
    ): DependencyGraph {
      const implSymbol = createDefaultExportSymbol('AuthService');
      return {
        containerId: 'Test',
        nodes: new Map([
          ['IAuth', {
            service: {
              tokenId: 'IAuth',
              implementationSymbol: implSymbol,
              registrationNode: {} as ts.Node,
              type: 'explicit',
              lifecycle: 'singleton',
              implementationLocalName: implLocalName,
            } as ServiceDefinition,
            dependencies: [depName],
          }],
          [depName, createMockNode(depName, [], depSymbolName, '/src/dep.ts')],
        ]),
        roots: ['IAuth'],
      };
    }

    it('useDirectSymbolNames=true: uses __neo_Import_N.default for default exports', () => {
      // Prefixed alias avoids collision with existing user identifiers (code is injected inline).
      // Extension-stripped path avoids duplicate module specifiers vs. the user's own import.
      const graph = makeDefaultExportGraph('IRepo', 'Repo', 'Auth');
      const code = new Generator(graph, true).generate();

      expect(code).not.toContain('new default(');
      expect(code).not.toContain('new AuthService(');
      expect(code).not.toContain('new Auth(');
      expect(code).not.toContain('import * as Import_'); // CLI-style prefix not used in inline mode
      expect(code).toContain('import * as __neo_Import_');
      expect(code).toContain('__neo_Import_');
      expect(code).toContain('.default');
    });

    it('useDirectSymbolNames=true: falls back to class declaration name when no local name', () => {
      // When implementationLocalName is absent (e.g. class name === import alias),
      // fall back to the class declaration name from the symbol.
      const graph = makeDefaultExportGraph('IRepo', 'Repo', undefined);
      const code = new Generator(graph, true).generate();

      expect(code).not.toContain('new default(');
      // Falls back to decl.name.text = "AuthService"
      expect(code).toContain('new AuthService(');
    });

    it('useDirectSymbolNames=false: generates valid Import_N.default accessor', () => {
      const graph = makeDefaultExportGraph('IRepo', 'Repo', 'Auth');
      const code = new Generator(graph, false, '/src').generate();

      // namespace import path: new Import_N.default() is valid JS (property access, not identifier)
      expect(code).toContain('Import_');
      expect(code).not.toContain('new default(');
    });

    it('anonymous default export: falls back gracefully', () => {
      // export default class {} — no class name
      const anonymousSymbol = {
        getName: () => 'default',
        declarations: [{
          kind: ts.SyntaxKind.ClassDeclaration,
          name: undefined,
          getSourceFile: () => ({ fileName: '/src/anon.ts' }),
        }],
      } as unknown as ts.Symbol;

      const graph: DependencyGraph = {
        containerId: 'Test',
        nodes: new Map([
          ['IAnon', {
            service: {
              tokenId: 'IAnon',
              implementationSymbol: anonymousSymbol,
              registrationNode: {} as ts.Node,
              type: 'explicit',
              lifecycle: 'singleton',
            } as ServiceDefinition,
            dependencies: [],
          }],
        ]),
        roots: ['IAnon'],
      };

      // Should not throw — anonymous default exports are an edge case
      expect(() => new Generator(graph, true).generate()).not.toThrow();
    });

    it('tokenLocalName: used for this.resolve() when token is a default export', () => {
      // Scenario: { token: Auth } autowire where Auth is `import Auth from './AuthService'`
      // The token key in this.resolve() must use "Auth", not "AuthService" or "default".
      const authSymbol = createDefaultExportSymbol('AuthService');
      const graph: DependencyGraph = {
        containerId: 'Test',
        nodes: new Map([
          ['AuthService', {
            service: {
              tokenId: 'AuthService',
              implementationSymbol: authSymbol,
              tokenSymbol: authSymbol,
              registrationNode: {} as ts.Node,
              type: 'autowire',
              lifecycle: 'singleton',
              implementationLocalName: 'Auth',
              tokenLocalName: 'Auth',
            } as ServiceDefinition,
            dependencies: [],
          }],
        ]),
        roots: ['AuthService'],
      };

      const code = new Generator(graph, true).generate();

      expect(code).not.toContain('new default(');
      expect(code).not.toContain('import * as Import_'); // CLI prefix not used inline
      // Namespace import with prefixed alias used for both factory and token comparison
      expect(code).toContain('import * as __neo_Import_');
      expect(code).toContain('.default');
    });
  });
});
