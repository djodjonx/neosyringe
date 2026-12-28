import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/index';
import type { AnalysisError } from '../../src/analyzer/types';
import { captureRoot, memoryProgram } from '../helpers/memoryModules';
import { spanTextOf } from '../helpers/spanText';

/** #581: a factory that resolves from a container of another file is refused as one of the same file is. */

const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";
const BUILDER = "defineBuilderConfig({ name: 'Kernel', injections: [{ token: Db }] })";
const MODULES: Record<string, string> = {
  'db.ts': "export class Db { q = 'row'; }\n",
  'k.ts': `${NEO}import { Db } from './db';\nexport const kernel = ${BUILDER};\n`,
  'barrel.ts': "export { kernel as core } from './k';\n",
  'default-name.ts': `${NEO}import { Db } from './db';\nconst k = ${BUILDER};\nexport default k;\n`,
  'default-value.ts': `${NEO}import { Db } from './db';\nexport default ${BUILDER};\n`,
};
const HEAD = `${NEO}import { Db } from './db';\nclass S { constructor(readonly q: unknown) {} }\n`;

const factory = (token: string, provider: string, dependencies = ''): string =>
  `{ token: ${token}, useFactory: true, dependencies: [${dependencies}], provider: ${provider} }`;
const app = (registrations: readonly string[]): string =>
  `export const app = defineBuilderConfig({ name: 'App', injections: [\n  ${registrations.join(',\n  ')},\n] });\n`;

function errorsOf(name: string, main: string, modules: Record<string, string> = {}): readonly AnalysisError[] {
  const dir = captureRoot(`imported-container-${name}`);
  const files = { ...MODULES, ...modules, 'main.ts': main };
  const program = memoryProgram(new Map(Object.entries(files).map(([file, text]) => [`${dir}/${file}`, text])));
  return new Analyzer(program, { root: dir, validation: 'strict' }).extractAllErrors();
}

/** The reason and the text at the position of every factory refusal. */
function refusalsOf(errors: readonly AnalysisError[]): [string | undefined, string][] {
  return errors
    .filter((error) => error.code === 'NEO_UNDECLARED_FACTORY_DEP')
    .map((error) => [error.context?.reason, spanTextOf(error)]);
}

const CALLS = {
  resolve: (receiver: string) => `${receiver}.resolve(Db)`,
  resolveAll: (receiver: string) => `${receiver}.resolveAll(Db)`,
  resolveMany: (receiver: string) => `${receiver}.resolveMany([Db])`,
};

describe('a factory that resolves an imported container', () => {
  it('refuses a resolve on a container imported by name', () => {
    const registration = factory('S', '() => new S(kernel.resolve(Db).q)');

    const errors = errorsOf('name', `${HEAD}import { kernel } from './k';\n${app([registration])}`);

    expect(refusalsOf(errors)).toEqual([['captured-container', registration]]);
  });

  it('refuses through a rename, a barrel, both default exports and a const', () => {
    const forms: Record<string, readonly [before: string, receiver: string]> = {
      rename: ["import { kernel as core } from './k';", 'core'],
      barrel: ["import { core } from './barrel';", 'core'],
      defaultName: ["import k from './default-name';", 'k'],
      defaultValue: ["import k from './default-value';", 'k'],
      constant: ["import { kernel } from './k';\nconst k = kernel;", 'k'],
    };
    const found: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    for (const [form, [before, receiver]] of Object.entries(forms)) {
      for (const [method, call] of Object.entries(CALLS)) {
        const registration = factory('S', `() => new S(${call(receiver)})`);
        const id = `${form}-${method}`;
        found[id] = refusalsOf(errorsOf(id, `${HEAD}${before}\n${app([registration])}`));
        expected[id] = [['captured-container', registration]];
      }
    }

    expect(found).toEqual(expected);
  });

  it('gives the same error as for a container of the same file', () => {
    const registration = factory('S', '() => new S(kernel.resolve(Db).q)');
    const seen = (errors: readonly AnalysisError[]) => errors.map((error) => ({
      code: error.code,
      message: error.message,
      context: error.context,
      at: spanTextOf(error),
      file: path.posix.basename(error.origin.file),
    }));

    const same = seen(errorsOf('same-file', `${HEAD}const kernel = ${BUILDER};\n${app([registration])}`));
    const imported = seen(errorsOf('other-file', `${HEAD}import { kernel } from './k';\n${app([registration])}`));

    expect(same).toEqual([{
      code: 'NEO_UNDECLARED_FACTORY_DEP',
      message: "NEO_UNDECLARED_FACTORY_DEP: factory 'S' resolves a captured container instead of its context.",
      context: { reason: 'captured-container' },
      at: registration,
      file: 'main.ts',
    }]);
    expect(imported).toEqual(same);
  });

  it('refuses the imported container and nothing else that has resolve', () => {
    const plain = [
      'export const service = { resolve: (token: unknown) => token };',
      'const make = () => ({ resolve: (token: unknown) => token });',
      'export const made = make();',
      'export default make();',
      '',
    ].join('\n');
    const refused = factory('Refused', '() => kernel.resolve(Db)');
    const registrations = [
      '{ token: Db }',
      factory('Param', '() => ((kernel: { resolve(token: unknown): unknown }) => kernel.resolve(Db))(service)'),
      factory('Context', '(kernel) => kernel.resolve(Db)', 'Db'),
      factory('Literal', '() => service.resolve(Db)'),
      factory('Made', '() => made.resolve(Db)'),
      factory('Default', '() => fallback.resolve(Db)'),
      refused,
    ];
    const classes = ['Param', 'Context', 'Literal', 'Made', 'Default', 'Refused'].map((name) => `class ${name} {}`).join('\n');
    const main = `${HEAD}import { kernel } from './k';\nimport fallback, { service, made } from './plain';\n${classes}\n${app(registrations)}`;

    const errors = errorsOf('others', main, { 'plain.ts': plain });

    expect(refusalsOf(errors)).toEqual([['captured-container', refused]]);
  });
});
