import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

export interface Mailer {
  send(to: string): string;
}

class SmtpMailer implements Mailer {
  send(to: string): string {
    return `smtp:${to}`;
  }
}

export class Welcome {
  constructor(private readonly mailer: Mailer) {}

  run(to: string): string {
    return this.mailer.send(to);
  }
}

export const container = defineBuilderConfig({
  name: 'App',
  injections: [{ token: useInterface<Mailer>(), provider: SmtpMailer }, { token: Welcome }],
});
