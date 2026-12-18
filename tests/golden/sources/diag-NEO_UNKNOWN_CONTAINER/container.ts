import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class A {}
export const c = defineBuilderConfig({ name: 'GoldenUnknown', injections: [{ token: A }] });
export function run() { return [c][0].resolve(A) instanceof A; }
