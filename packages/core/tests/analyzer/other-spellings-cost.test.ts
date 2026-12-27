import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { snapshotForView } from '../../src/analyzer/snapshot';
import { resolveProjectConfig } from '../../src/resolveProjectConfig';
import { TSContext } from '../../src/TSContext';
import { createFastProgram, warmLibCache } from '../fastProgram';

/**
 * The other spelling of a token is read from the reads of the container alone: another file costs the graphs no request of
 * the compiler. The reads are counted, not timed (#552, #574).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const neosyringeEntry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');
const scratch: string[] = [];
const IMPORT = "import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n";

function project(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-spellings-'));
  scratch.push(root);
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@acme/unit', version: '1.0.0' }));
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, lib: ['ES5'], types: [],
      paths: { '@djodjonx/neosyringe': [neosyringeEntry] },
    },
    include: ['src'],
  }));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, 'src', name), text);
  return root;
}

/** The snapshot of a project, and how many reads of `view.semantics` it has made. */
function analysis(files: Record<string, string>) {
  const root = project(files);
  const resolved = resolveProjectConfig(root);
  const view = TSContext.view(createFastProgram(resolved.fileNames, resolved.options));
  let reads = 0;
  const semantics = new Proxy(view.semantics, {
    get(target, key) {
      const member: unknown = Reflect.get(target, key);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]) => {
        reads += 1;
        return Reflect.apply(member, target, args) as unknown;
      };
    },
  });
  const counted = new Proxy(view, {
    get(target, key) {
      if (key === 'semantics') return semantics;
      const member: unknown = Reflect.get(target, key);
      return typeof member === 'function' ? (member.bind(target) as unknown) : member;
    },
  });
  return { snapshot: snapshotForView(counted, { root, validation: 'strict' }), reads: () => reads };
}

/** The reads the graphs make once the registrations are collected. */
function readsOfGraphs(files: Record<string, string>): number {
  const { snapshot, reads } = analysis(files);
  snapshot.collection();
  const collected = reads();
  expect(snapshot.graphs()).toHaveLength(1);
  return reads() - collected;
}

/** A file of calls, none of them a read of a container. */
const OTHER_CALLS = `import { container, Service } from './container';
const items: number[] = [];
const twice = (value: number): number => value * 2;
const now = (): number => 0;
items.push(twice(1), now(), Math.max(1, 2));
items.forEach(twice);
export const all = items.map(twice).concat(items.slice(0, 1));
`;

describe('the other spelling of a token', () => {
  beforeAll(() => {
    warmLibCache();
  });

  afterAll(() => {
    for (const directory of scratch) rmSync(directory, { recursive: true, force: true });
  });

  it.each([
    ['no class registered through its interface', `export interface Port { send(): void }
export class Sender implements Port { send(): void {} }
export class Service {}
export const container = defineBuilderConfig({ injections: [{ token: Service }, { token: useInterface<Port>(), provider: Sender }] });
`, `${OTHER_CALLS}export const service = container.resolve(Service);\n`],
    ['no token keyed by its class', `export class Service {}
export const container = defineBuilderConfig({ injections: [{ token: useInterface<Service>(), provider: Service }] });
`, `${OTHER_CALLS}const none = <T>(): T[] => [];\nexport const empty = none<number>();\n// resolve\n`],
  ])('reads no call of another file that cannot matter: %s', (_name, container, calls) => {
    const without = readsOfGraphs({ 'container.ts': `${IMPORT}${container}`, 'calls.ts': 'export const nothing = 0;\n' });
    const withCalls = readsOfGraphs({ 'container.ts': `${IMPORT}${container}`, 'calls.ts': calls });
    expect(withCalls).toBe(without);
  });

  const CONTAINER = `${IMPORT}export class Box<T = number> { value?: T }
export class Service {}
export const container = defineBuilderConfig({ injections: [{ token: useInterface<Box>(), provider: Box }, { token: Service }] });
`;

  it('other files free', () => {
    const without = readsOfGraphs({ 'container.ts': CONTAINER, 'calls.ts': 'export const nothing = 0;\n' });
    const withCalls = readsOfGraphs({
      'container.ts': CONTAINER,
      'calls.ts': `${IMPORT}import { Box, Service, container } from './container';
export const both = [container.resolve(Box), container.resolve(useInterface<Service>())];
`,
    });
    expect(withCalls).toBe(without);
  });

  it('answers both spellings from the registrations alone', () => {
    const { snapshot } = analysis({
      'container.ts': CONTAINER,
      'calls.ts': `${IMPORT}import { Box, Service, container } from './container';
export const both = [container.resolve(Box), container.resolve(useInterface<Service>())];
`,
    });
    const [graph] = snapshot.graphs();
    expect([...graph?.otherSpellings?.values() ?? []].map((spelling) => spelling.classToken?.name)).toEqual(['Box', undefined]);
  });

  it('counts no dependencies of an object that is no registration', () => {
    const { snapshot } = analysis({
      'container.ts': `${IMPORT}export class Box<T = number> { value?: T }
class Fake {}
export const container = defineBuilderConfig({ injections: [{ token: useInterface<Box>(), provider: Fake }] });
`,
      'meta.ts': `import { Box } from './container';
export const meta = { dependencies: [Box] };
export const listed = { token: 'meta', dependencies: [Box] };
`,
    });
    const [graph] = snapshot.graphs();
    expect(graph?.otherSpellings).toBeUndefined();
  });

  it('prints a refused factory context call once for the containers that extend its partial', () => {
    const builder = (name: string): string => `${IMPORT}import { part } from './part';
export const ${name} = defineBuilderConfig({ name: '${name}', extends: [part] });
`;
    const { snapshot } = analysis({
      'first.ts': builder('first'),
      'second.ts': builder('second'),
      'part.ts': `${IMPORT}class Box<T = number> { value?: T }
export class Holder { constructor(readonly box: unknown) {} }
export const part = definePartialConfig({ injections: [
  { token: useInterface<Box>(), provider: Box },
  { token: Holder, useFactory: true, dependencies: [useInterface<Box>()], provider: (k) => new Holder(k.resolve(Box)) },
] });
void defineBuilderConfig;
`,
    });
    expect(snapshot.diagnostics().map((error) => error.code)).toEqual(['NEO_UNDECLARED_FACTORY_DEP']);
  });
});
