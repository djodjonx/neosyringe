import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class Clock { now() { return 1; } }
class Report { constructor(public clock: Clock) {} }
export const c = defineBuilderConfig({ name: 'GoldenOpen', optimization: { mode: 'open' }, injections: [{ token: Clock }, { token: Report }] });
