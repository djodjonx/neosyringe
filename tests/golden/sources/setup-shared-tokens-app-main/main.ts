import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, LoggerToken, LogMailer, MailerToken, type Logger, type Mailer } from '@acme/tokens';

export const container = defineBuilderConfig({
  injections: [
    { token: useInterface<Logger>(), provider: ConsoleLogger },
    { token: useInterface<Mailer>(), provider: LogMailer }
  ]
});

container.resolve(LoggerToken).log('shared token');
container.resolve(MailerToken).send('shared mail');
