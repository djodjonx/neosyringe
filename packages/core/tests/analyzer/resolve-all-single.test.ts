import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/index';
import { fixHintOfError } from '../../src/analyzer/errors/actionableDiagnostic';
import { stableCodeOf } from '../../src/analyzer/errors/stableDiagnostic';
import type { AnalysisError } from '../../src/analyzer/types';
import { blockingErrors } from '../../src/app/blockingErrors';

/**
 * #577: a list read (`resolveAll(T)`, `{ all: T }`) of a token that is registered and never with `multi: true` is refused.
 * Every fixture is a file of its own, read by the check (`extractForFile`) and, for the build, by its graphs.
 */

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const CODE = 'NEO_MULTI_REQUIRES_RESOLVE_ALL';
const ROOT = realpathSync(mkdtempSync(path.join(tmpdir(), 'resolve-all-single-')));

const HEAD = `import { declareContainerTokens, defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
export interface IThing { id: string }
export class Thing implements IThing { id = 't' }
export class Other implements IThing { id = 'o' }
export class Use { constructor() {} }
`;

/** One container over `injections`, then `reads`. */
const box = (injections: string, reads: string, more = ''): string =>
  `export const box = defineBuilderConfig({ name: 'Box', injections: [${injections}]${more} });\n${reads}`;
/** A parent over `injections`, a child of it over `own`, then `reads`. */
const family = (injections: string, reads: string, { parent = '', child = '', own = '' } = {}): string =>
  `export const parent = defineBuilderConfig({ name: 'Parent', injections: [${injections}]${parent} });
export const box = defineBuilderConfig({ name: 'Box', useContainer: parent, injections: [${own}]${child} });
${reads}`;
const closed = (roots: string): string => `, optimization: { mode: 'closed', roots: [${roots}] }`;

const PLAIN = '{ token: Thing }';
const MULTI = '{ token: Thing, multi: true }';
const READ = 'box.resolveAll(Thing);';
const factory = (token: string): string => `{ token: Use, provider: (c) => { c.resolveAll(${token}); return new Use(); }, useFactory: true, dependencies: [{ all: ${token} }] }`;
const LEGACY = 'declare const old: unknown;\nconst legacy = declareContainerTokens<{ Thing: Thing }>(old);\n';

const FILES: Record<string, string> = {
  own: box(PLAIN, READ),
  interface: box('{ token: useInterface<IThing>(), provider: Thing }', 'box.resolveAll(useInterface<IThing>());'),
  partial: `export const part = definePartialConfig({ injections: [${PLAIN}] });\n${box('', READ, ', extends: [part]')}`,
  parent: family(PLAIN, READ),
  multiAbove: family(MULTI, `${READ}`, { own: `{ token: Thing, scoped: true }, ${factory('Thing')}` }),
  legacy: `${LEGACY}${box(`{ token: Thing, scoped: true }, ${factory('Thing')}`, READ, ', useContainer: legacy')}`,
  absent: box('', READ),

  input: box('', `box.createScope({ values: [] as never }).resolveAll(useInterface<IThing>());`, ', scopeInputs: [useInterface<IThing>()]'),
  alias: box('{ token: Thing }, { token: useInterface<IThing>(), useExisting: Thing }', 'box.resolveAll(useInterface<IThing>());'),
  inputFactory: box(factory('useInterface<IThing>()'), '', ', scopeInputs: [useInterface<IThing>()]'),
  aliasFactory: box(`{ token: Thing }, { token: useInterface<IThing>(), useExisting: Thing }, ${factory('useInterface<IThing>()')}`, ''),

  partPlain: `export const part = definePartialConfig({ injections: [${PLAIN}, ${factory('Thing')}] });\n${box('', '', ', extends: [part]')}`,
  builderPlain: `export const part = definePartialConfig({ expects: [Thing], injections: [${factory('Thing')}] });\n${box(PLAIN, '', ', extends: [part]')}`,
  partMultiAbove: `export const part = definePartialConfig({ expects: [Thing], injections: [${factory('Thing')}] });\n${family(MULTI, '', { child: ', extends: [part]' })}`,
  partAbsent: box(factory('Thing'), ''),

  plainFirst: box(`${PLAIN}, ${MULTI}`, READ),
  multiFirst: box(`${MULTI}, ${PLAIN}`, READ),
  aliasFirst: box(`{ token: Other }, { token: Thing, useExisting: Other }, ${MULTI}`, READ),
  aliasLast: box(`{ token: Other }, ${MULTI}, { token: Thing, useExisting: Other }`, READ),
  builderMulti: `export const part = definePartialConfig({ injections: [${PLAIN}] });\n${box(MULTI, '', ', extends: [part]')}`,
  builderMultiAlias: `export const part = definePartialConfig({ expects: [Other], injections: [{ token: Thing, useExisting: Other }] });\n${box(`{ token: Other }, ${MULTI}`, '', ', extends: [part]')}`,
  builderPlainPartMulti: `export const part = definePartialConfig({ injections: [${MULTI}] });\n${box(PLAIN, '', ', extends: [part]')}`,
  builderAliasPartMulti: `export const part = definePartialConfig({ injections: [${MULTI}] });\n${box('{ token: Other }, { token: Thing, useExisting: Other }', '', ', extends: [part]')}`,
  twoParts: `export const one = definePartialConfig({ injections: [${MULTI}] });\nexport const two = definePartialConfig({ injections: [${PLAIN}] });\n${box('', '', ', extends: [one, two]')}`,
  twoPartsReversed: `export const one = definePartialConfig({ injections: [${PLAIN}] });\nexport const two = definePartialConfig({ injections: [${MULTI}] });\n${box('', '', ', extends: [one, two]')}`,

  rootPlain: box(PLAIN, READ, closed('Thing')),
  rootList: box(PLAIN, READ, closed('{ all: Thing }')),
  rootNone: box(`${PLAIN}, { token: Use }`, READ, closed('Use')),
  openChild: family(PLAIN, READ, { parent: closed('Thing') }),
  openChildList: family(PLAIN, READ, { parent: closed('{ all: Thing }') }),
  closedChild: family(PLAIN, READ, { own: '{ token: Use }', child: closed('Use') }),
  closedBoth: family(PLAIN, READ, { parent: closed('{ all: Thing }'), own: '{ token: Use }', child: closed('Use') }),
  parentPrivate: family(`${PLAIN}, { token: Use }`, READ, { parent: closed('Use') }),
  closedFactory: box(`${PLAIN}, ${factory('Thing')}`, '', closed('Thing, Use')),

  rootFixed: box(MULTI, READ, closed('{ all: Thing }')),
  openChildFixed: family(MULTI, READ, { parent: closed('{ all: Thing }') }),
  closedChildFixed: family(MULTI, 'parent.resolveAll(Thing);', { own: '{ token: Use }', child: closed('Use') }),
  closedFactoryFixed: box(`${MULTI}, ${factory('Thing')}`, '', closed('{ all: Thing }, Use')),
};

// Forward slashes, as TypeScript names a file on every platform: a graph is matched to its file by this string.
const fileOf = (name: string): string => path.join(ROOT, `${name}.ts`).replaceAll('\\', '/');
for (const [name, text] of Object.entries(FILES)) writeFileSync(fileOf(name), HEAD + text);

const program = ts.createProgram(Object.keys(FILES).map(fileOf), {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
  types: [],
  baseUrl: REPO,
  paths: { '@djodjonx/neosyringe': ['packages/neosyringe/src/index.ts'] },
});
const analyzer = new Analyzer(program, { root: ROOT, validation: 'strict' });

afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

interface Seen {
  code: string | undefined;
  reason: string | undefined;
  at: string;
}

const textOf = (error: AnalysisError): string =>
  program.getSourceFile(error.origin.file)!.text.slice(error.origin.start, error.origin.start + error.origin.length);
const seen = (errors: readonly AnalysisError[]): Seen[] =>
  errors.map((error) => ({ code: stableCodeOf(error), reason: error.context?.reason, at: textOf(error) }));
const check = (name: string): readonly AnalysisError[] => analyzer.extractForFile(fileOf(name)).errors;
const build = (name: string): readonly AnalysisError[] =>
  analyzer.extractAll().filter((graph) => graph.sourceFileName === fileOf(name)).flatMap((graph) => graph.errors ?? []);
const fixOf = (name: string): string => fixHintOfError(check(name)[0]!) ?? '';

const call = (reason: string, at = 'box.resolveAll(Thing)'): Seen => ({ code: CODE, reason, at });
const factoryAt = (reason: string): Seen => ({ code: CODE, reason, at: 'token: Use' });

describe('a list read of a token registered without multi', () => {
  it('refuses only plain reads', () => {
    expect(seen(check('own'))).toEqual([call('single-registration')]);
    expect(seen(check('interface'))).toEqual([call('single-registration', 'box.resolveAll(useInterface<IThing>())')]);
    expect(seen(check('partial'))).toEqual([call('single-registration')]);
    expect(seen(check('parent'))).toEqual([call('single-registration')]);
    expect(check('own')[0]!.message).toBe(`${CODE}: 'Thing' is registered without multi: true; the list is empty`);
    expect(fixOf('own')).toBe("Add multi: true to the registration of 'Thing'.");
    expect(seen(check('multiAbove'))).toEqual([]);
    expect(seen(check('legacy'))).toEqual([]);
    expect(seen(check('absent'))).toEqual([]);
  });

  it('input and alias calls', () => {
    for (const name of ['input', 'alias']) {
      expect(check(name).map((error) => [stableCodeOf(error), error.context?.reason]), name).toEqual([[CODE, 'single-only']]);
      expect(fixOf(name), name).toContain("resolve('IThing')");
      expect(fixOf(name), name).not.toContain('multi');
    }
  });

  it('input and alias factories', () => {
    for (const name of ['inputFactory', 'aliasFactory']) {
      expect(seen(check(name)), name).toEqual([factoryAt('single-only-dependency')]);
      expect(fixOf(name), name).toBe("List 'IThing' in dependencies without all, and read it with resolve('IThing').");
    }
  });

  it('partial factory', () => {
    expect(seen(check('partPlain'))).toEqual([factoryAt('single-dependency')]);
    expect(seen(check('builderPlain'))).toEqual([factoryAt('single-dependency')]);
    expect(check('partPlain')[0]!.message).toBe(
      `${CODE}: factory 'Use' takes { all: Thing } in dependencies, and 'Thing' is registered without multi: true; the list is empty`,
    );
    expect(seen(check('partMultiAbove'))).toEqual([]);
    expect(check('partAbsent').map((error) => stableCodeOf(error))).toEqual(['NEO_MISSING_PROVIDER']);
    // An error at a factory is a registration error, which stops the transform of its file. One at a call is not.
    for (const name of ['partPlain', 'closedFactory', 'inputFactory']) expect(blockingErrors(check(name)), name).toHaveLength(1);
    expect(blockingErrors(check('own'))).toEqual([]);
  });

  it('mixed registration', () => {
    const mixed = (reason: string): string[] => ['NEO_DUPLICATE_PROVIDER', reason];
    const codes = (errors: readonly AnalysisError[]) => errors.map((error) => [stableCodeOf(error), error.context?.reason]);
    for (const name of ['plainFirst', 'multiFirst', 'builderMulti']) {
      expect(codes(check(name)), name).toEqual([mixed('mixed-multi')]);
      expect(codes(build(name)), name).toContainEqual(mixed('mixed-multi'));
      expect(fixOf(name), name).toBe("Add multi: true to every registration of 'Thing' that lacks it.");
    }
    for (const name of ['aliasFirst', 'aliasLast', 'builderMultiAlias']) {
      expect(codes(check(name)), name).toEqual([mixed('mixed-multi-alias')]);
      expect(codes(build(name)), name).toContainEqual(mixed('mixed-multi-alias'));
      expect(fixOf(name), name).toBe("Replace the alias of 'Thing' (useExisting) by a provider with multi: true, or remove the alias.");
    }
    // The check is silent here and the build throws the message alone: the fix is in it.
    const fixes = {
      'mixed-multi': "Fix: Add multi: true to every registration of 'Thing' that lacks it.",
      'mixed-multi-alias': "Fix: Replace the alias of 'Thing' (useExisting) by a provider with multi: true, or remove the alias.",
    };
    for (const [name, reason] of [['builderPlainPartMulti', 'mixed-multi'], ['builderAliasPartMulti', 'mixed-multi-alias'], ['twoParts', 'mixed-multi'], ['twoPartsReversed', 'mixed-multi']] as const) {
      expect(codes(check(name)), name).toEqual([]);
      expect(codes(build(name)), name).toEqual([mixed(reason)]);
      expect(build(name)[0]!.message.split('\n')[1], name).toBe(fixes[reason]);
    }
  });

  it('closed containers', () => {
    const noMulti = `${CODE}: 'Thing' is registered without multi: true`;
    for (const name of ['rootPlain', 'rootList', 'rootNone', 'openChild', 'openChildList']) {
      expect(seen(check(name)), name).toEqual([call('single-root')]);
    }
    expect(['rootPlain', 'rootList', 'rootNone', 'openChild', 'openChildList'].map((name) => check(name)[0]!.message)).toEqual([
      noMulti,
      `${noMulti}; the list is empty`,
      noMulti,
      noMulti,
      `${noMulti}; the list is empty`,
    ]);
    expect(fixOf('rootPlain')).toBe("Add multi: true to the registration of 'Thing', and list { all: 'Thing' } in optimization.roots of the closed container, not 'Thing'.");
    for (const name of ['closedChild', 'closedBoth']) {
      expect(seen(check(name)), name).toEqual([call('single-parent-list')]);
      expect(fixOf(name), name).toContain('call resolveAll on the parent container');
    }
    expect(check('parentPrivate').map((error) => stableCodeOf(error))).toEqual(['NEO_ROOT_NOT_EXPORTED']);
    expect(seen(check('closedFactory'))).toEqual([factoryAt('single-root-dependency')]);
    // The fixes, applied.
    for (const name of ['rootFixed', 'openChildFixed', 'closedChildFixed', 'closedFactoryFixed']) {
      expect(seen([...check(name), ...build(name)]), name).toEqual([]);
    }
  });
});
