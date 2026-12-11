import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// A field of a class.
export class Loader {
  constructor(private readonly box: Container) {}
  load() {
    return this.box.resolve(Repo);
  }
}
