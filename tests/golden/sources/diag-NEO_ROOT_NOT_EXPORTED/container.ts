import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface RA { n: number }
interface RB { n: number }
const ra = useInterface<RA>();
const rb = useInterface<RB>();
export const c = defineBuilderConfig({ name: 'GoldenRoot', optimization: { mode: 'closed', roots: [rb] }, injections: [
  { token: ra, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
  { token: rb, useFactory: true, dependencies: [ra], provider: (context) => ({ n: context.resolve(ra).n }) },
] });
export function run() { return c.resolve(ra).n; }
