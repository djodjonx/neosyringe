import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Clock } from './shared/clock';
import { config } from './shared/config';
import { Database } from './shared/database';
import { ConsoleLogger } from './shared/logger';
import { Mailer } from './shared/mailer';
import { configToken, loggerToken } from './tokens';

/** What every part of the shop shares. The database is an async factory: `initialize()` waits for it. */
export const app = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: configToken, useValue: config },
    { token: loggerToken, provider: ConsoleLogger },
    { token: Clock },
    { token: Database, useFactory: true, dependencies: [], provider: () => Database.connect() },
    { token: Mailer },
  ],
});
