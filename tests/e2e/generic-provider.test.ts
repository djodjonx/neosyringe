import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

// #589 A1: a generic class is the provider of one form of a generic interface. The build is the real one, and it is run.

const TIMEOUT = 120_000;

describe('a generic class for a generic interface, end to end', () => {
  it('a generic repository builds and answers', async () => {
    const outcome = await executeFixture(`import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface User { id: string; name: string }
interface Repo<T> { add(item: T): void; find(id: string): T | undefined }
class MemoryRepo<T extends { id: string }> implements Repo<T> {
  private readonly items = new Map<string, T>();
  add(item: T): void { this.items.set(item.id, item); }
  find(id: string): T | undefined { return this.items.get(id); }
}
export const c = defineBuilderConfig({
  injections: [{ token: useInterface<Repo<User>>(), provider: MemoryRepo }],
});
export function run() {
  const users = c.resolve(useInterface<Repo<User>>());
  users.add({ id: 'u', name: 'ada' });
  return { name: users.find('u')?.name, generic: users instanceof MemoryRepo, same: c.resolve(useInterface<Repo<User>>()) === users };
}
`);

    expect(outcome).toEqual({ phase: 'ok', value: { name: 'ada', generic: true, same: true }, transformed: true });
  }, TIMEOUT);
});
