import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { GraphValidator } from '../../src/generator/GraphValidator';
import { Generator } from '../../src/generator/Generator';
import { analysisContext } from '../helpers/analysisContext';

/**
 * Optional dependencies: a constructor parameter marked `?` or typed
 * `T | undefined` is exempt from the "Missing injection" validator when
 * nothing registers it — it resolves to `undefined` at runtime instead of
 * failing the build. No new Injection field needed: this reuses the
 * constructor's own TypeScript syntax rather than adding a DI-specific
 * annotation.
 */
describe('Optional dependencies (build path — Analyzer.extract()/GraphValidator)', () => {
  // The lib files are parsed once for the whole file: a program per test would parse them again each time.
  const libFiles = new Map<string, ts.SourceFile>();
  const createProgram = (fileName: string, fileContent: string) => {
    const compilerHost = ts.createCompilerHost({});
    const originalGetSourceFile = compilerHost.getSourceFile;
    compilerHost.getSourceFile = (name, languageVersion) => {
      if (name === fileName) return ts.createSourceFile(fileName, fileContent, languageVersion);
      const known = libFiles.get(name);
      if (known) return known;
      const parsed = originalGetSourceFile(name, languageVersion);
      if (parsed) libFiles.set(name, parsed);
      return parsed;
    };
    return ts.createProgram([fileName], {}, compilerHost);
  };

  it('does not flag an unregistered `?` constructor param as missing', () => {
    const fileName = 'optional-question.ts';
    const fileContent = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      function defineBuilderConfig(config: any) { return config; }
      interface ITelemetry { track(event: string): void; }
      class UserService {
        constructor(private telemetry?: ITelemetry) {}
      }
      export const container = defineBuilderConfig({
        injections: [{ token: UserService }]
      });
    `;
    const graph = new Analyzer(createProgram(fileName, fileContent), analysisContext()).extract();
    expect(() => new GraphValidator().validate(graph)).not.toThrow();

    const code = new Generator(graph, { directSymbolNames: true }).generate();
    expect(code).toContain('new UserService(undefined)');
  });

  it('does not flag an unregistered `T | undefined` constructor param as missing (under strictNullChecks)', () => {
    // Without strictNullChecks, TypeScript collapses `T | undefined` to `T` —
    // this union only survives as a real union under strict mode, which is
    // how virtually every real consumer project (and this repo itself) builds.
    const fileName = 'optional-union.ts';
    const fileContent = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      function defineBuilderConfig(config: any) { return config; }
      interface ITelemetry { track(event: string): void; }
      class UserService {
        constructor(private telemetry: ITelemetry | undefined) {}
      }
      export const container = defineBuilderConfig({
        injections: [{ token: UserService }]
      });
    `;
    const compilerHost = ts.createCompilerHost({ strictNullChecks: true });
    const originalGetSourceFile = compilerHost.getSourceFile;
    compilerHost.getSourceFile = (name, languageVersion) => {
      if (name === fileName) return ts.createSourceFile(fileName, fileContent, languageVersion);
      return originalGetSourceFile(name, languageVersion);
    };
    const program = ts.createProgram([fileName], { strictNullChecks: true }, compilerHost);

    const graph = new Analyzer(program, analysisContext()).extract();
    expect(() => new GraphValidator().validate(graph)).not.toThrow();
  });

  it('still flags a non-optional unregistered constructor param as missing', () => {
    const fileName = 'required.ts';
    const fileContent = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      function defineBuilderConfig(config: any) { return config; }
      interface ITelemetry { track(event: string): void; }
      class UserService {
        constructor(private telemetry: ITelemetry) {}
      }
      export const container = defineBuilderConfig({
        injections: [{ token: UserService }]
      });
    `;
    const graph = new Analyzer(createProgram(fileName, fileContent), analysisContext()).extract();
    expect(() => new GraphValidator().validate(graph)).toThrow(/Missing injection.*ITelemetry/);
  });

  it('still wires an optional dependency normally when it IS registered', () => {
    const fileName = 'optional-registered.ts';
    const fileContent = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(config: any) { return config; }
      function useInterface<T>(): any { return null; }
      interface ITelemetry { track(event: string): void; }
      class Telemetry implements ITelemetry { track(event: string) {} }
      class UserService {
        constructor(private telemetry?: ITelemetry) {}
      }
      export const container = defineBuilderConfig({
        injections: [
          { token: useInterface<ITelemetry>(), provider: Telemetry },
          { token: UserService }
        ]
      });
    `;
    const graph = new Analyzer(createProgram(fileName, fileContent), analysisContext()).extract();
    expect(() => new GraphValidator().validate(graph)).not.toThrow();

    const code = new Generator(graph, { directSymbolNames: true, debugHelpers: true, testOverrides: false, emitter: 'reference' }).generate();
    expect(code).toMatch(/new UserService\(this\.resolve\("ITelemetry_[a-f0-9]+"\) as ConstructorParameters<typeof UserService>\[0\]\)/);
  });

  it('an optional param of a multi-only token has no error beside a required one that has one, and resolves to undefined', async () => {
    const classes = `
      interface IPlugin { name: string }
      class P1 implements IPlugin { name = 'p1'; }
      class One { constructor(public p?: IPlugin) {} }
      class Two { constructor(public p: IPlugin) {} }
    `;
    const source = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(config: any) { return config; }
      function useInterface<T>(): any { return null; }
      ${classes}
      export const container = defineBuilderConfig({
        injections: [
          { token: useInterface<IPlugin>(), provider: P1, multi: true },
          { token: One },
          { token: Two },
        ]
      });
    `;
    // Both consumers on one container: only the required one is refused.
    const refused = new GraphValidator().validateAll(new Analyzer(createProgram('multi-optional.ts', source), analysisContext()).extract());
    const multi = refused.errors.filter((error) => (error.code as string | undefined) === 'NEO_MULTI_REQUIRES_RESOLVE_ALL');
    expect(multi).toHaveLength(1);
    expect(multi[0].message).toContain("'Two'");
    expect(multi[0].message).toContain("'p'");

    // The CLI and editor path says the same: one error, on the required consumer only.
    const viaFile = new Analyzer(createProgram('multi-optional.ts', source), analysisContext()).extractForFile('multi-optional.ts').errors
      .filter((error) => error.code === 'NEO_MULTI_REQUIRES_RESOLVE_ALL');
    expect(viaFile).toHaveLength(1);
    expect(viaFile[0].message).toContain("'Two'");
    expect(viaFile[0].message).toBe(multi[0].message);

    // The optional one alone builds, and both emitters hand `undefined`, the same instance twice.
    const alone = source.replace(/ *\{ token: Two \},\n/, '');
    expect(new Analyzer(createProgram('multi-optional-only.ts', alone), analysisContext()).extractForFile('multi-optional-only.ts').errors).toEqual([]);
    const graph = new Analyzer(createProgram('multi-optional-only.ts', alone), analysisContext()).extract();
    expect(new GraphValidator().validateAll(graph).errors).toEqual([]);
    for (const emitter of ['reference', 'optimized'] as const) {
      const generator = new Generator(graph, { directSymbolNames: true, debugHelpers: true, testOverrides: false, emitter });
      const source = `${classes}\n${generator.generate()}\nexport const container = ${generator.generateInstantiation()};\nexport { One };`;
      const js = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
      }).outputText;
      const moduleRecord: { exports: Record<string, any> } = { exports: {} };
      new Function('module', 'exports', 'require', js)(moduleRecord, moduleRecord.exports, () => ({}));
      const live = moduleRecord.exports.container as { resolve: (token: unknown) => { p: unknown }; destroy: () => Promise<void> } | undefined;
      const oneToken: unknown = moduleRecord.exports.One;
      expect(live, `${emitter} exports the container`).toBeDefined();
      try {
        const first = live!.resolve(oneToken);
        expect(first.p, `${emitter} hands undefined`).toBeUndefined();
        expect(live!.resolve(oneToken), `${emitter} second resolve`).toBe(first);
      } finally {
        await live?.destroy();
      }
    }
  });
});
