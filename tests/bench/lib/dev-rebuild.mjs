import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The two shapes of the project: each consumer resolves a token by a token call, or writes none. */
export const SHAPES = ['token-calls', 'no-token-calls'];

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The samples of each copy on each shape, the copies taken in turn: what slows the machine for a while slows both.
 * `run(copy, shape)` gives `{ ms, cpuMs, load }`: one time for each rebuild of the run, and the load average of the run.
 */
export async function compare({ copies, runs, run }) {
  const rows = [];
  for (const shape of SHAPES) {
    const samples = copies.map(() => []);
    for (let index = 0; index < runs; index += 1) {
      for (const [at, copy] of copies.entries()) samples[at].push(await run(copy, shape));
    }
    for (const [at, copy] of copies.entries()) {
      rows.push({
        shape,
        copy: copy.name,
        ms: median(samples[at].flatMap((sample) => sample.ms)),
        cpuMs: median(samples[at].flatMap((sample) => sample.cpuMs)),
        load: median(samples[at].map((sample) => sample.load)),
      });
    }
  }
  return rows;
}

const change = (value, base) => {
  const percent = ((value - base) / base) * 100;
  return `${percent >= 0 ? '+' : ''}${percent.toFixed(1)} %`;
};

/** A markdown table: the first copy of a shape is the one the others are compared with. */
export function report(rows) {
  const lines = [
    '| shape | copy | median ms | median CPU ms | load average | ms vs base | CPU vs base |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    const base = rows.find((other) => other.shape === row.shape);
    const against = row === base ? '| | |' : `| ${change(row.ms, base.ms)} | ${change(row.cpuMs, base.cpuMs)} |`;
    lines.push(`| ${row.shape} | ${row.copy} | ${Math.round(row.ms)} | ${Math.round(row.cpuMs)} | ${Number(row.load.toFixed(1))} ${against}`);
  }
  return lines.join('\n');
}

/** The service the bench edits, and the value its `run` returns before the edit. */
export const EDITED = 7;

/** `modules` services that name each other by interface, one container that registers them all, one consumer for each. */
export function writeDevProject(dir, shape, modules) {
  const all = [...Array(modules).keys()];
  const file = (name, lines) => writeFileSync(join(dir, name), `${lines.join('\n')}\n`);
  mkdirSync(join(dir, 'src/s'), { recursive: true });
  for (const i of all) {
    const deps = [i * 2 + 1, i * 2 + 2].filter((dep) => dep < modules);
    file(`src/s/s${i}.ts`, [
      ...deps.map((dep) => `import type { I${dep} } from './s${dep}';`),
      `export interface I${i} { run${i}(): number }`,
      `export class S${i} implements I${i} { constructor(${deps.map((dep) => `private d${dep}?: I${dep}`).join(', ')}) {} `
        + `run${i}(): number { return ${i}${deps.map((dep) => ` + (this.d${dep} ? 1 : 0)`).join('')}; } }`,
    ]);
    file(`src/s/c${i}.ts`, shape === 'token-calls'
      ? [
        "import { useInterface } from '@djodjonx/neosyringe';",
        `import type { I${i} } from './s${i}';`,
        "import { container } from '../container';",
        `export const v${i} = (): number => container.resolve(useInterface<I${i}>()).run${i}();`,
      ]
      : [`import { S${i} } from './s${i}';`, `export const v${i} = (): number => new S${i}().run${i}();`]);
  }
  file('src/container.ts', [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    ...all.map((i) => `import { type I${i}, S${i} } from './s/s${i}';`),
    "export const container = defineBuilderConfig({ name: 'App', injections: [",
    ...all.map((i) => `  { token: useInterface<I${i}>(), provider: S${i} },`),
    '] });',
  ]);
  file('src/main.ts', [
    "import { container } from './container';",
    ...all.map((i) => `import { v${i} } from './s/c${i}';`),
    `export const total = (): number => (container ? ${all.map((i) => `v${i}()`).join(' + ')} : 0);`,
  ]);
  file('package.json', ['{"name":"app","type":"module","private":true}']);
  file('tsconfig.json', [JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [], lib: ['ES2022', 'DOM'],
    },
    include: ['src'],
  })]);
}
