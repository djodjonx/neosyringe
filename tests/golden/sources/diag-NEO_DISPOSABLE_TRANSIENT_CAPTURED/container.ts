import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
class Connection { dispose(): void {} }
class Repository { constructor(public connection: Connection) {} }
export const c = defineBuilderConfig({ name: 'GoldenDisposable', injections: [{ token: Connection, lifecycle: 'transient' }, { token: Repository }] });
