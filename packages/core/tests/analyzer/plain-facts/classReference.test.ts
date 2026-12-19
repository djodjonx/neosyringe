import { describe, expect, it } from 'vitest';
import { HEAD, analyzerOf, servicesOf } from './analyze';

describe('class reference of a registration', () => {
  it('two Logger classes in two files have two ids and two files', () => {
    const files = {
      // The declaration starts at offset 12: the comment line before it is not part of it.
      'src/a.ts': '// logger a\nexport class Logger { a = 1; }\n',
      'src/b.ts': '// logger b\nexport class Logger { b = 2; }\n',
      'src/container.ts': `${HEAD}import { Logger as LoggerA } from './a';\nimport { Logger as LoggerB } from './b';\n`
        + 'export const c = defineBuilderConfig({ name: "C", injections: [{ token: LoggerA }, { token: LoggerB }] });\n',
    };
    const services = servicesOf(analyzerOf(files).extractAll());
    expect(services).toHaveLength(2);
    const [first, second] = services.map((service) => service.implementationClass);
    expect(first).toMatchObject({ id: 'src/a.ts#12', name: 'Logger', file: 'src/a.ts' });
    expect(second).toMatchObject({ id: 'src/b.ts#12', name: 'Logger', file: 'src/b.ts' });
    // A second engine on a second program gives the same ids.
    const again = servicesOf(analyzerOf(files).extractAll()).map((service) => service.implementationClass?.id);
    expect(again).toEqual(['src/a.ts#12', 'src/b.ts#12']);
  });

  it('one class under an alias, a re-export and a namespace import has one id', () => {
    const files = {
      'src/lib.ts': '// the class\nexport class Logger {}\n',
      'src/re.ts': "export { Logger as AppLogger } from './lib';\n",
      'src/container.ts': `${HEAD}import { Logger as Renamed } from './lib';\nimport { AppLogger } from './re';\nimport * as lib from './lib';\n`
        + 'interface I1 {}\ninterface I2 {}\ninterface I3 {}\n'
        + 'export const c = defineBuilderConfig({ name: "C", injections: [\n'
        + '  { token: useInterface<I1>(), provider: Renamed },\n'
        + '  { token: useInterface<I2>(), provider: AppLogger },\n'
        + '  { token: useInterface<I3>(), provider: lib.Logger },\n'
        + '] });\n',
    };
    const analyzer = analyzerOf(files);
    const services = servicesOf(analyzer.extractAll());
    expect(services).toHaveLength(3);
    // The test reaches all three: one compiler symbol behind the three names, and a literal id.
    const table = analyzer.compilerTable();
    expect(new Set(services.map((service) => table.implementationSymbol(service))).size).toBe(1);
    const references = services.map((service) => service.implementationClass);
    expect(references[0]?.id).toBe('src/lib.ts#13');
    expect(references[0]?.name).toBe('Logger');
    expect(references[1]).toBe(references[0]);
    expect(references[2]).toBe(references[0]);
  });

  it('default export, named and anonymous, holds default and the declared name', () => {
    const files = {
      'src/named.ts': 'export default class Logger {}\n',
      'src/anonymous.ts': 'export default class {}\n',
      'src/plain.ts': 'export class Plain {}\n',
      'src/container.ts': `${HEAD}import Named from './named';\nimport Anonymous from './anonymous';\nimport { Plain } from './plain';\n`
        + 'interface I1 {}\ninterface I2 {}\ninterface I3 {}\n'
        + 'export const c = defineBuilderConfig({ name: "C", injections: [\n'
        + '  { token: useInterface<I1>(), provider: Named },\n'
        + '  { token: useInterface<I2>(), provider: Anonymous },\n'
        + '  { token: useInterface<I3>(), provider: Plain },\n'
        + '] });\n',
    };
    const [named, anonymous, plain] = servicesOf(analyzerOf(files).extractAll()).map((service) => service.implementationClass);
    expect(named).toMatchObject({ id: 'src/named.ts#0', name: 'default', declaredName: 'Logger', file: 'src/named.ts' });
    expect(anonymous).toMatchObject({ id: 'src/anonymous.ts#0', name: 'default', file: 'src/anonymous.ts' });
    expect(anonymous?.declaredName).toBeUndefined();
    expect(plain).toMatchObject({ name: 'Plain' });
    expect(plain?.declaredName).toBeUndefined();
  });

  it('factory and value registrations hold no class reference', () => {
    const files = {
      'src/clock.ts': 'export class Clock {}\nexport class Service {}\nexport class Impl<T> { value?: T; }\n',
      'src/container.ts': `${HEAD}import { Clock, Service, Impl } from './clock';\ninterface IFactory {}\ninterface IValue {}\ninterface IExplicit {}\n`
        + 'export const c = defineBuilderConfig({ name: "C", injections: [\n'
        + '  { token: useInterface<IFactory>(), dependencies: [], provider: () => ({}) },\n'
        + '  { token: useInterface<IValue>(), useValue: { url: "a" } },\n'
        + '  { token: Clock, dependencies: [], provider: () => new Clock() },\n'
        + '  { token: useInterface<IExplicit>(), provider: Impl },\n'
        + '  { token: Service },\n'
        + '] });\n',
    };
    const services = servicesOf(analyzerOf(files).extractAll());
    const byType = (type: string) => services.filter((service) => service.type === type);
    expect(byType('factory')).toHaveLength(2);
    expect(byType('value')).toHaveLength(1);
    for (const service of [...byType('factory'), ...byType('value')]) expect(service.implementationClass).toBeUndefined();
    // A factory behind a class token still names the token class.
    expect(byType('factory').map((service) => service.tokenClass?.name)).toContain('Clock');
    expect(byType('factory').find((service) => service.tokenClass)?.tokenClass).toMatchObject({ name: 'Clock', classBinding: true });
    // Positive control: a class provider holds a reference with a literal id.
    expect(byType('explicit')[0]?.implementationClass).toMatchObject({ id: 'src/clock.ts#46', name: 'Impl', generic: true, classBinding: true, file: 'src/clock.ts' });
    expect(byType('autowire')[0]?.implementationClass).toMatchObject({ name: 'Service' });
  });
});
