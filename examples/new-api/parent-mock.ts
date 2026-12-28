import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region containers
interface Clock {
  now(): string;
}

class SystemClock implements Clock {
  now(): string {
    return 'real';
  }
}

class Report {
  constructor(readonly clock: Clock) {}

  title(): string {
    return `report at ${this.clock.now()}`;
  }
}

const clock = useInterface<Clock>();

export const kernel = defineBuilderConfig({ name: 'Kernel', injections: [{ token: clock, provider: SystemClock }] });
export const app = defineBuilderConfig({ name: 'App', useContainer: kernel, injections: [{ token: Report }] });
// #endregion containers

// #region mock
export async function parentMock(): Promise<string[]> {
  const before = app.resolve(Report).title(); // 'report at real'
  await kernel.override(clock, () => ({ now: () => 'noon' }));
  const mocked = app.resolve(Report).title(); // 'report at noon'
  await kernel.clearOverrides();
  return [before, mocked, app.resolve(Report).title()];
}
// #endregion mock

export async function run() {
  const titles = await parentMock();
  await app.destroy();
  await kernel.destroy();
  return titles;
}
