import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface N { n: number }
const tok = useInterface<N>();
export const c = defineBuilderConfig({ name: 'GoldenAsync', injections: [{ token: tok, useFactory: true, dependencies: [], lifecycle: 'transient', provider: async () => ({ n: 1 }) }] });
