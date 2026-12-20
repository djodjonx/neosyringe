import { afterEach, describe, expect, it, vi } from 'vitest';
import { neoSyringePlugin } from '../src/index';

const typescriptVersion = vi.hoisted(() => ({ current: '5.9.3' }));

vi.mock('typescript', async () => {
  const actual = await vi.importActual<typeof import('typescript')>('typescript');
  return {
    ...actual,
    get version() {
      return typescriptVersion.current;
    },
  };
});

const MESSAGE = (version: string): string =>
  `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 || ~7.1.2; found ${version}. Install a supported version: npm install -D "typescript@~5.9.3 || ~6.0.3 || ~7.1.2".`;

const PRE_RELEASE_LINE = '[neosyringe-plugin] typescript 6.1.0-beta is a pre-release: NeoSyringe cannot compare it with the supported range ~5.9.3 || ~6.0.3 || ~7.1.2.';

let consoleWarn: ReturnType<typeof vi.spyOn> | undefined;

afterEach(() => {
  consoleWarn?.mockRestore();
  consoleWarn = undefined;
});

function buildStart(warn: (message: string) => void): void {
  const plugin = neoSyringePlugin.vite();
  const hook: unknown = Reflect.get(plugin, 'buildStart');
  if (typeof hook !== 'function') throw new Error('buildStart is missing');
  Reflect.apply(hook, { warn }, []);
}

describe('plugin typescript range', () => {
  it('buildStart throws NEO_TYPESCRIPT_UNSUPPORTED on 7.0.2', () => {
    for (const version of ['7.0.2']) {
      typescriptVersion.current = version;
      const warnings: string[] = [];
      expect(() => buildStart((message) => warnings.push(message))).toThrow(MESSAGE(version));
      expect(warnings).toEqual([]);
    }
  });

  it('a pre-release warns once over two builds and the build continues', () => {
    typescriptVersion.current = '6.1.0-beta';
    const plugin = neoSyringePlugin.vite();
    const hook: unknown = Reflect.get(plugin, 'buildStart');
    if (typeof hook !== 'function') throw new Error('buildStart is missing');
    const warnings: string[] = [];
    const warn = (message: string): void => { warnings.push(message); };
    expect(() => {
      Reflect.apply(hook, { warn }, []);
      Reflect.apply(hook, { warn }, []);
    }).not.toThrow();
    expect(warnings).toEqual([
      '[neosyringe-plugin] typescript 6.1.0-beta is a pre-release: NeoSyringe cannot compare it with the supported range ~5.9.3 || ~6.0.3 || ~7.1.2.',
    ]);
  });

  it('console.warn fallback warns once when the context has no warn', () => {
    typescriptVersion.current = '6.1.0-beta';
    consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const plugin = neoSyringePlugin.vite();
    const hook: unknown = Reflect.get(plugin, 'buildStart');
    if (typeof hook !== 'function') throw new Error('buildStart is missing');
    const context = {};
    Reflect.apply(hook, context, []);
    Reflect.apply(hook, context, []);
    expect(consoleWarn.mock.calls).toEqual([[PRE_RELEASE_LINE]]);
  });

  it('5.9.3 and 6.0.3 neither throw nor warn', () => {
    for (const version of ['5.9.3', '6.0.3']) {
      typescriptVersion.current = version;
      const warnings: string[] = [];
      expect(() => buildStart((message) => warnings.push(message))).not.toThrow();
      expect(warnings).toEqual([]);
    }
  });
});
