
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { Analyzer } from '../../packages/core/src/analyzer/index';
import { Generator } from '../../packages/core/src/generator/index';
import { GraphValidator } from '../../packages/core/src/generator/index';
import { openProgramView } from './helpers/program-view';

describe('E2E - Multi-File Tokens', () => {
  const compileAndGenerateMultiFile = (files: Record<string, string>) => {
    // Prepend imports to each file
    const filesWithImports: Record<string, string> = {};
    for (const [filename, content] of Object.entries(files)) {
      filesWithImports[path.resolve(filename)] = `
import { defineBuilderConfig, definePartialConfig, useInterface, useProperty, declareContainerTokens } from '@djodjonx/neosyringe';
${content}
      `;
    }

    // The relative imports between the virtual files resolve through the files the view is given.
    const program = openProgramView({ files: filesWithImports });
    const analyzer = new Analyzer(program, { root: process.cwd(), validation: 'strict' });
    const graph = analyzer.extract();

    const validator = new GraphValidator();
    validator.validate(graph);

    const generator = new Generator(graph, { directSymbolNames: false, debugHelpers: true, testOverrides: false, emitter: 'reference' });
    return generator.generate();
  };

  it('should resolve tokens exported from another file', () => {
    const files = {
      'tokens.ts': `
        export interface ILogger { log(msg: string): void; }
        export const TOKENS = {
          logger: useInterface<ILogger>()
        };
      `,
      'container.ts': `
        import { TOKENS, ILogger } from './tokens';

        class ConsoleLogger implements ILogger { log(msg: string) {} }

        export const container = defineBuilderConfig({
          injections: [
            { token: TOKENS.logger, provider: ConsoleLogger }
          ]
        });
      `
    };

    const code = compileAndGenerateMultiFile(files);

    // Should resolve the interface token correctly
    expect(code).toMatch(/if \(token === ["'].*ILogger_.*["']\)/);
    expect(code).toContain('ConsoleLogger');
  });

  it('should resolve tokens from a partial config in another file', () => {
      const files = {
          'tokens.ts': `
            export interface IService {}
            export const SERVICE_TOKEN = useInterface<IService>();
          `,
          'partial.ts': `
            import { SERVICE_TOKEN, IService } from './tokens';

            class ServiceImpl implements IService {}

            export const partial = definePartialConfig({
                injections: [
                    { token: SERVICE_TOKEN, provider: ServiceImpl }
                ]
            });
          `,
          'container.ts': `
            import { partial } from './partial';

            export const container = defineBuilderConfig({
                extends: [partial]
            });
          `
      };

      const code = compileAndGenerateMultiFile(files);
      expect(code).toContain('ServiceImpl');
      expect(code).toMatch(/if \(token === ["'].*IService_.*["']\)/);
  });
});
