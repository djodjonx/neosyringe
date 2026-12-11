import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// A property of an object typed `Container`.
export function load(holder: { box: Container }) {
  return holder.box.resolve(Repo);
}
