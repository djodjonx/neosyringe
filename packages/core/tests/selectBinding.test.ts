import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { runtimeOf } from '../src/bindings/typescript-classic/select';
import type { NativeCompiler } from '../src/bindings/typescript-native';
import { selectBinding } from '../src/TSContext';
import { nativeOnlyMessage } from '../src/typescriptSupport';

/** The 7.1 modules from the `typescript-native` alias: the root `typescript` of this package is 5.9. */
async function nativeCompiler(): Promise<NativeCompiler> {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  return { sync, ast, is, fs };
}

// Acceptance line -> test (`describe::test`):
// A2 selectBinding by version::each version bound picks its binding
// A2 selectBinding by version::7.1.2-beta is native and unknown
// A3 selectBinding by version::the loader runs on 7.1.2 only
// A4 selectBinding by version::5.9.3 and 6.0.3 give the classic binding
// A4 selectBinding by version::a pre-release gives the binding and unknown
// A4 selectBinding by version::no argument reads the installed compiler
// A4 selectBinding by version::the binding reads with the module it was given

const RANGE = '~5.9.3 || ~6.0.3 || ~7.1.2';
const message = (version: string): string =>
  `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${RANGE}; found ${version}. Install a supported version: npm install -D "typescript@${RANGE}".`;

describe('selectBinding by version', () => {
  it.each(['7.1.1', '7.0.9', '7.2.0', '5.9.2', '6.0.2', '5.8.0', '6.1.0'])('%s is unsupported with the exact message and no binding', (version) => {
    expect(selectBinding({ version })).toEqual({ unsupported: message(version) });
  });

  it('version table', () => {
    for (const version of ['7.2.0-dev.20261217.1', '7.0.0-dev.1', '8.0.0-beta', '7.1.0-beta', '7.1.1-rc']) {
      expect(selectBinding({ version }), version).toEqual({ unsupported: message(version) });
    }
    for (const [version, id] of [
      ['7.1.2-beta', 'typescript-native'],
      ['7.1.3-dev.1', 'typescript-native'],
      ['6.1.0-beta', 'typescript-classic'],
      ['6.0.3-beta.1', 'typescript-classic'],
    ] as const) {
      const picked = selectBinding({ version });
      if ('unsupported' in picked) throw new Error(picked.unsupported);
      expect(picked.unknown, version).toBe(true);
      expect(picked.binding.id, version).toBe(id);
    }
  });

  it.each(['5.9.3', '6.0.3'])('%s gives the classic binding', (version) => {
    const picked = selectBinding({ version });
    expect(picked).not.toHaveProperty('unsupported');
    expect(picked).not.toHaveProperty('unknown');
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    expect(picked.binding.id).toBe('typescript-classic');
    expect(picked.binding.version).toBe(version);
  });

  it('a pre-release gives the binding and unknown', () => {
    const picked = selectBinding({ version: '6.0.3-beta.1' });
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    expect(picked.unknown).toBe(true);
    expect(picked.binding.version).toBe('6.0.3-beta.1');
  });

  it('no argument reads the installed compiler', () => {
    const picked = selectBinding();
    expect(picked).not.toHaveProperty('unsupported');
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    expect(picked.binding.version).toBe(ts.version);
    // The version only is enough: the compiler is loaded at the first read.
    const only = selectBinding({ version: ts.version });
    if ('unsupported' in only) throw new Error(only.unsupported);
    const parsed = only.binding.parseFile('a.ts', 'export const a = 1;\n');
    expect(parsed.syntax.kindOf(parsed.root)).toBe('SourceFile');
  });

  it('the binding reads with the module it was given', () => {
    const created: string[] = [];
    const module: typeof ts = { ...ts, createSourceFile: (name, ...rest) => (created.push(name), ts.createSourceFile(name, ...rest)) };
    const picked = selectBinding({ version: ts.version, module });
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    picked.binding.parseFile('given.ts', 'export const a = 1;\n');
    expect(created).toEqual(['given.ts']);
  });

  it('each version bound picks its binding', async () => {
    const compiler = await nativeCompiler();
    const native = (): NativeCompiler => compiler;
    for (const version of ['7.1.2', '7.1.3']) {
      const picked = selectBinding({ version, native });
      if ('unsupported' in picked) throw new Error(picked.unsupported);
      expect(picked.unknown, `${version} is not a pre-release`).toBeUndefined();
      expect(picked.binding.id, version).toBe('typescript-native');
      expect(picked.binding.version, version).toBe(version);
    }
    for (const version of ['5.9.3', '6.0.3']) {
      const picked = selectBinding({ version, native });
      if ('unsupported' in picked) throw new Error(picked.unsupported);
      expect(picked.binding.id, version).toBe('typescript-classic');
    }
  });

  it('7.1.2-beta is native and unknown', async () => {
    const compiler = await nativeCompiler();
    const picked = selectBinding({ version: '7.1.2-beta', native: () => compiler });
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    expect(picked.unknown).toBe(true);
    expect(picked.binding.id).toBe('typescript-native');
    expect(picked.binding.version).toBe('7.1.2-beta');
  });

  it('the loader runs on 7.1.2 only', async () => {
    const compiler = await nativeCompiler();
    let loads = 0;
    const native = (): NativeCompiler => {
      loads += 1;
      return compiler;
    };
    const classic = selectBinding({ version: '6.0.3', module: ts, native });
    if ('unsupported' in classic) throw new Error(classic.unsupported);
    classic.binding.parseFile('a.ts', 'export const a = 1;\n');
    expect(loads, 'a 6.0.3 read never loads the 7.1 modules').toBe(0);

    const picked = selectBinding({ version: '7.1.2', native });
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    try {
      expect(loads, 'choosing 7.1.2 loads nothing yet').toBe(0);
      const parsed = picked.binding.parseFile('a.ts', 'export const a = 1;\n');
      expect(parsed.syntax.kindOf(parsed.root)).toBe('SourceFile');
      expect(loads, 'the first read loads the 7.1 modules once').toBe(1);
      picked.binding.parseFile('b.ts', 'export const b = 2;\n');
      expect(loads, 'a second read does not load them again').toBe(1);
    } finally {
      picked.binding.close?.();
    }
  });
});

/**
 * A folder with a `typescript` package whose modules say who they are: enough to see which folder is read, and when.
 * A read of it fails in the native binding, which has nothing to call.
 */
function folderWithTypeScript(version: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'from-ts-'));
  const modules = path.join(root, 'node_modules/typescript');
  mkdirSync(path.join(modules, 'ast'), { recursive: true });
  const exports = { '.': './index.js', './sync': './sync.js', './ast': './ast/index.js', './ast/is': './ast/is.js', './fs': './fs.js' };
  writeFileSync(path.join(modules, 'package.json'), JSON.stringify({ name: 'typescript', version, exports }));
  writeFileSync(path.join(modules, 'index.js'), `module.exports = { version: '${version}' };\n`);
  for (const file of ['sync.js', 'ast/index.js', 'ast/is.js', 'fs.js']) {
    writeFileSync(path.join(modules, file), `globalThis.__neoFrom.push('${file}'); module.exports = {};\n`);
  }
  writeFileSync(path.join(root, 'package.json'), '{}');
  return root;
}

describe('selectBinding from a folder', () => {
  it('from names the file of the 7.1 modules, read at first read; native wins', () => {
    const loaded: string[] = [];
    Reflect.set(globalThis, '__neoFrom', loaded);
    const folders = [folderWithTypeScript('7.1.2'), folderWithTypeScript('7.1.2'), folderWithTypeScript('7.1.2'), folderWithTypeScript(ts.version)] as const;
    const read = (picked: ReturnType<typeof selectBinding>): void => {
      if ('unsupported' in picked) throw new Error(picked.unsupported);
      try {
        picked.binding.parseFile('a.ts', 'export const a = 1;\n');
      } finally {
        picked.binding.close?.();
      }
    };
    try {
      const files = [path.join(folders[0], 'package.json'), pathToFileURL(path.join(folders[1], 'package.json')).href];
      for (const from of files) {
        loaded.length = 0;
        const options = { version: '7.1.2', from };
        const picked = selectBinding(options);
        expect(loaded, 'the choice loads nothing').toEqual([]);
        // The stand-in modules hold no compiler: the read fails after it loaded them.
        expect(() => read(picked)).toThrow();
        expect(loaded, from).toEqual(['sync.js', 'ast/index.js', 'ast/is.js', 'fs.js']);
      }

      loaded.length = 0;
      let calls = 0;
      const native = (): NativeCompiler => {
        calls += 1;
        throw new Error('the native modules');
      };
      const options = { version: '7.1.2', from: path.join(folders[2], 'package.json'), native };
      const both = selectBinding(options);
      expect(calls, 'the choice loads nothing').toBe(0);
      expect(() => read(both)).toThrow('the native modules');
      expect(calls).toBe(1);
      expect(loaded, 'native wins over from').toEqual([]);

      // A classic version ignores `from`: the stand-in of that folder has no compiler to parse with, the installed one does.
      const classic = selectBinding({ version: ts.version, from: path.join(folders[3], 'package.json') });
      if ('unsupported' in classic) throw new Error(classic.unsupported);
      const rootKind = (): string => {
        const parsed = classic.binding.parseFile('a.ts', 'export const a = 1;\n');
        return parsed.syntax.kindOf(parsed.root);
      };
      expect(rootKind, 'a classic version ignores from').not.toThrow();
      expect(rootKind()).toBe('SourceFile');
    } finally {
      for (const folder of folders) rmSync(folder, { recursive: true, force: true });
      Reflect.deleteProperty(globalThis, '__neoFrom');
    }
  });
});

describe('selectBinding by runtime (#416)', () => {
  const runtimes = [
    { runtime: { name: 'Bun', version: '1.5.0' }, command: 'bun add -d "typescript@~6.0.3"' },
    { runtime: { name: 'Deno', version: '2.9.9' }, command: 'deno add -D "npm:typescript@~6.0.3"' },
  ] as const;
  const refusal = ({ runtime, command }: (typeof runtimes)[number], version: string): string =>
    `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 on ${runtime.name}; found ${version} on ${runtime.name} ${runtime.version}. Install a supported version: ${command}.`;

  it('Bun and Deno ranges', () => {
    let loads = 0;
    const native = (): NativeCompiler => {
      loads += 1;
      throw new Error('the native modules');
    };
    for (const host of runtimes) {
      const { runtime } = host;
      for (const version of ['7.1.2', '7.1.2-beta', '7.0.2', '5.4.5', '7.2.0']) {
        expect(selectBinding({ version, runtime, native }), `${runtime.name} ${version}`).toEqual({ unsupported: refusal(host, version) });
      }
      for (const [version, unknown] of [['5.9.3', undefined], ['6.0.3', undefined], ['6.0.3-beta.1', true]] as const) {
        const picked = selectBinding({ version, runtime, native });
        if ('unsupported' in picked) throw new Error(picked.unsupported);
        expect(picked.binding.id, `${runtime.name} ${version}`).toBe('typescript-classic');
        expect(picked.unknown, `${runtime.name} ${version}`).toBe(unknown);
      }
    }
    expect(loads, 'the 7.1 modules are never loaded').toBe(0);
  });

  it('runtime before nativeOnly', () => {
    for (const host of runtimes) {
      for (const nativeOnly of ['bundler-plugin', 'vscode-extension'] as const) {
        expect(selectBinding({ version: '7.1.2', runtime: host.runtime, nativeOnly })).toEqual({ unsupported: refusal(host, '7.1.2') });
      }
    }
  });

  it('runtimeOf reads versions', () => {
    expect(typeof runtimeOf).toBe('function');
    expect(runtimeOf({ node: '24.3.0', bun: '1.5.0' })).toEqual({ name: 'Bun', version: '1.5.0' });
    expect(runtimeOf({ node: '24.2.0', deno: '2.9.9' })).toEqual({ name: 'Deno', version: '2.9.9' });
    expect(runtimeOf({ node: '24.3.0', bun: '1.5.0', deno: '2.9.9' })).toEqual({ name: 'Bun', version: '1.5.0' });
    expect(runtimeOf({ node: '22.15.0' })).toEqual({ name: 'Node', version: '22.15.0' });
    expect(runtimeOf(process.versions)).toEqual({ name: 'Node', version: process.versions.node });
  });
});

describe('the message of the editor (#473)', () => {
  const guide = 'https://djodjonx.github.io/neosyringe/tools/graph#vs-code-extension';
  const sentence = (version: string): string =>
    `typescript ${version} runs through the NeoSyringe VS Code extension only: install "NeoSyringe" (djodjonx.neosyringe-vscode): ${guide}`;
  const docs = (page: string): string => readFileSync(new URL(`../../../docs/${page}`, import.meta.url), 'utf8');

  it('the extension message ends with its guide', () => {
    expect(nativeOnlyMessage('vscode-extension', '7.1.2')).toBe(`NEO_TYPESCRIPT_UNSUPPORTED: ${sentence('7.1.2')}`);
    // The address is a page of this site and a heading of that page.
    const [, page = '', anchor] = /\/neosyringe\/([^#]+)#(.+)$/.exec(guide) ?? [];
    const slugs = [...docs(`${page}.md`).matchAll(/^## (.+)$/gm)].map((match) => (match[1] ?? '').toLowerCase().replaceAll(' ', '-'));
    expect(slugs).toContain(anchor);
  });

  it('errors.md quotes the extension message', () => {
    expect(docs('api/errors.md')).toContain(`\`${sentence('<version>')}\``);
  });
});
