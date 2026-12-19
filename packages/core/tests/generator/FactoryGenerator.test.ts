import { classRef } from '../helpers/classReference';
import { describe, it, expect } from 'vitest';
import { Generator } from '../../src/generator/Generator';
import { DependencyGraph, DependencyNode } from '../../src/analyzer/types';

describe('Generator - Factory Support', () => {
  const createMockSymbol = (name: string) => classRef(name, '/mock/path.ts');

  it('should generate code for factory provider', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map<string, DependencyNode>([
        ['IConfig', {
          service: {
            tokenId: 'IConfig',
            type: 'factory',
            lifecycle: 'singleton',
            isInterfaceToken: true,
            
            factorySource: '(container) => ({ apiUrl: "http://example.com" })'
          },
          dependencies: []
        }]
      ]),
      roots: ['IConfig']
    };

    const generator = new Generator(graph, { directSymbolNames: false, debugHelpers: true, testOverrides: false, emitter: 'reference' });
    const code = generator.generate();

    // Should contain the factory wrapper
    expect(code).toContain('private create_IConfig(): unknown');
    expect(code).toContain('const userFactory: (context:');
    expect(code).toContain('apiUrl');
    expect(code).toContain('const __neoResult = userFactory(__neoContext)');
    expect(code).not.toContain('userFactory(this)');

    // Should resolve with string token for interface
    expect(code).toContain('token === "IConfig"');
  });

  it('should generate singleton logic for factory', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map<string, DependencyNode>([
        ['IDatabase', {
          service: {
            tokenId: 'IDatabase',
            type: 'factory',
            lifecycle: 'singleton',
            isInterfaceToken: true,
            
            factorySource: '() => ({ query: () => [] })'
          },
          dependencies: []
        }]
      ]),
      roots: ['IDatabase']
    };

    const generator = new Generator(graph);
    const code = generator.generate();

    // Should have singleton check
    expect(code).toContain('this.instances.has("IDatabase")');
    expect(code).toContain('this.instances.set("IDatabase"');
    expect(code).toContain('this.instances.get("IDatabase")');
  });

  it('should generate transient logic for factory', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map<string, DependencyNode>([
        ['IRequest', {
          service: {
            tokenId: 'IRequest',
            type: 'factory',
            lifecycle: 'transient',
            isInterfaceToken: true,
            
            factorySource: '() => ({ id: Math.random() })'
          },
          dependencies: []
        }]
      ]),
      roots: ['IRequest']
    };

    const generator = new Generator(graph);
    const code = generator.generate();

    // Transient should not use instances Map
    expect(code).toMatch(/private _get_IRequest\w*\(\): unknown \{\s*const __neoValue: unknown = this\.create_IRequest\(\);/);
    expect(code).not.toContain('this.instances.has("IRequest")');
  });

  it('should generate correct code for class (not factory)', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map<string, DependencyNode>([
        ['UserService', {
          service: {
            tokenId: 'UserService',
            implementationClass: createMockSymbol('UserService'),
            tokenClass: createMockSymbol('UserService'),
            type: 'autowire',
            lifecycle: 'singleton',
            
          },
          dependencies: []
        }]
      ]),
      roots: ['UserService']
    };

    const generator = new Generator(graph);
    const code = generator.generate();

    // Should use new keyword for class
    expect(code).toContain('new Import_0.UserService()');
  });

  it('should mix factories and classes in same container', () => {
    const graph: DependencyGraph = {
      containerId: "TestContainer", nodes: new Map<string, DependencyNode>([
        ['IConfig', {
          service: {
            tokenId: 'IConfig',
            type: 'factory',
            lifecycle: 'singleton',
            isInterfaceToken: true,
            
            factorySource: '() => ({ env: "prod" })'
          },
          dependencies: []
        }],
        ['AppService', {
          service: {
            tokenId: 'AppService',
            implementationClass: createMockSymbol('AppService'),
            tokenClass: createMockSymbol('AppService'),
            type: 'autowire',
            lifecycle: 'singleton',
            
          },
          dependencies: ['IConfig']
        }]
      ]),
      roots: ['AppService']
    };

const generator = new Generator(graph, { directSymbolNames: false, debugHelpers: true, testOverrides: false, emitter: 'reference' });
    const code = generator.generate();

    // Should have factory for IConfig
    expect(code).toContain('private create_IConfig');
    expect(code).toContain('const userFactory: (context:');

    // Should have class instantiation for AppService
    expect(code).toContain('private create_AppService');
    expect(code).toContain('new Import_0.AppService');

    // AppService should resolve IConfig dependency
    expect(code).toContain('this.resolve("IConfig")');
  });
});

