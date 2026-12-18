import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class Only {}
export const c = defineBuilderConfig({ name: 'GoldenClosed', optimization: { mode: 'closed', roots: [Only] }, injections: [{ token: Only }] });
