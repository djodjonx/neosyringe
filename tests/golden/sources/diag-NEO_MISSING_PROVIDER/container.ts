import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class A {}
class B { constructor(public a: A) {} }
export const c = defineBuilderConfig({ name: 'GoldenMissing', injections: [{ token: B }] });
