import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface O { n: number }
interface M { n: number }
const other = useInterface<O>();
const main = useInterface<M>();
export const c = defineBuilderConfig({ name: 'GoldenUndeclared', injections: [
  { token: other, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: main, useFactory: true, dependencies: [other], provider: () => ({ n: c.resolve(other).n }) },
] });
