import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region abstract
abstract class Mailer {
  abstract send(to: string): string;
}

class SmtpMailer extends Mailer {
  send(to: string): string {
    return `smtp: ${to}`;
  }
}

export const container = defineBuilderConfig({
  name: 'AbstractTokenApp',
  injections: [{ token: Mailer, provider: SmtpMailer }],
});
// #endregion abstract

export function run(): string {
  return container.resolve(Mailer).send('ana');
}
