import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'GoldenDeps', injections: [{ token: tok, useFactory: true, provider: () => ({ n: 1 }) }] });
