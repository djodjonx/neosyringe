// The project the build bench builds: N classes in 5 layers, one file per class, 3 constructor dependencies each on the
// layer under it, a root over the last layer, and one container that registers them all.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const LAYERS = 5;
const DEPENDENCIES = ['a', 'b', 'c'];

/** The class names of each layer, the remainder of the division on the first ones. */
function layersOf(services) {
  let next = 0;
  return Array.from({ length: LAYERS }, (_, layer) => {
    const size = Math.floor(services / LAYERS) + (layer < services % LAYERS ? 1 : 0);
    return Array.from({ length: size }, () => `C${next++}`);
  });
}

function classFile(name, dependencies) {
  const imports = [...new Set(dependencies.map(([, type]) => type))].map((type) => `import { ${type} } from './${type}';\n`).join('');
  const parameters = dependencies.map(([parameter, type]) => `readonly ${parameter}: ${type}`).join(', ');
  return `${imports}export class ${name} { constructor(${parameters}) {} }\n`;
}

/** Writes the project of `services` classes into `directory`. */
export function writeGraph(directory, services) {
  const source = path.join(directory, 'src');
  mkdirSync(source, { recursive: true });
  const layers = layersOf(services);
  layers.forEach((names, layer) => {
    const under = layer === 0 ? [] : layers[layer - 1];
    names.forEach((name, index) => {
      const dependencies = under.length === 0 ? [] : DEPENDENCIES.map((parameter, offset) => [parameter, under[(index + offset) % under.length]]);
      writeFileSync(path.join(source, `${name}.ts`), classFile(name, dependencies));
    });
  });
  writeFileSync(path.join(source, 'Root.ts'), classFile('Root', layers[LAYERS - 1].map((type, index) => [`d${index}`, type])));
  const names = [...layers.flat(), 'Root'];
  writeFileSync(
    path.join(source, 'container.ts'),
    [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      ...names.map((name) => `import { ${name} } from './${name}';`),
      `export const container = defineBuilderConfig({ injections: [${names.map((name) => `{ token: ${name} }`).join(', ')}] });`,
      '',
    ].join('\n'),
  );
  writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  writeFileSync(
    path.join(directory, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'es2022', module: 'esnext', moduleResolution: 'bundler', strict: true, types: [], skipLibCheck: true }, include: ['src'] }),
  );
}
