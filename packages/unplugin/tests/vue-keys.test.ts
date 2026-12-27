import { createRequire } from 'node:module';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { callHook, captured, Hooks } from './helpers/session-harness';
import { VueProject } from './helpers/vue-project';

// #574: a component is not a file of the program. A class it names a token with is answered from the container's own reads.
// A TypeScript program built in the worker takes seconds under load: the suite says its own limit.
const TIMEOUT = 30_000;

let project: VueProject | undefined;

afterEach(async () => {
  await project?.release();
  project = undefined;
});

const FOO = "export class Foo { readonly name: string = 'foo'; }\n";

/** A container that holds `Foo` by its interface key, over `provider`. */
function containerOver(provider: 'Foo' | 'Fake'): string {
  return [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    provider === 'Foo' ? "import { Foo } from './foo';" : "import type { Foo } from './foo';",
    "class Fake { readonly name: string = 'fake'; }",
    `export const container = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: ${provider} }] });`,
    '',
  ].join('\n');
}

function component(...lines: string[]): string {
  return ['<script setup lang="ts">', ...lines, '</script>', '<template><p>{{ name }}</p></template>', ''].join('\n');
}

/** Runs `script` as a module beside `modules`, the way a bundle would, and returns what it exports. */
function run(script: string, modules: Record<string, string>): Record<string, unknown> {
  const loaded = new Map<string, Record<string, unknown>>();
  const load = (code: string): Record<string, unknown> => {
    const { outputText } = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} as Record<string, unknown> };
    const require = (id: string): unknown => {
      const source = modules[id];
      if (source === undefined) return createRequire(import.meta.url)(id);
      let found = loaded.get(id);
      if (!found) loaded.set(id, found = load(source));
      return found;
    };
    new Function('module', 'exports', 'require', outputText)(module, module.exports, require);
    return module.exports;
  };
  return load(script);
}

const scriptOf = (source: string): string => source.slice(source.indexOf('>\n') + 2, source.indexOf('</script>'));

describe('a raw Vue component that names a token by its class', { timeout: TIMEOUT }, () => {
  it('setup script', async () => {
    const imports = ["import { container } from './container';", "import { Foo } from './foo';"];
    const names: unknown[] = [];
    for (const order of [imports, [...imports].reverse()]) {
      project = new VueProject();
      project.workspace.writeFiles(project.dir, { 'foo.ts': FOO, 'container.ts': containerOver('Foo') });
      const vite: Hooks = await project.vite('serve');
      const source = component(...order, 'const name = container.resolve(Foo).name;');
      const script = scriptOf(project.transform(vite, source)?.code ?? source);
      const built = project.transform(vite, containerOver('Foo'), 'container.ts')?.code ?? '';

      names.push(run(`${script}export { name };\n`, { './container': built, './foo': FOO }).name);
      await project.release();
      project = undefined;
    }

    expect(names).toEqual(['foo', 'foo']);
  });

  it('component refused', async () => {
    project = new VueProject();
    project.workspace.writeFiles(project.dir, { 'foo.ts': FOO, 'container.ts': containerOver('Fake') });
    const build = await project.vite('build');
    build.buildStart();
    project.transform(build, containerOver('Fake'), 'container.ts');
    const source = component("import { container } from './container';", "import { Foo } from './foo';", 'const name = container.resolve(Foo).name;');

    const errors = captured(() => {
      project!.transform(build, scriptOf(source), 'App.vue?vue&type=script&setup=true&lang.ts');
      callHook(build.plugin, 'buildEnd', {}, []);
    });

    expect(errors).toContain("'Foo' is registered by useInterface<Foo>(), and the class Foo is written here");
  });
});
