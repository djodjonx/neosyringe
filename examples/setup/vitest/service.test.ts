import { useInterface } from '@djodjonx/neosyringe';
import { afterEach, expect, it } from 'vitest';
import { container, type Mailer, Welcome } from './container';

afterEach(async () => {
  await container.clearOverrides();
});

it('sends through the mock', async () => {
  await container.override(useInterface<Mailer>(), () => ({ send: (to: string) => `mock:${to}` }));
  expect(container.resolve(Welcome).run('ana')).toBe('mock:ana');
});

it('sends through the real mailer after the reset', () => {
  expect(container.resolve(Welcome).run('ana')).toBe('smtp:ana');
});
