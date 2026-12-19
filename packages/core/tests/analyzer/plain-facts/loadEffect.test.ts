import { describe, expect, it } from 'vitest';
import type * as ts from 'typescript';
import { generatorHasTopLevelEffect } from '../../helpers/plainFacts';
import { HEAD, analyzerOf, servicesOf } from './analyze';

/** The text of each file declares `Svc`; `effect` is what the generator says about the file (Generator.ts:1366). */
const FILES: { name: string; text: string; effect: boolean }[] = [
  { name: 'pure', effect: false, text: 'export class Svc {}\nexport interface I { a: 1 }\nexport type T = string;\nexport function f(): void {}\n' },
  { name: 'type-imports', effect: false, text: "import type { I } from './pure';\nexport type { I };\nexport class Svc { i?: I }\n" },
  { name: 'call', effect: true, text: "console.log('loaded');\nexport class Svc {}\n" },
  { name: 'constant', effect: true, text: 'export const answer = 42;\nexport class Svc {}\n' },
  { name: 'side-effect-import', effect: true, text: "import './pure';\nexport class Svc {}\n" },
  { name: 'value-import', effect: true, text: "import { f } from './pure';\nexport class Svc { f = f; }\n" },
  { name: 'decorated', effect: true, text: 'declare function dec(target: unknown, context: unknown): void;\n@dec\nexport class Svc {}\n' },
  { name: 'static-field', effect: true, text: 'export class Svc { static count = 0; }\n' },
  { name: 'static-block', effect: true, text: 'export class Svc { static { void 0; } }\n' },
  { name: 'extends-call', effect: true, text: 'declare function mixin(): new () => object;\nexport class Svc extends mixin() {}\n' },
  { name: 'extends-stable', effect: false, text: 'class Base {}\nexport class Svc extends Base {}\n' },
  { name: 'computed-name', effect: true, text: 'declare const key: string;\nexport class Svc { [key]() {} }\n' },
  { name: 'literal-name', effect: false, text: "export class Svc { ['a']() {} }\n" },
];

describe('load effect of the declaring file', () => {
  it('analyzer load effect equals the generator value', () => {
    const files: Record<string, string> = {};
    for (const file of FILES) files[`src/${file.name}.ts`] = file.text;
    const imports = FILES.map((file, index) => `import { Svc as S${index} } from './${file.name}';\ninterface I${index} {}\n`).join('');
    const providers = FILES.map((_file, index) => `  { token: useInterface<I${index}>(), provider: S${index} },`).join('\n');
    files['src/container.ts'] = `${HEAD}${imports}export const c = defineBuilderConfig({ name: "C", injections: [\n${providers}\n] });\n`;

    const analyzer = analyzerOf(files);
    const services = servicesOf(analyzer.extractAll());
    expect(services).toHaveLength(FILES.length);
    const effects = new Map<string, boolean | undefined>();
    FILES.forEach((file, index) => {
      const service = services[index];
      const declaring = (analyzer.compilerTable().implementationSymbol(service) as ts.Symbol | undefined)?.declarations?.[0]?.getSourceFile();
      expect(declaring?.fileName, file.name).toMatch(new RegExp(`/src/${file.name}\\.ts$`));
      // The generator's value, from the mirror of its code, and the value the test wrote down.
      expect(generatorHasTopLevelEffect(declaring!), file.name).toBe(file.effect);
      effects.set(file.name, service.implementationClass?.loadEffect);
    });
    // The analyzer stores the effect as `true`, and stores nothing for a pure file.
    expect(Object.fromEntries(effects)).toEqual(Object.fromEntries(FILES.map((file) => [file.name, file.effect ? true : undefined])));
  });
});
