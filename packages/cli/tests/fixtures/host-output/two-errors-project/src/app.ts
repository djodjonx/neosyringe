import { defineBuilderConfig } from '@djodjonx/neosyringe';

export class MissingOne {}

export class MissingTwo {}

export class ServiceOne {
  constructor(public readonly dependency: MissingOne) {}
}

export class ServiceTwo {
  constructor(public readonly dependency: MissingTwo) {}
}

// Two errors: `MissingOne` and `MissingTwo` are constructor parameters and have no provider.
export const container = defineBuilderConfig({
  injections: [{ token: ServiceOne }, { token: ServiceTwo }],
});
