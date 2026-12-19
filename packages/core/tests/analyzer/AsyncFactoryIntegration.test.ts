import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { Generator } from '../../src/generator/Generator';
import { analysisContext } from '../helpers/analysisContext';

const createProgram = (fileName: string, content: string) => {
  const host = ts.createCompilerHost({});
  const orig = host.getSourceFile.bind(host);
  host.getSourceFile = (n, l) => n === fileName ? ts.createSourceFile(fileName, content, l) : orig(n, l);
  return ts.createProgram([fileName], {}, host);
};

describe('Async factories — Analyzer to Generator integration', () => {
  it('should generate initialize() for async factory', () => {
    const program = createProgram('container.ts', `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(c: any) { return c; }
      function useInterface<T>(): any { return null; }

      interface IDatabase { query(sql: string): any; }
      class UserService { constructor(private db: IDatabase) {} }

      export const container = defineBuilderConfig({
        injections: [
          {
            token: useInterface<IDatabase>(),
            dependencies: [], provider: async () => {
              const pool = { query: (sql: string) => [] };
              return pool;
            },
            useFactory: true
          },
          { token: UserService }
        ]
      });
    `);

    const graph = new Analyzer(program, analysisContext()).extract();
    expect(graph.errors ?? []).toHaveLength(0);

    const dbNode = [...graph.nodes.values()].find(n => n.service.tokenId.includes('IDatabase'));
    expect(dbNode!.service.isAsync).toBe(true);

    const userNode = [...graph.nodes.values()].find(n => n.service.tokenId.includes('UserService'));
    expect(userNode!.service.isAsync).toBeFalsy();

    const code = new Generator(graph, { directSymbolNames: true }).generate();

    expect(code).toMatch(/public initialize\(options\?: \{ readonly signal\?: \w+Signal \}\): Promise<void>/);
    expect(code).toContain('await this.create_');
    expect(code).toContain('IDatabase');
    expect(code).toContain('this._guardPublic()');
    expect(code).toContain('NEO_NOT_INITIALIZED');

    // UserService is NOT pre-created in initialize()
    const initSection = code.split('async initialize()')[1]?.split('public resolve')[0] ?? '';
    expect(initSection).not.toContain('UserService');
  });

  it('should generate a cascading initialize() when a sync child uses a useContainer parent with async factories', () => {
    const program = createProgram('container.ts', `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(c: any) { return c; }
      function useInterface<T>(): any { return null; }

      interface IDatabase { query(sql: string): any; }

      const sharedKernel = defineBuilderConfig({
        injections: [
          {
            token: useInterface<IDatabase>(),
            dependencies: [], provider: async () => ({ query: (sql: string) => [] }),
            useFactory: true
          }
        ]
      });

      class UserService {
        constructor(private db: IDatabase) {}
      }

      export const app = defineBuilderConfig({
        useContainer: sharedKernel,
        injections: [
          { token: UserService }
        ]
      });
    `);

    const graph = new Analyzer(program, analysisContext()).extract();
    expect(graph.errors ?? []).toHaveLength(0);
    expect(graph.parentHasAsyncInitialize).toBe(true);

    const code = new Generator(graph, { directSymbolNames: true }).generate();

    // This container has NO async factories of its own — the only reason it
    // needs initialize() at all is to cascade into the async parent.
    expect(code).toMatch(/public initialize\(options\?: \{ readonly signal\?: \w+Signal \}\): Promise<void>/);
    expect(code).toContain(`if (this.legacy) { for (const c of this.legacy) { if (typeof c?.initialize === 'function') { await c.initialize(); } } }`);
    expect(code).toContain('this._guardPublic()');
    expect(code).toContain('NEO_NOT_INITIALIZED');
  });

  it('should NOT generate initialize() for all-sync container', () => {
    const program = createProgram('container.ts', `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(c: any) { return c; }
      function useInterface<T>(): any { return null; }

      interface ILogger { log(msg: string): void; }
      class ConsoleLogger { log(msg: string) { console.log(msg); } }

      export const container = defineBuilderConfig({
        injections: [
          { token: useInterface<ILogger>(), provider: ConsoleLogger }
        ]
      });
    `);

    const graph = new Analyzer(program, analysisContext()).extract();
    const code = new Generator(graph, { directSymbolNames: true }).generate();

    expect(code).not.toContain('async initialize()');
    expect(code).not.toContain('_initialized');
    expect(code).not.toContain('_state');
  });

  it('should emit error for async factory with transient lifecycle', () => {
    const program = createProgram('container.ts', `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(c: any) { return c; }
      function useInterface<T>(): any { return null; }

      interface IDatabase { query(sql: string): any; }

      export const container = defineBuilderConfig({
        injections: [
          {
            token: useInterface<IDatabase>(),
            dependencies: [], provider: async () => ({ query: (sql: string) => [] }),
            useFactory: true,
            lifecycle: 'transient'
          }
        ]
      });
    `);

    const graph = new Analyzer(program, analysisContext()).extract();
    expect(graph.errors!.length).toBeGreaterThan(0);
    expect(graph.errors![0].message).toContain('transient');
    expect(graph.errors![0].message).toContain('Async');
  });

  it('should not re-arm initialize from destroy', () => {
    const program = createProgram('container.ts', `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(c: any) { return c; }
      function useInterface<T>(): any { return null; }

      interface IDatabase { query(sql: string): any; }

      export const container = defineBuilderConfig({
        injections: [
          {
            token: useInterface<IDatabase>(),
            dependencies: [], provider: async () => ({ query: (sql: string) => [] }),
            useFactory: true
          }
        ]
      });
    `);

    const graph = new Analyzer(program, analysisContext()).extract();
    const code = new Generator(graph, { directSymbolNames: true }).generate();

    expect(code).toContain('destroy()');
    expect(code).not.toContain('_initialized');
    const destroySection = code.split('public destroy()')[1]?.split('private _close')[0] ?? '';
    expect(destroySection).toContain("this._state = 'destroyed'");
  });
});
