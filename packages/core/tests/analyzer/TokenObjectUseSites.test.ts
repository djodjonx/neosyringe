import { beforeAll, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import type { AnalysisError } from '../../src/analyzer/types';
import { fixturePath, marked, tokenObjectProgram } from '../helpers/tokenObjectProgram';
import { analysisContext } from '../helpers/analysisContext';
import { endOf } from '../helpers/spanText';

/**
 * `Logger` is read by destructuring: its type is an interface token and the build cannot follow it to its
 * `useInterface<ILogger>()` call. Each site below reads it once, between the marks.
 */
const HEAD = `
import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, SqlRepo, type ILogger, type IRepo } from './shared';

const TOKENS = { Logger: useInterface<ILogger>(), Repo: useInterface<IRepo>() } as const;
const { Logger } = TOKENS;
class Service { constructor(readonly repo: IRepo) {} }
`;

const REPO = '{ token: useInterface<IRepo>(), provider: SqlRepo }';

interface Site {
  name: string;
  /** The template, with the refused read between ‹ and ›. */
  source: string;
  /** A use site names the container it reads. A registration site does not. */
  useSite: boolean;
}

const SITES: Site[] = [
  { name: 'registration', useSite: false, source: `export const c = defineBuilderConfig({ name: 'A', injections: [{ token: ‹Logger›, provider: ConsoleLogger }] });` },
  {
    name: 'dependencies',
    useSite: false,
    source: `export const c = defineBuilderConfig({ name: 'A', injections: [${REPO}, { token: Service, useFactory: true, dependencies: [‹Logger›], provider: () => new Service({ find() {} }) }] });`,
  },
  {
    name: 'dependencies { all }',
    useSite: false,
    source: `export const c = defineBuilderConfig({ name: 'A', injections: [${REPO}, { token: Service, useFactory: true, dependencies: [{ all: ‹Logger› }], provider: () => new Service({ find() {} }) }] });`,
  },
  { name: 'expects', useSite: false, source: `export const p = definePartialConfig({ expects: [‹Logger›], injections: [${REPO}] });` },
  {
    name: 'useExisting',
    useSite: false,
    source: `export const c = defineBuilderConfig({ name: 'A', injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }, { token: useInterface<IRepo>(), useExisting: ‹Logger› }] });`,
  },
  { name: 'roots', useSite: false, source: `export const c = defineBuilderConfig({ name: 'A', optimization: { mode: 'closed', roots: [‹Logger›] }, injections: [${REPO}] });` },
  { name: 'resolve', useSite: true, source: `export const c = defineBuilderConfig({ name: 'A', injections: [${REPO}] });\nc.resolve(‹Logger›);` },
  { name: 'resolveAll', useSite: true, source: `export const c = defineBuilderConfig({ name: 'A', injections: [${REPO}] });\nc.resolveAll(‹Logger›);` },
  {
    name: 'resolveMany',
    useSite: true,
    source: `export const c = defineBuilderConfig({ name: 'A', injections: [${REPO}] });\nc.resolveMany([useInterface<IRepo>(), ‹Logger›]);`,
  },
];

function errorsOf(template: string): { errors: AnalysisError[]; start: number; end: number } {
  const { text, start, end } = marked(`${HEAD}${template}\n`);
  const program = tokenObjectProgram({ 'main.ts': text });
  return { errors: new Analyzer(program, analysisContext()).extractAllErrors(), start, end };
}

describe('An interface token the build cannot follow is refused where it is read', () => {
  // The first program parses the lib and the marker types for the whole file: no test pays it.
  beforeAll(() => {
    errorsOf(SITES[0]!.source);
  });

  // One program per test: the nine in one test came too close to the time limit.
  it.each(SITES)('an unfollowable interface token is refused at every read site: $name', (site) => {
    const { errors, start, end } = errorsOf(site.source);
    const refused = errors.filter((error) => error.code === 'NEO_TOKEN_UNSUPPORTED');

    expect(refused, `${site.name}: one refusal`).toHaveLength(1);
    const error = refused[0] as AnalysisError;
    expect(error.message, `${site.name}: message`).toMatch(/^NEO_TOKEN_UNSUPPORTED: interface-token-unfollowed/);
    expect(error.context?.reason, `${site.name}: reason`).toBe('interface-token-unfollowed');
    // At the token expression, not at the registration around it.
    expect(error.origin.file, `${site.name}: file`).toBe(fixturePath('main.ts'));
    expect(error.origin.start, `${site.name}: start`).toBe(start);
    expect(endOf(error), `${site.name}: end`).toBe(end);
    // A use site names its container: that is how a build tells it from a registration read.
    expect(error.containerId !== undefined, `${site.name}: container`).toBe(site.useSite);
  });
});
