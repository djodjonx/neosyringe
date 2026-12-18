import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class Clock { now() { return 1; } }
class Report { constructor(public clock: Clock) {} }
export const report = defineBuilderConfig({ name: 'GoldenClosedMode', optimization: { mode: 'closed', roots: [Report] }, injections: [{ token: Clock }, { token: Report }] });
