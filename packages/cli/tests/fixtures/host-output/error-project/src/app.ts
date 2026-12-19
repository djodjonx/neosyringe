import { defineBuilderConfig } from '@djodjonx/neosyringe';

export class Missing {}

export class Service {
  constructor(public readonly dependency: Missing) {}
}

// One error: `Missing` is a constructor parameter of `Service` and has no provider.
export const container = defineBuilderConfig({
  injections: [{ token: Service }],
});
