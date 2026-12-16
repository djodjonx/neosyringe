import { beforeAll, describe, expect, it } from 'vitest';
import { EMITTERS, HEAD, build, method, one, readKey } from '../helpers/e17-build';
import { warmLibCache } from '../fastProgram';

const SOURCE = `${HEAD}
interface IFoo { bar: unknown }
export class Bar { disposed = 0; dispose() { this.disposed += 1; probe.log.push('dispose'); } }
export const FooImpl = class implements IFoo { constructor(public bar: Bar) { probe.log.push('FooImpl'); } };
const foo = useInterface<IFoo>();
export const box = defineBuilderConfig({
  name: 'ClassExpression',
  injections: [
    { token: Bar },
    { token: foo, provider: FooImpl },
  ],
});
`;

describe('Class expression provider at runtime', () => {
  beforeAll(() => {
    warmLibCache();
  });

  it('both emitters inject Bar, one instance, one dispose', async () => {
    for (const emitter of EMITTERS) {
      const built = build(SOURCE, { emitter });
      const box = built.box();
      try {
        const token = built.id('IFoo');
        const first = one(box, token);
        const bar = readKey(first, 'bar');
        expect(bar, `${emitter}: bar is a Bar`).toBeInstanceOf(built.exports.Bar as new () => object);
        expect(one(box, token), `${emitter}: a second resolve gives the same instance`).toBe(first);
        expect(one(box, built.exports.Bar), `${emitter}: Bar is the registered one`).toBe(bar);
        expect(built.probe.log, `${emitter}: built once`).toEqual(['FooImpl']);

        await method(box, 'destroy');
        expect(readKey(bar, 'disposed'), `${emitter}: destroy disposes once`).toBe(1);
        await method(box, 'destroy');
        expect(readKey(bar, 'disposed'), `${emitter}: a second destroy disposes nothing more`).toBe(1);
      } finally {
        await built.close();
      }
    }
  }, 60_000);
});
