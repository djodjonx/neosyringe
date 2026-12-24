import { defineBuilderConfig, useInterface, useProperty, type Container } from '@djodjonx/neosyringe';

abstract class Port {
  abstract ping(): string;
}
class Impl extends Port {
  readonly onlyImpl = 1;
  ping(): string {
    return 'pong';
  }
}
interface Ping {
  ping(): string;
}
const ping = useInterface<Ping>();
declare const full: Container;

// An abstract class is not registered alone.
export const alone = defineBuilderConfig({
  name: 'AbstractAlone',
  injections: [{ token: Port }],
});
// An abstract class is not a provider.
export const provider = defineBuilderConfig({
  name: 'AbstractProviderClass',
  injections: [{ token: ping, provider: Port }],
});
// An abstract class has no useProperty.
export const url = useProperty<string>(Port, 'url');
// resolve answers the abstract class, not the subclass.
export const member = full.resolve(Port).onlyImpl;
export { Impl };
