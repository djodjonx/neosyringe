import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { User as Foreign } from '@acme/a';
export interface User { id: string }
const local = useInterface<User>();
const foreign = useInterface<Foreign>();
export const c = defineBuilderConfig({ name: 'GoldenCollision', injections: [
  { token: local, useFactory: true, dependencies: [], provider: () => ({ id: 'a' }) },
  { token: foreign, useFactory: true, dependencies: [], provider: () => ({ id: 'b' }) },
] });
