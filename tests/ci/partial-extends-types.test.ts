import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

// #638 part 1: the type of a partial accepts `extends`, as the check and every build already do.
// Each program reads the types of the package entry from the sources, so no build is needed.
// One program per test: a second one can pass the 5 s limit on a busy machine.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENTRY = path.join(root, 'packages/neosyringe/src/index.ts');
const TYPES = path.join(root, 'packages/neosyringe/src/types.ts');
const VIRTUAL = path.join(root, 'partial-extends-virtual.ts').split(path.sep).join('/');
/** The files of the disk, parsed once for the whole file. */
const parsed = new Map<string, ts.SourceFile | undefined>();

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

interface Compiled {
  program: ts.Program;
  diagnostics: readonly ts.Diagnostic[];
}

/** One program over `roots`, the package name mapped onto its sources. `virtual` is the text of `VIRTUAL`. */
function compile(roots: string[], virtual = ''): Compiled {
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
  host.getSourceFile = (file, version, ...rest) => {
    if (file === VIRTUAL) return ts.createSourceFile(file, virtual, version, true);
    if (!parsed.has(file)) parsed.set(file, fromDisk(file, version, ...rest));
    return parsed.get(file);
  };
  const program = ts.createProgram(roots, options, host);
  for (const file of roots) expect(program.getSourceFile(file), `${file} is type-checked`).toBeDefined();
  return { program, diagnostics: ts.getPreEmitDiagnostics(program) };
}

/** The diagnostics of one consumer program: `HEAD` then `body`, against the public types of the package. */
function diagnose(body: string): Found[] {
  const source = `${HEAD}${body}\n`;
  return compile([VIRTUAL], source).diagnostics.map((one) => {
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
    const cases = [['42', 'number'], ['Mail', 'typeof Mail'], ['box', 'Container']] as const;
    const calls = cases.map(([wrong], index) => `export const bad${index} = definePartialConfig({ extends: [p0, ${wrong}], injections: [] });`);
    expect(diagnose(calls.join('\n'))).toEqual(cases.map(([wrong, shown], index) => ({
      code: 2559,
      at: wrong,
      line: BODY_LINE + index,
      message: expect.stringMatching(new RegExp(`${shown}.*has no properties in common with type 'PartialConfig'`)),
    })));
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
    // One call per member, `extends` first: an object literal reports its first unknown member only.
    const calls = Object.entries(members).map(([member, value]) => `export const bad_${member} = definePartialConfig({ extends: [p0], ${member}: ${value} });`);
    expect(diagnose(calls.join('\n'))).toEqual(Object.keys(members).map((member, index) => ({
      code: 2353,
      at: member,
      line: BODY_LINE + index,
      message: `Object literal may only specify known properties, and '${member}' does not exist in type 'PartialConfig'.`,
    })));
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
    const dir = path.join(root, 'tests/consumer-types');
    const read = (file: string): string => readFileSync(path.join(dir, file), 'utf8');
    for (const side of ['positive', 'negative']) {
      const { files } = JSON.parse(read(`${side}/tsconfig.json`)) as { files: string[] };
      expect(files, side).toContain('partial-extends.ts');
    }
    expect(read('positive/partial-extends.ts')).toContain('definePartialConfig({ extends: [inner]');

    // CI runs each fixture folder whole; here, the two files of this line are one program.
    const fixtures = ['positive', 'negative'].map((side) => path.join(dir, side, 'partial-extends.ts').split(path.sep).join('/'));
    const reported = compile(fixtures).diagnostics.map((one) => {
      const { line, character } = one.file!.getLineAndCharacterOfPosition(one.start!);
      const file = path.relative(dir, one.file!.fileName).split(path.sep).join('/');
      return `${file}(${line + 1},${character + 1}): error TS${one.code}: ${ts.flattenDiagnosticMessageText(one.messageText, ' ')}`;
    });
    const expected = read('negative/expected-diagnostic.txt').split('\n').filter((line) => line.startsWith('partial-extends.ts('));
    expect(expected).toHaveLength(2);
    expect(reported).toEqual(expected.map((line) => `negative/${line}`));
  });
});
