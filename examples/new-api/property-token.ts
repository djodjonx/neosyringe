import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';

// #region property-token
class ApiService {
  constructor(
    readonly apiUrl: string,
    readonly timeout: number,
  ) {}
}

const apiUrl = useProperty<string>(ApiService, 'apiUrl');
const timeout = useProperty<number>(ApiService, 'timeout');

export const container = defineBuilderConfig({
  name: 'PropertyTokenApp',
  injections: [
    { token: apiUrl, useFactory: true, dependencies: [], provider: () => 'https://api.example.com' },
    { token: timeout, useFactory: true, dependencies: [], provider: () => 5000 },
    { token: ApiService },
  ],
});
// #endregion property-token

export function run(): string {
  // #region resolve
  const service = container.resolve(ApiService);
  const line = `${service.apiUrl} ${service.timeout}`;
  // #endregion resolve
  return line;
}
