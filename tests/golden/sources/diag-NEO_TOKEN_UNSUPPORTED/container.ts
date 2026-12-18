import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class Service { constructor(public dep: Absent) {} }
export const c = defineBuilderConfig({ name: 'GoldenUnsupported', injections: [{ token: Service }] });
