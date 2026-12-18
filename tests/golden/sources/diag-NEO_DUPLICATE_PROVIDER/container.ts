import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class A {}
export const c = defineBuilderConfig({ name: 'GoldenDup', injections: [{ token: A }, { token: A }] });
