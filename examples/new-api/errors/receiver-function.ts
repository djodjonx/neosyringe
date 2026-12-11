import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// A function that returns a container.
function pick(): Container {
  return app;
}
export const repo = pick().resolve(Repo);
