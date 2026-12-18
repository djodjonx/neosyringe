import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class B { constructor(public a: A) {} }
class A { constructor(public b: B) {} }
export const c = defineBuilderConfig({ name: 'GoldenCycle', injections: [{ token: A }, { token: B }] });
