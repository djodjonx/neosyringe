import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Uses only the consumer's installed TypeScript, plugin, core and public declarations. */
export function checkTransformedConsumerTypes(consumer, requireConsumer) {
  const ts = requireConsumer('typescript');
  const transform = requireConsumer('@djodjonx/neosyringe-plugin/transformer');
  const { TSContext } = requireConsumer('@djodjonx/neosyringe-core/context');
  const directory = path.join(consumer, 'resolve-type-contract');
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'index.ts');
  const configFile = path.join(directory, 'tsconfig.json');
  const config = { compilerOptions: {
    target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler',
    strict: true, skipLibCheck: true, types: [], lib: ['ES2022'],
  }, files: ['index.ts'] };
  writeFileSync(configFile, JSON.stringify(config));
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, directory, undefined, configFile);
  try {
    for (const profile of ['full', 'minimal']) for (const closed of [false, true]) for (const invalid of [false, true]) {
      TSContext.reset();
      const calls = invalid
        ? 'target.resolve<Date>(Logger); target.resolveAll<Date>(Plugin); target.resolve<Date>(clock); target.resolveAll<Date>(tick); target.resolve<Date>(count); target.resolveAll<Date>(size);'
        : 'const logger: Logger = target.resolve<Logger>(Logger); const plugins: Plugin[] = target.resolveAll(Plugin); const now: number = target.resolve(clock).now(); const sizes: number[] = target.resolveAll(size);';
      writeFileSync(file, `import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
export class Logger { log(): string { return 'ok'; } }
export class Consumer { readonly ready = true; }
export interface Clock { now(): number; }
const clock = useInterface<Clock>();
// The class of the property tokens: a token names a parameter of its constructor. It is not registered.
export class Settings { constructor(readonly count: number, readonly size: number) {} }
const count = useProperty<number>(Settings, 'count');
// A list is read from multi tokens of their own: resolve() of a multi token and resolveAll() of a single one are both refused.
export class Plugin { run(): void {} }
export interface Tick { at(): number; }
const tick = useInterface<Tick>();
const size = useProperty<number>(Settings, 'size');
const container = defineBuilderConfig({ name: 'PackedTypeContract', runtime: { profile: '${profile}' },
  ${closed ? 'optimization: { mode: "closed", roots: [Logger, Consumer, clock, count, { all: Plugin }, { all: tick }, { all: size }] },' : ''}
  injections: [{ token: Logger }, { token: clock, useValue: { now: () => 1 } }, { token: count, useFactory: true, dependencies: [], provider: () => 2 },
    { token: Plugin, multi: true }, { token: tick, useFactory: true, dependencies: [], provider: () => ({ at: () => 1 }), multi: true }, { token: size, useFactory: true, dependencies: [], provider: () => 3, multi: true },
    { token: Consumer, useFactory: true, dependencies: [Logger, { all: Plugin }, clock, { all: tick }, count, { all: size }], provider: (ctx) => {
    const target = ctx; ${calls} return new Consumer();
  } }],
});
{ const target = container; ${calls} }
`);
      const source = ts.createProgram([file], parsed.options);
      const transformed = transform(source, undefined, { project: configFile }, { ts });
      if (!transformed.getSourceFile(file)?.text.includes('class NeoContainer_')) throw new Error('consumer type probe was not transformed');
      for (const [label, program] of [['source', source], ['transformed', transformed]]) {
        const diagnostics = ts.getPreEmitDiagnostics(program);
        const codes = diagnostics.map(item => item.code);
        const expected = invalid ? Array.from({ length: 12 }, () => 2345) : [];
        if (JSON.stringify(codes) !== JSON.stringify(expected)) {
          throw new Error(`packed ${profile}/${closed ? 'closed' : 'open'}/${label}: expected ${expected}, received ${codes}\n`
            + diagnostics.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
        }
      }
    }
  } finally { TSContext.reset(); }
}
