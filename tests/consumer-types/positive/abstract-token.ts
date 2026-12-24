import {
  defineBuilderConfig,
  definePartialConfig,
  useInterface,
  type Alias,
  type Container,
  type FactoryContext,
} from '@djodjonx/neosyringe';

// An abstract class is a token where a token is read. The refused positions are in the negative fixture of the same name.

abstract class Port {
  abstract ping(): string;
}
class Impl extends Port {
  ping(): string {
    return 'pong';
  }
}
interface Ping {
  ping(): string;
}
const ping = useInterface<Ping>();
declare const full: Container;
declare const context: FactoryContext;

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;

const resolved = full.resolve(Port);
export type Resolved = Assert<Equal<typeof resolved, Port>>;
export const typed: Port = resolved;
export const every: Port[] = full.resolveAll(Port);
export const many: [Port, Ping] = full.resolveMany([Port, ping]);
void full.override(Port, () => new Impl());
void full.overrideMany([[Port, () => new Impl()]]);
export const listened: Parameters<Parameters<Container['on']>[1]>[0] = Port;
export const fromContext: Port = context.resolve(Port);
export const allFromContext: Port[] = context.resolveAll(Port);
export const manyFromContext: [Port] = context.resolveMany([Port]);

export const provided = defineBuilderConfig({
  name: 'AbstractProvider',
  injections: [{ token: Port, provider: Impl }, { token: ping, useExisting: Port }],
});
export const made = defineBuilderConfig({
  name: 'AbstractFactory',
  injections: [{ token: Port, useFactory: true, provider: () => new Impl() }],
});
export const aliased = defineBuilderConfig({
  name: 'AbstractAlias',
  injections: [{ token: Impl }, { token: Port, useExisting: Impl }],
});
export const alias: Alias<typeof Port, typeof Port> = { token: Port, useExisting: Port };
export const closed = defineBuilderConfig({
  name: 'AbstractClosed',
  optimization: { mode: 'closed', roots: [Port, { all: Port }, ping], eager: [Port, { all: Port }] },
  injections: [
    { token: Port, provider: Impl },
    { token: ping, useFactory: true, dependencies: [Port, { all: Port }], provider: () => new Impl() },
  ],
});
export const partial = definePartialConfig({ expects: [Port] });
