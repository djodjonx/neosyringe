import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

interface IConfig {
  apiUrl: string;
}

// A factory with no `dependencies`: the type allows it, the strict build does not.
export const container = defineBuilderConfig({
  name: 'FactoryWithoutDependencies',
  injections: [
    { token: useInterface<IConfig>(), useFactory: true, provider: () => ({ apiUrl: 'http://localhost' }) },
  ],
});
