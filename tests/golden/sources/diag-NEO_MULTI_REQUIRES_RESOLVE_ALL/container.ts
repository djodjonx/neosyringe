import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'GoldenMulti', injections: [{ token: tok, multi: true, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) }] });
export function run() { return c.resolve(tok); }
