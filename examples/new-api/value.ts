import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region value
interface AppConfig {
  apiUrl: string;
  debug: boolean;
}

const config = useInterface<AppConfig>();

export const container = defineBuilderConfig({
  name: 'ValueApp',
  injections: [{ token: config, useValue: { apiUrl: 'http://localhost', debug: false } }],
});
// #endregion value

export function run(): string {
  // #region resolve
  const first = container.resolve(config);
  const second = container.resolve(config);
  // #endregion resolve
  return first === second ? first.apiUrl : 'copied';
}
