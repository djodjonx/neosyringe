// #region container
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

export interface IClock { now(): string }

class SystemClock implements IClock {
  now(): string { return new Date().toISOString(); }
}

export const serverContainer = defineBuilderConfig({
  name: 'ServerContainer',
  injections: [{ token: useInterface<IClock>(), provider: SystemClock }],
});
// #endregion container
