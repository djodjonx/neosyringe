import { originalPositionFor, TraceMap } from '@jridgewell/trace-mapping';
import { afterEach, describe, expect, it } from 'vitest';
import { canonicalPath } from '../src/analysisCache';
import { neoSyringePlugin } from '../src/index';
import { callHook, captured, Hooks } from './helpers/session-harness';
import { IMPORT_GREETER, IMPORT_MARKER, loaderUse, VueProject } from './helpers/vue-project';

// A Vite dev server compiles the script of a component inside `X.vue` (#468): the token calls are replaced there.
// A TypeScript program built in the worker takes seconds under load: the suite says its own limit.
const TIMEOUT = 30_000;

let project: VueProject | undefined;

afterEach(async () => {
  await project?.release();
  project = undefined;
});

const CALL = 'useInterface<IGreeter>()';
const RESOLVE = `const greeter = container.resolve(${CALL});`;

/** A component with one `setup` script that resolves `IGreeter`. */
function component(...lines: string[]): string {
  return [
    '<script setup lang="ts">',
    IMPORT_MARKER,
    IMPORT_GREETER,
    "import { container } from './container';",
    ...lines,
    '</script>',
    '<template><p>{{ greeter.greet() }}</p></template>',
    '',
  ].join('\n');
}

describe('a raw Vue component in the Vite dev server', { timeout: TIMEOUT }, () => {
  it('both script blocks get the container id', async () => {
    project = new VueProject();
    const vite = await project.vite('serve');
    const id = project.greeterId(vite);
    // The first block calls with a type the second imports, the second with the function the first imports too.
    const source = [
      '<!-- <script lang="ts">const no = useInterface<IGreeter>();</script> -->',
      "<script lang='ts'>",
      IMPORT_MARKER,
      "import { container } from './container';",
      'export const first = () => container.resolve(useInterface<IGreeter>());',
      '</script>',
      '<script',
      '  generic="T extends Record<string, number>"',
      '  setup',
      '  lang=ts',
      '>',
      IMPORT_MARKER,
      IMPORT_GREETER,
      'const second = useInterface<IGreeter>();',
      '</script>',
      '<template>',
      '  <template v-if="1 < 2"><p title="</template>">{{ second }} useInterface&lt;IGreeter&gt;() {{ \'</template>\' }}</p></template>',
      '  <script lang="ts">const nested = useInterface<IGreeter>();</script>',
      '</template>',
      '<docs><script lang="ts">const doc = useInterface<IGreeter>();</script></docs>',
      '<style>p::after { content: "useInterface<IGreeter>()" }</style>',
      '',
    ].join('\r\n');
    const expected = source
      .replace('container.resolve(useInterface<IGreeter>())', `container.resolve(${id})`)
      .replace('const second = useInterface<IGreeter>()', `const second = ${id}`);

    expect(project.transform(vite, source)?.code).toBe(expected);
  });

  it('a tsx script is replaced', async () => {
    project = new VueProject();
    const vite = await project.vite('serve');
    const id = project.greeterId(vite);
    const source = [
      '<script lang="tsx">',
      IMPORT_MARKER,
      IMPORT_GREETER,
      `export const view = () => <p>{${CALL}}</p>;`,
      '</script>',
      '',
    ].join('\n');

    expect(project.transform(vite, source)?.code).toBe(source.replace(CALL, id));
  });

  it('the map keeps component lines', async () => {
    project = new VueProject();
    const vite = await project.vite('serve');
    const source = component('const greeter = container.resolve(useInterface<', '  IGreeter', '>());', 'const after = 1;');

    const output = project.transform(vite, source);
    const generated = output?.code.split('\n') ?? [];
    const line = generated.findIndex((text) => text === 'const after = 1;') + 1;

    // Two lines of the call are gone: the line below it moved up, and the map says where it was.
    expect(line).toBe(source.split('\n').indexOf('const after = 1;') - 1);
    const position = originalPositionFor(new TraceMap(output?.map as ConstructorParameters<typeof TraceMap>[0]), { line, column: 0 });
    expect(position).toMatchObject({ source: project.file('App.vue'), line: source.split('\n').indexOf('const after = 1;') + 1 });
  });

  it('no TS call is untouched', async () => {
    project = new VueProject();
    const vite = await project.vite('serve');
    const id = project.greeterId(vite);
    const javaScript = `<script setup>\n${IMPORT_MARKER}\nconst greeter = useInterface();\n</script>\n`;
    const untouched: Record<string, string> = {
      'no script': '<template><p>useInterface()</p></template>\n',
      'an empty script': '<script setup lang="ts"></script>\n<template><p /></template>\n',
      'a JavaScript script': javaScript,
      'the call only in the template': `<script setup lang="ts">\n${IMPORT_MARKER}\n</script>\n<template><p>{{ ${CALL} }}</p></template>\n`,
      'a script from another file': `<script lang="ts" src="./logic.ts">\n</script>\n<template><p /></template>\n`,
      'a commented script': `<!--\n${component(RESOLVE)}-->\n`,
    };

    for (const [name, source] of Object.entries(untouched)) expect(project.transform(vite, source), name).toBeUndefined();
    // The same plugin does replace the call of a TypeScript script.
    expect(project.transform(vite, component(RESOLVE))?.code).toBe(component(RESOLVE).replace(CALL, id));
  });

  it('a container is untouched', async () => {
    project = new VueProject();
    const vite = await project.vite('serve');
    const id = project.greeterId(vite);
    for (const [imported, called] of [['defineBuilderConfig', 'defineBuilderConfig'], ['defineBuilderConfig as make', 'make']]) {
      const source = component(
        `import { ${imported} } from '@djodjonx/neosyringe';`,
        'class Local implements IGreeter { greet() { return "local"; } }',
        `const local = ${called}({ injections: [{ token: useInterface<IGreeter>(), provider: Local }] });`,
        'const greeter = local.resolve(useInterface<IGreeter>());',
      );
      expect(project.transform(vite, source), called).toBeUndefined();
    }
    // A partial is no container: its token is replaced, and nothing else is written.
    const partial = component(
      "import { definePartialConfig } from '@djodjonx/neosyringe';",
      'class Local implements IGreeter { greet() { return "local"; } }',
      'const greeter = definePartialConfig({ injections: [{ token: useInterface<IGreeter>(), provider: Local }] });',
    );
    expect(project.transform(vite, partial)?.code).toBe(partial.replace(CALL, id));
  });

  it('a build keeps the component check', async () => {
    project = new VueProject();
    const source = component(RESOLVE, 'const other = container.resolve(useInterface<IOther>());').replace('{ IGreeter }', '{ IGreeter, IOther }');
    const serve = await project.vite('serve');
    const id = project.greeterId(serve);
    expect(project.transform(serve, source)?.code ?? '').toContain(`container.resolve(${id})`);

    const build = await project.vite('build');
    build.buildStart();
    project.greeterId(build);
    expect(project.transform(build, source)).toBeUndefined();
    const script = source.slice(source.indexOf('>\n') + 2, source.indexOf('</script>'));
    expect(project.transform(build, script, 'App.vue?vue&type=script&setup=true&lang.ts')?.code ?? '').toContain(`container.resolve(${id})`);
    expect(captured(() => build.buildEnd())).toContain('NEO_MISSING_PROVIDER');
  });

  it('an unregistered class is not reported', async () => {
    project = new VueProject();
    const vite = await project.vite('serve');
    const id = project.greeterId(vite);
    const calls = ['class Missing {}', 'const missing = container.resolve(Missing);', 'const other = container.resolve(useInterface<IOther>());'];
    const source = component(RESOLVE, ...calls).replace('{ IGreeter }', '{ IGreeter, IOther }');

    expect(project.transform(vite, source)?.code ?? '').toContain(`container.resolve(${id})`);
    expect(captured(() => vite.buildEnd())).toBe('');
    expect(project.seen.warnings).toEqual([]);
    // The check is on: the same calls in a TypeScript module are reported while the server serves.
    const moduleText = [IMPORT_MARKER, IMPORT_GREETER, "import { container } from './container';", ...calls.slice(0, 2), ''].join('\n');
    expect(captured(() => void project!.transform(vite, moduleText, 'module.ts'))).toContain('Missing');
  });

  it.each(['ts', 'tsx'])('the script module of a %s component is not checked', async (lang) => {
    project = new VueProject();
    const vite = await project.vite('serve');
    const id = project.greeterId(vite);
    const calls = ['class Missing {}', 'const missing = container.resolve(Missing);', 'const other = container.resolve(useInterface<IOther>());'];
    const source = component(RESOLVE, ...calls).replace('{ IGreeter }', '{ IGreeter, IOther }').replace('lang="ts"', `lang="${lang}"`);
    const whole = project.transform(vite, source)?.code ?? '';
    expect(whole).toContain(`container.resolve(${id})`);

    // The Vue plugin serves a `tsx` script as a module of its own, compiled from what the component became.
    const script = whole.slice(whole.indexOf('>\n') + 2, whole.indexOf('</script>'));
    const name = `App.vue?vue&type=script&setup=true&lang.${lang}`;
    expect(captured(() => void project!.transform(vite, script, name))).toBe('');
    expect(captured(() => vite.buildEnd())).toBe('');
    expect(project.seen.warnings).toEqual([]);
  });

  it('only Vite takes a raw component', async () => {
    project = new VueProject();
    const id = project.file('App.vue');
    const taken: Record<string, boolean> = {
      'vite serve': project.takes(await project.vite('serve'), id),
      'vite build': project.takes(await project.vite('build'), id),
    };
    for (const framework of ['rollup', 'esbuild'] as const) {
      const plugin = neoSyringePlugin.raw({}, { framework, versions: {} });
      taken[framework] = project.takes(new Hooks(plugin as object), id);
      callHook(plugin as object, 'closeWatcher', { meta: { watchMode: false } }, []);
    }
    for (const framework of ['webpack', 'rspack'] as const) {
      const use = loaderUse(framework, project.dir);
      expect(use({ resource: project.file('a.ts') }), framework).toHaveLength(1);
      taken[framework] = use({ resource: id }).length > 0;
    }

    expect(taken).toEqual({ 'vite serve': true, 'vite build': false, rollup: false, esbuild: false, webpack: false, rspack: false });
  });

  it('the interface file is watched', async () => {
    project = new VueProject();
    const vite = await project.vite('serve');
    expect(project.transform(vite, component(RESOLVE))).toBeDefined();

    // The bundler is given the canonical path: `/` on Windows too.
    expect(project.seen.watched).toContain(canonicalPath(project.file('types.ts')));
    expect(project.seen.watched.filter((file) => file.includes('.vue'))).toEqual([]);
    project.watchChange(vite, 'types.ts');
    expect(project.seen.invalidated).toEqual([project.file('App.vue')]);
  });
});
