import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// A parameter: the build does not know which container the caller passes.
export function load(box: Container) {
  return box.resolve(Repo);
}
