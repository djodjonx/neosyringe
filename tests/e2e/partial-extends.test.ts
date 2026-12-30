/**
 * #638 part 1: one program with a nested partial type-checks against the public types, then builds and runs. Needs `pnpm build`.
 */
import path from 'node:path';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

const FILE = path.join(process.cwd(), 'tests/e2e/fixtures/t00-program.ts').split(path.sep).join('/');

const SOURCE = `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
interface ILogger { line(): string }
class ConsoleLogger implements ILogger { line() { return 'from the inner partial'; } }
class Mail {}
const inner = definePartialConfig({ injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });
const outer = definePartialConfig({ extends: [inner], injections: [{ token: Mail }] });
const app = defineBuilderConfig({ name: 'app', extends: [outer], injections: [] });
export function run(): string { return app.resolve(useInterface<ILogger>()).line(); }
`;

/** The type errors of `SOURCE` against the public types of the package. */
function typeErrors(): string[] {
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: { '@djodjonx/neosyringe': [path.join(process.cwd(), 'packages/neosyringe/src/index.ts')] },
  };
  const host = ts.createCompilerHost(options);
  const fromDisk = host.getSourceFile.bind(host);
  const exists = host.fileExists.bind(host);
  host.fileExists = (file) => file === FILE || exists(file);
  host.getSourceFile = (file, version, ...rest) =>
    file === FILE ? ts.createSourceFile(file, SOURCE, version, true) : fromDisk(file, version, ...rest);
  const program = ts.createProgram([FILE], options, host);
  expect(program.getSourceFile(FILE), 'the program is type-checked').toBeDefined();
  return ts.getPreEmitDiagnostics(program).map((one) => ts.flattenDiagnosticMessageText(one.messageText, ' '));
}

describe('a nested partial', () => {
  // The type check and the build do not share the 5 s of one test: together they can pass it on a busy machine.
  let found: string[] | undefined;
  beforeAll(() => {
    found = typeErrors();
  });

  it('a nested partial type-checks, builds and runs', async () => {
    expect(found).toEqual([]);
    expect(await executeFixture(SOURCE)).toEqual({ phase: 'ok', value: 'from the inner partial', transformed: true });
  });
});
