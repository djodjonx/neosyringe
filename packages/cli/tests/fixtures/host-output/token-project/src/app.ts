import { defineBuilderConfig } from '@djodjonx/neosyringe';

export class Repository {}

export class Service {
  constructor(public readonly repository: Repository) {}
}

// No error: every constructor parameter has a provider.
export const container = defineBuilderConfig({
  injections: [{ token: Service }, { token: Repository }],
});
