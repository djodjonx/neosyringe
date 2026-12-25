import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { ICatRepository } from '../domain/i-cat-repository.js';
import { InMemoryCatRepository } from '../infrastructure/in-memory-cat.repository.js';
import { CatsService } from '../domain/cats.service.js';

export const container = defineBuilderConfig({
  name: 'CatsContainer',
  injections: [
    { token: useInterface<ICatRepository>(), provider: InMemoryCatRepository },
    { token: CatsService },
  ],
});
