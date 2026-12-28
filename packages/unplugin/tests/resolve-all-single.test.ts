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
