import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class A {}
export const c = defineBuilderConfig({ name: 'GoldenTruncated', injections: [{ token: A, provider: