import { describe, it, expect } from 'vitest';
import { GraphValidator } from '../../src/generator/GraphValidator';
import { DependencyGraph, DependencyNode, ServiceDefinition, SourceOrigin, TokenId } from '../../src/analyzer/types';
import * as ts from 'typescript';

// Helper to create a mock node without needing real TS symbols
function createMockNode(id: TokenId, dependencies: TokenId[]): DependencyNode {
  return {
    service: {
      tokenId: id,
      type: 'autowire',
      lifecycle: 'singleton',
    } as ServiceDefinition,
    dependencies,
  };
}

describe('GraphValidator', () => {
  const validator = new GraphValidator();

  it('should pass for a simple linear graph (A -> B)', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['A', createMockNode('A', ['B'])],
        ['B', createMockNode('B', [])],
      ]),
      roots: ['A'],
    };

    expect(() => validator.validate(graph)).not.toThrow();
  });

  it('should pass for a diamond dependency (A -> B, A -> C, B -> D, C -> D)', () => {
    // Valid graph:
    //   A
    //  / \
    // B   C
    //  \ /
    //   D
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['A', createMockNode('A', ['B', 'C'])],
        ['B', createMockNode('B', ['D'])],
        ['C', createMockNode('C', ['D'])],
        ['D', createMockNode('D', [])],
      ]),
      roots: ['A'],
    };

    expect(() => validator.validate(graph)).not.toThrow();
  });

  it('should detect a direct self-cycle (A -> A)', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['A', createMockNode('A', ['A'])],
      ]),
      roots: ['A'],
    };

    const result = validator.validateAll(graph);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.type === 'cycle' && e.message.includes('A -> A'))).toBe(true);
  });

  it('should detect a simple cycle (A -> B -> A)', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['A', createMockNode('A', ['B'])],
        ['B', createMockNode('B', ['A'])],
      ]),
      roots: ['A'],
    };

    const result = validator.validateAll(graph);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.type === 'cycle' && e.message.includes('A -> B -> A'))).toBe(true);
  });

  it('should detect a long cycle (A -> B -> C -> A)', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['A', createMockNode('A', ['B'])],
        ['B', createMockNode('B', ['C'])],
        ['C', createMockNode('C', ['A'])],
      ]),
      roots: ['A'],
    };

    const result = validator.validateAll(graph);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.type === 'cycle' && e.message.includes('A -> B -> C -> A'))).toBe(true);
  });

  it('should pass for disconnected components', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map([
        ['A', createMockNode('A', [])],
        ['B', createMockNode('B', [])],
      ]),
      roots: ['A', 'B'],
    };

    expect(() => validator.validate(graph)).not.toThrow();
  });

  it('should NOT report missing when dep is satisfied by a multi-node (legacy path)', () => {
    const graph: DependencyGraph = {
      containerId: 'Test',
      nodes: new Map([
        ['PluginManager', {
          service: {
            tokenId: 'PluginManager',
            type: 'autowire',
            lifecycle: 'singleton',
            dependencyEdges: [
              { tokenId: 'IPlugin_abc', paramIndex: 0, paramName: 'plugin', optional: false, multi: true, origin: 'declared' },
              { tokenId: 'IRepository_xyz', paramIndex: 1, paramName: 'repo', optional: false, multi: false, origin: 'declared' },
            ],
          } as any,
          dependencies: ['IPlugin_abc', 'IRepository_xyz'],
        }],
      ]),
      roots: [],
      multiNodes: new Map([
        ['IPlugin_abc', [
          { service: { tokenId: 'IPlugin_abc', type: 'explicit', lifecycle: 'singleton' } as any, dependencies: [] },
        ]],
      ]),
    };

    const result = validator.validateAll(graph);

    const missingErrors = result.errors.filter(e => e.type === 'missing');
    expect(missingErrors).toHaveLength(1);
    expect(missingErrors[0].dependencyId).toBe('IRepository_xyz');
    // A required parameter of a multi-only token is no longer "provided": it is its own error.
    const multiErrors = result.errors.filter(e => (e.code as string | undefined) === 'NEO_MULTI_REQUIRES_RESOLVE_ALL');
    expect(multiErrors).toHaveLength(1);
    expect(multiErrors[0].dependencyId).toBe('IPlugin_abc');
  });
});

describe('GraphValidator, a required parameter of a multi-only token', () => {
  const validator = new GraphValidator();

  const TEXT = '({ token: One })';

  function originOf(node: ts.Node, sourceFile: ts.SourceFile): SourceOrigin {
    const start = node.getStart(sourceFile);
    return { file: sourceFile.fileName, start, length: node.getEnd() - start };
  }

  /** One registration `({ token: One })` parsed for real: where it sits and where its `token` property sits, as plain data. */
  function registration(): { registrationOrigin: SourceOrigin; tokenPropertyOrigin: SourceOrigin } {
    const sourceFile = ts.createSourceFile('container.ts', TEXT, ts.ScriptTarget.Latest, true);
    const statement = sourceFile.statements[0] as ts.ExpressionStatement;
    const parenthesized = statement.expression as ts.ParenthesizedExpression;
    const node = parenthesized.expression as ts.ObjectLiteralExpression;
    return { registrationOrigin: originOf(node, sourceFile), tokenPropertyOrigin: originOf(node.properties[0], sourceFile) };
  }

  function consumer(
    params: Array<{ name: string; optional?: boolean }>,
    origins: ReturnType<typeof registration>,
  ): DependencyNode {
    return {
      service: {
        tokenId: 'One_abc123',
        ...origins,
        type: 'autowire',
        lifecycle: 'singleton',
        dependencyEdges: params.map((param, paramIndex) => ({
          tokenId: 'IPlugin_abc123',
          paramIndex,
          paramName: param.name,
          optional: param.optional === true,
          multi: true,
          origin: 'declared',
        })),
      } as unknown as ServiceDefinition,
      dependencies: params.map(() => 'IPlugin_abc123'),
      ...(params.some((param) => param.optional)
        ? { optionalDependencies: new Set<TokenId>(params.some((param) => param.optional) ? ['IPlugin_abc123'] : []) }
        : {}),
    };
  }

  function contribution(origins: ReturnType<typeof registration>): DependencyNode {
    return {
      service: { tokenId: 'IPlugin_abc123', ...origins, type: 'autowire', lifecycle: 'singleton' } as unknown as ServiceDefinition,
      dependencies: [],
    };
  }

  function graphWith(contributions: number, params: Array<{ name: string; optional?: boolean }>): DependencyGraph {
    const origins = registration();
    const multi = new Map<TokenId, DependencyNode[]>();
    if (contributions > 0) {
      multi.set('IPlugin_abc123', Array.from({ length: contributions }, () => contribution(origins)));
    }
    return {
      containerId: 'Test',
      nodes: new Map([['One_abc123', consumer(params, origins)]]),
      roots: [],
      multiNodes: multi,
    };
  }

  it('a required param of a multi-only token is one NEO_MULTI_REQUIRES_RESOLVE_ALL naming One, p and IPlugin', () => {
    // Zero contribution: nothing registers the token, the plain missing provider (control).
    const none = validator.validateAll(graphWith(0, [{ name: 'p' }]));
    expect(none.errors.map((error) => error.code)).toEqual(['NEO_MISSING_PROVIDER']);

    // One and two contributions give the same single error.
    for (const contributions of [1, 2]) {
      const result = validator.validateAll(graphWith(contributions, [{ name: 'p' }]));
      expect(result.errors.map((error) => error.code)).toEqual(['NEO_MULTI_REQUIRES_RESOLVE_ALL']);
      const [error] = result.errors;
      expect(error.type).toBe('unsupported');
      expect((error as { reason?: string }).reason).toBe('multi-only-parameter');
      expect(error.message).toContain("'One'");
      expect(error.message).toContain("'p'");
      expect(error.message).toContain("'IPlugin'");
      expect(error.message).toContain('resolveAll');
      expect(error.message).toContain('single provider');
      expect(error.tokenId).toBe('One_abc123');
      expect(error.dependencyId).toBe('IPlugin_abc123');
      expect(error.origin).toEqual({ file: 'container.ts', start: TEXT.indexOf('token: One'), length: 'token: One'.length });
    }

    // Two such parameters: two errors, one per parameter, at the same position.
    const two = validator.validateAll(graphWith(2, [{ name: 'p' }, { name: 'q' }]));
    expect(two.errors).toHaveLength(2);
    expect(two.errors[0].message).toContain("'p'");
    expect(two.errors[1].message).toContain("'q'");
    expect(two.errors[1].origin).toEqual(two.errors[0].origin);

    // An optional parameter keeps its `undefined`: no error.
    const optional = validator.validateAll(graphWith(2, [{ name: 'p', optional: true }]));
    expect(optional.errors).toEqual([]);
  });

  it('a factory that lists the multi token, or reads it with { all }, is not refused (kept out)', () => {
    const origins = registration();
    const factoryOne: DependencyNode = {
      service: {
        tokenId: 'One_abc123',
        ...origins,
        type: 'factory',
        lifecycle: 'singleton',
        // A required edge on the multi token: only the type of the registration keeps a factory out.
        dependencyEdges: [{ tokenId: 'IPlugin_abc123', paramIndex: 0, paramName: 'plugin', optional: false, multi: true, origin: 'declared' }],
      } as unknown as ServiceDefinition,
      dependencies: ['IPlugin_abc123'],
    };
    const result = validator.validateAll({
      containerId: 'Test',
      nodes: new Map([['One_abc123', factoryOne]]),
      roots: [],
      multiNodes: new Map([['IPlugin_abc123', [contribution(origins)]]]),
    });
    expect(result.errors).toEqual([]);
  });
});
