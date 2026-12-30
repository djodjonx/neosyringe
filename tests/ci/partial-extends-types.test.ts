import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';

// #638 part 1: the type of a partial accepts `extends`, as the check and every build already do.
// Each program reads the types of the package entry from the sources, so no build is needed.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENTRY = path.join(root, 'packages/neosyringe/src/index.ts');
const TYPES = path.join(root, 'packages/neosyringe/src/types.ts');
const VIRTUAL = path.join(root, 'partial-extends-virtual.ts').split(path.sep).join('/');
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const HEAD = `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
interface ILogger { id: string }
class Logger implements ILogger { id = 'logger'; }
class Mail { subject = 'mail'; }
const logger = useInterface<ILogger>();
const p0 = definePartialConfig({ injections: [{ token: logger, provider: Logger }] });
const box = defineBuilderConfig({ injections: [] });
`;

interface Found {
  code: number;
  /** The text of the source the diagnostic covers. */
  at: string;
  line: number;
  message: string;
}

/** The diagnostics of one consumer program: `HEAD` then `body`, against the public types of the package. */
function diagnose(body: string): Found[] {
  const source = `${HEAD}${body}\n`;
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: { '@djodjonx/neosyringe': [ENTRY] },
  };
  const host = ts.createCompilerHost(options);
  const fromDisk = host.getSourceFile.bind(host);
  const exists = host.fileExists.bind(host);
  host.fileExists = (file) => file === VIRTUAL || exists(file);
  host.getSourceFile = (file, version, ...rest) =>
    file === VIRTUAL ? ts.createSourceFile(file, source, version, true) : fromDisk(file, version, ...rest);
  const program = ts.createProgram([VIRTUAL], options, host);
  expect(program.getSourceFile(VIRTUAL), 'the consumer is type-checked').toBeDefined();
  return ts.getPreEmitDiagnostics(program).map((one) => {
    const start = one.start ?? 0;
    return {
      code: one.code,
      at: source.slice(start, start + (one.length ?? 0)),
      line: source.slice(0, start).split('\n').length,
      message: ts.flattenDiagnosticMessageText(one.messageText, ' '),
    };
  });
}

/** The line of the first line of `body` in the program. */
const BODY_LINE = HEAD.split('\n').length;

describe('extends in a partial, against the public types', () => {
  it('a partial that extends a partial has no diagnostic', () => {
    expect(diagnose(`
const p1 = definePartialConfig({ extends: [p0], injections: [{ token: Mail }] });
const p2 = definePartialConfig({ extends: [p1] });
const app = defineBuilderConfig({ extends: [p2], injections: [] });
export const fromInner: ILogger = app.resolve(logger);
`)).toEqual([]);
  });

  it('extends of a partial refuses what is not a partial on the element', () => {
    for (const [wrong, shown] of [['42', 'number'], ['Mail', 'typeof Mail'], ['box', 'Container']] as const) {
      const found = diagnose(`export const bad = definePartialConfig({ extends: [p0, ${wrong}], injections: [] });`);
      expect(found, wrong).toEqual([{ code: 2559, at: wrong, line: BODY_LINE, message: expect.stringContaining(shown) }]);
      expect(found[0]?.message, wrong).toContain("has no properties in common with type 'PartialConfig'");
    }
  });

  it('a partial with extends refuses only the six builder members', () => {
    const members = {
      useContainer: 'box',
      scopeInputs: '[]',
      name: "'partial'",
      optimization: "{ mode: 'open' }",
      runtime: "{ profile: 'full' }",
      initialization: '{}',
    };
    for (const [member, value] of Object.entries(members)) {
      // `extends` comes first: an object literal reports its first unknown member only.
      expect(diagnose(`export const bad = definePartialConfig({ extends: [p0], ${member}: ${value} });`), member).toEqual([{
        code: 2353,
        at: member,
        line: BODY_LINE,
        message: `Object literal may only specify known properties, and '${member}' does not exist in type 'PartialConfig'.`,
      }]);
    }
  });

  it('PartialConfig declares and documents extends and BuilderConfig inherits it', () => {
    const program = ts.createProgram([TYPES], {
      noEmit: true,
      skipLibCheck: true,
      types: [],
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(TYPES)!;
    const declared = new Map(source.statements.filter(ts.isInterfaceDeclaration).map((one) => [one.name.text, one]));
    const own = (name: string): ts.PropertySignature[] =>
      declared.get(name)!.members.filter(ts.isPropertySignature).filter((one) => one.name.getText(source) === 'extends');

    const inPartial = own('PartialConfig');
    expect(inPartial.map((one) => one.getText(source))).toEqual(['extends?: readonly PartialConfig[];']);
    expect(own('BuilderConfig')).toEqual([]);

    const builder = checker.getTypeAtLocation(declared.get('BuilderConfig')!.name);
    expect(builder.getProperty('extends')?.declarations).toEqual(inPartial);
    const doc = ts.displayPartsToString(checker.getSymbolAtLocation(inPartial[0]!.name)!.getDocumentationComment(checker));
    expect(doc).toMatch(/partial/i);
  });

  it('the consumer fixtures accept a nested partial and refuse a bad one', () => {
    // The harness reads a package folder: this one declares the sources as the types of the package.
    const pack = mkdtempSync(path.join(tmpdir(), 'neosyringe-partial-extends-'));
    scratch.push(pack);
    writeFileSync(path.join(pack, 'package.json'), JSON.stringify({ name: 'x', exports: { '.': { types: ENTRY } } }));
    const harness = (dir: string, ...more: string[]): { status: number | null; output: string } => {
      const result = spawnSync(process.execPath, [path.join(root, 'scripts/ci/consumer-types.mjs'), dir, '--pack', pack, ...more], {
        cwd: root,
        encoding: 'utf8',
      });
      return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
    };
    const read = (file: string): string => readFileSync(path.join(root, 'tests/consumer-types', file), 'utf8');

    for (const side of ['positive', 'negative']) {
      const { files } = JSON.parse(read(`${side}/tsconfig.json`)) as { files: string[] };
      expect(files, side).toContain('partial-extends.ts');
    }
    expect(read('positive/partial-extends.ts')).toContain('definePartialConfig({ extends: [inner]');
    const positive = harness('tests/consumer-types/positive');
    expect(positive.status, positive.output).toBe(0);

    expect(read('negative/expected-diagnostic.txt').split('\n').filter((line) => line.startsWith('partial-extends.ts('))).toEqual([
      "partial-extends.ts(10,68): error TS2559: Type 'number' has no properties in common with type 'PartialConfig'.",
      "partial-extends.ts(13,67): error TS2353: Object literal may only specify known properties, and 'useContainer' does not exist in type 'PartialConfig'.",
    ]);
    const negative = harness('tests/consumer-types/negative', '--expect-file', 'expected-diagnostic.txt');
    expect(negative.status, negative.output).toBe(0);
  });
});
