import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface C { ping(): string }
const tok = useInterface<C>();
const lib: any = { connect: async () => ({ ping: () => 'pong' }) };
export const c = defineBuilderConfig({ name: 'GoldenPromise', injections: [{ token: tok, useFactory: true, dependencies: [], provider: () => lib.connect() }] });
export function run() {
  try { return c.resolve(tok).ping(); } catch (error) { return (error as Error).message; }
}
