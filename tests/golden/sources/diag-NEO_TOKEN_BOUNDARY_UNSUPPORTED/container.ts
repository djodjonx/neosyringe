import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { Greeter } from '@acme/tokens';
const tok = useInterface<Greeter>();
export const c = defineBuilderConfig({ name: 'GoldenBoundary', injections: [{ token: tok, useFactory: true, dependencies: [], provider: () => ({ greet: () => 'hi' }) }] });
