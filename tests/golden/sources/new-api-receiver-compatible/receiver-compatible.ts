import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// With validation: 'compatible': one NEO_UNKNOWN_CONTAINER warning, and the build goes on.
function load(box: Container) {
  return box.resolve(Repo);
}
export const run = () => load(app);
