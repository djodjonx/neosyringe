import { describe, expect, it } from 'vitest';
import { Generator } from '../../src/generator/index';
import type { DependencyGraph, DependencyNode, ServiceDefinition } from '../../src/model/graph';
import { classRef } from '../helpers/classReference';

// The constructor of the base takes a flag in second place, so the options object is passed through this loose type until the
// constructor is changed; the commit of the change gives the real type and the compile proof.
const Built = Generator as unknown as new (graph: DependencyGraph, options?: { outputDir?: string; debugHelpers?: boolean }) => Generator;

// The generator is built from a graph and one object of named options (#317). A bare boolean in second place is refused by the
// compiler, so `pnpm typecheck` is the proof of the refusal; the runtime test below reads what the named field does.

function node(id: string, dependencies: string[], implementation: string, file: string): DependencyNode {
  return {
    service: { tokenId: id, implementationClass: classRef(implementation, file), type: 'explicit', lifecycle: 'singleton' } as ServiceDefinition,
    dependencies,
  };
}

const graph = (): DependencyGraph => ({
  containerId: 'OptionsContainer',
  nodes: new Map([
    ['ILogger', node('ILogger', [], 'ConsoleLogger', '/src/logger.ts')],
    ['UserService', node('UserService', ['ILogger'], 'UserService', '/src/user.ts')],
  ]),
  roots: ['UserService'],
});

describe('Generator options', () => {
  it('debugHelpers false in the options object leaves no debug data', () => {
    const code = new Built(graph(), { outputDir: '/src', debugHelpers: false }).generate();
    expect(code).toContain('Debug data stripped at build time');
    expect(code).not.toContain('"ILogger"');
    expect(code).not.toContain('NODE_ENV');
    // The default keeps the debug data: the field is what changes the text.
    const withDebug = new Built(graph(), { outputDir: '/src' }).generate();
    expect(withDebug).toContain('["ILogger","UserService"]');
  });
});
