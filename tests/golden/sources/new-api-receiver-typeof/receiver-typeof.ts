import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// The annotation names the container: the build follows it and trusts it.
function load(box: typeof app) {
  return box.resolve(Repo);
}
export const run = () => load(app);
