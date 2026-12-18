import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface O { n: number }
interface M { n: number }
const other = useInterface<O>();
const main = useInterface<M>();
let kept: { resolve: (token: typeof other) => O } | undefined;
export const c = defineBuilderConfig({ name: 'GoldenExpired', injections: [
  { token: other, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: main, useFactory: true, dependencies: [other], provider: (context) => { kept = context; return { n: 1 }; } },
] });
export function run() {
  c.resolve(main);
  try { return String(kept?.resolve(other).n); } catch (error) { return (error as Error).message; }
}
