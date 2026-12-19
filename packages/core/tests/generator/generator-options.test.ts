import { describe, expect, it } from 'vitest';
import { Generator } from '../../src/generator/index';
import type { DependencyGraph, DependencyNode, ServiceDefinition } from '../../src/model/graph';
import { classRef } from '../helpers/classReference';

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
    const code = new Generator(graph(), { outputDir: '/src', debugHelpers: false }).generate();
    expect(code).toContain('Debug data stripped at build time');
    expect(code).not.toContain('"ILogger"');
    expect(code).not.toContain('NODE_ENV');
    // The default keeps the debug data: the field is what changes the text.
    const withDebug = new Generator(graph(), { outputDir: '/src' }).generate();
    expect(withDebug).toContain('["ILogger","UserService"]');
    // A bare boolean in second place does not compile. The directive fails `pnpm typecheck` (TS2578) if the call ever compiles.
    // @ts-expect-error the second argument is an options object, not a flag
    new Generator(graph(), false);
  });
});
