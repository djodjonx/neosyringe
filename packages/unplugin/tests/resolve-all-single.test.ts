import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import ts from 'typescript';
import { answerOf, bundle, monorepo, workspace } from './helpers/check-and-run';
import { compilerOptions, NEO } from './helpers/session-harness';

/** #577: every build refuses a list read of a token registered without `multi: true`. Real bundler, real transformer. */

const SLOW = 120_000;
const CODE = 'NEO_MULTI_REQUIRES_RESOLVE_ALL';
const HEAD = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nclass Thing { id = 'thing'; }\nclass Use { constructor(readonly ids: string[]) {} }\n";
const PLAIN = '{ token: Thing }';
const FACTORY = '{ token: Use, provider: (c) => new Use(c.resolveAll(Thing).map((thing) => thing.id)), useFactory: true, dependencies: [{ all: Thing }] }';
const box = (injections: string, more = ''): string => `${HEAD}export const box = defineBuilderConfig({ injections: [${injections}]${more} });\n`;
const CALL = `${box(PLAIN)}export const answer = box.resolveAll(Thing).map((thing) => thing.id);\n`;

const scratch: string[] = [];

afterEach(async () => {
  await workspace.release();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const project = (main: string): string => monorepo({ 'src/main.ts': main }, {});

/** What the Vite build of `main` throws, `''` when it passes. */
async function refusal(folder: string): Promise<string> {
  try {
    await bundle(folder, 'vite');
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** What `tsc` reports on the project of `folder`: a fix that only the plugin accepts is no fix. */
function typeErrors(folder: string): string[] {
  const config = path.join(folder, 'tsconfig.json');
  const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config, ts.sys, folder, {}, config);
  const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true });
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
}

describe('a list read of a token registered without multi in a build', { timeout: SLOW }, () => {
  it('Vite fails at the call', async () => {
    const message = await refusal(project(CALL));
    expect(message).toContain(`${CODE}: 'Thing' is registered without multi: true; the list is empty`);
    expect(message).toMatch(/main\.ts:5:/);
  });

  it('the transformer fails', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'resolve-all-tsc-'));
    scratch.push(dir);
    const file = path.join(dir, 'main.ts');
    writeFileSync(file, `${NEO}\nclass Thing {}\nexport const box = defineBuilderConfig({ injections: [{ token: Thing }] });\nbox.resolveAll(Thing);\n`);
    const options = ts.convertCompilerOptionsFromJson({ ...compilerOptions({ baseUrl: dir }), noEmit: true }, dir).options;
    const { default: transformer } = await import('../src/transformer');

    const result = transformer(ts.createProgram([file], options), undefined, {}, { ts } as never);

    const messages = result.getGlobalDiagnostics().map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    expect(messages.filter((message) => message.includes(`${CODE}: 'Thing' is registered without multi: true`))).toHaveLength(1);
  });

  it('Vite fails at the factory', async () => {
    const message = await refusal(project(`${box(`${PLAIN}, ${FACTORY}`)}export const answer = box.resolve(Use).ids;\n`));
    expect(message).toContain(`${CODE}: factory 'Use' takes { all: Thing } in dependencies, and 'Thing' is registered without multi: true; the list is empty`);
  });

  it('a mixed registration across configs says its fix, and the fix builds', async () => {
    const add = "Fix: Add multi: true to every registration of 'Thing' that lacks it.";
    const replace = "Fix: Replace the alias of 'Thing' (useExisting) by a provider with multi: true, or remove the alias.";
    const head = `${HEAD.replace('defineBuilderConfig', 'defineBuilderConfig, definePartialConfig')}class Other extends Thing {}\n`;
    const multi = '{ token: Thing, multi: true }';
    const scoped = '{ token: Thing, scoped: true }';
    const scopedMulti = '{ token: Thing, multi: true, scoped: true }';
    const alias = '{ token: Thing, useExisting: Other }';
    const answer = 'export const answer = box.resolveAll(Thing).map((thing) => thing.id);\n';
    const part = (name: string, injections: string): string =>
      `const ${name} = definePartialConfig({ ${injections.includes('useExisting') ? 'expects: [Other], ' : ''}injections: [${injections}] });\n`;
    const over = (parts: string, names: string, own: string): string =>
      `${head}${parts}export const box = defineBuilderConfig({ extends: [${names}], injections: [${own}] });\n${answer}`;
    const onePart = (first: string, own: string): string => over(part('one', first), 'one', own);
    const twoParts = (first: string, second: string, own = ''): string => over(part('one', first) + part('two', second), 'one, two', own);
    /** The program as a function of the entry without multi, that entry, and what the fix writes there. */
    const cases = {
      builderPlain: [(entry: string) => onePart(multi, entry), PLAIN, multi, add],
      partPlain: [(entry: string) => onePart(entry, multi), PLAIN, multi, add],
      multiThenPlain: [(entry: string) => twoParts(multi, entry), PLAIN, multi, add],
      plainThenMulti: [(entry: string) => twoParts(entry, multi), PLAIN, multi, add],
      multiThenScoped: [(entry: string) => twoParts(multi, entry), scoped, scopedMulti, add],
      scopedThenMulti: [(entry: string) => twoParts(entry, multi), scoped, scopedMulti, add],
      builderScoped: [(entry: string) => onePart(multi, entry), scoped, scopedMulti, add],
      builderAlias: [(entry: string) => onePart(multi, `{ token: Other }, ${entry}`), alias, '{ token: Thing, provider: Other, multi: true }', replace],
      multiThenAlias: [(entry: string) => twoParts(multi, entry, '{ token: Other }'), alias, '{ token: Thing, provider: Other, multi: true }', replace],
      aliasThenMulti: [(entry: string) => twoParts(entry, multi, '{ token: Other }'), alias, '{ token: Thing, provider: Other, multi: true }', replace],
    } as const;
    for (const [name, [program, entry, fixed, fix]] of Object.entries(cases)) {
      const message = await refusal(project(program(entry)));
      expect(message, name).toContain("Duplicate registration: 'Thing' is already registered in partial 'one'.");
      expect(message, name).toContain(fix);
      expect(await answerOf(project(program(fixed)), 'vite'), name).toEqual(['thing', 'thing']);
    }
  });

  it('the useValue fix typechecks and builds', async () => {
    const head = `import { defineBuilderConfig, definePartialConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
interface Port { id: string }
const port = useInterface<Port>();
class Use { constructor(readonly ids: number[], readonly size?: number) {} }
const size = useProperty<number>(Use, 'size');
`;
    const replace = (name: string): string =>
      `Fix: In the registration of ${name}, replace useValue by a factory with useFactory: true, dependencies: [], multi: true and ownership: 'borrowed' (useValue takes no multi)`;
    const factoryOf = (token: string, value: string): string =>
      `{ token: ${token}, useFactory: true, dependencies: [], provider: () => (${value}), multi: true, ownership: 'borrowed' }`;
    const value = "{ token: port, useValue: { id: 'v' } }";
    const fixedValue = factoryOf('port', "{ id: 'v' }");
    const other = "{ token: port, useFactory: true, dependencies: [], provider: () => ({ id: 'a' }), multi: true }";
    const box = (injections: string, more = ''): string => `export const box = defineBuilderConfig({ injections: [${injections}]${more} });\n`;
    const read = 'export const answer = box.resolveAll(port).map((item) => item.id);\n';
    const mixed = (name: string): string => `${replace(name)}. Add multi: true to any other registration of ${name} that lacks it.`;
    const cases = {
      call: { main: box(value) + read, fix: `${replace("'Port'")}.`, apply: [[value, fixedValue]], list: ['v'] },
      factory: {
        main: `${box('{ token: size, useValue: 7 }, { token: Use, provider: (c) => new Use(c.resolveAll(size)), useFactory: true, dependencies: [{ all: size }] }')}export const answer = box.resolve(Use).ids;\n`,
        fix: `${replace("'PropertyToken:Use.size'")}.`,
        apply: [['{ token: size, useValue: 7 }', factoryOf('size', '7')]],
        list: [7],
      },
      closed: {
        main: box(value, ", optimization: { mode: 'closed', roots: [port] }") + read,
        fix: `${replace("'Port'")}, and list { all: 'Port' } in optimization.roots of the closed container, not 'Port'.`,
        apply: [[value, fixedValue], ['roots: [port]', 'roots: [{ all: port }]']],
        list: ['v'],
      },
      mixed: { main: box(`${other}, ${value}`) + read, fix: mixed("'Port'"), apply: [[value, fixedValue]], list: ['a', 'v'] },
      mixedAcross: {
        main: `const part = definePartialConfig({ injections: [${value}] });\n${box(other, ', extends: [part]')}${read}`,
        fix: mixed("'port'"),
        apply: [[value, fixedValue]],
        list: ['v', 'a'],
      },
    };
    for (const [name, { main, fix, apply, list }] of Object.entries(cases)) {
      const folder = project(head + main);
      expect(await refusal(folder), name).toContain(fix);

      const file = path.join(folder, 'src/main.ts');
      writeFileSync(file, apply.reduce((text, [from, to]) => text.replace(from!, to!), readFileSync(file, 'utf8')));

      expect(typeErrors(folder), name).toEqual([]);
      expect(await answerOf(folder, 'vite'), name).toEqual(list);
    }
  });

  it('refused, then the fix builds', async () => {
    const cases = {
      call: {
        main: CALL,
        fix: "Add multi: true to the registration of 'Thing'.",
        apply: (main: string) => main.replace(PLAIN, '{ token: Thing, multi: true }'),
      },
      factory: {
        main: `${box(`${PLAIN}, ${FACTORY}`)}export const answer = box.resolve(Use).ids;\n`,
        fix: "Add multi: true to the registration of 'Thing'.",
        apply: (main: string) => main.replace(PLAIN, '{ token: Thing, multi: true }'),
      },
      closed: {
        main: `${box(PLAIN, ", optimization: { mode: 'closed', roots: [Thing] }")}export const answer = box.resolveAll(Thing).map((thing) => thing.id);\n`,
        fix: "Add multi: true to the registration of 'Thing', and list { all: 'Thing' } in optimization.roots of the closed container, not 'Thing'.",
        apply: (main: string) => main.replace(PLAIN, '{ token: Thing, multi: true }').replace('roots: [Thing]', 'roots: [{ all: Thing }]'),
      },
    };
    for (const [name, { main, fix, apply }] of Object.entries(cases)) {
      const folder = project(main);
      const message = await refusal(folder);
      expect(message, name).toContain(CODE);
      expect(message, name).toContain(fix);

      const file = path.join(folder, 'src/main.ts');
      writeFileSync(file, apply(readFileSync(file, 'utf8')));

      expect(await answerOf(folder, 'vite'), name).toEqual(['thing']);
    }
  });
});
