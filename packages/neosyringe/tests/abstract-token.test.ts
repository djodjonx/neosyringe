import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * An abstract class is a token where a token is read, and only there. Each test type checks one consumer source
 * against `../src`.
 */

// TypeScript asks the host with forward slashes, on Windows too.
const FILE = fileURLToPath(new URL('./abstract-token.consumer.ts', import.meta.url)).replaceAll('\\', '/');

const PRELUDE = `
import {
  defineBuilderConfig,
  definePartialConfig,
  useInterface,
  useProperty,
  type Alias,
  type Constructor,
  type Container,
  type FactoryContext,
  type Token,
} from '../src/index';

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
declare const context: FactoryContext;
`;

/** The diagnostics of `PRELUDE + body`, as the text of the line each one is on. */
function check(body: string): { line: string; code: number }[] {
  const source = PRELUDE + body;
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
  };
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);
  const exists = host.fileExists.bind(host);
  host.getSourceFile = (name, version, onError, create) =>
    name === FILE ? ts.createSourceFile(name, source, version, true) : read(name, version, onError, create);
  host.fileExists = (name) => name === FILE || exists(name);
  const program = ts.createProgram([FILE], options, host);
  const lines = source.split('\n');
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const at = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line;
    const line = at === undefined ? ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ') : (lines[at] ?? '').trim();
    return { line, code: diagnostic.code };
  });
}

describe('abstract class tokens', () => {
  it('an abstract class is accepted in every position that takes a token', () => {
    const diagnostics = check(`
full.resolve(Port);
full.resolveAll(Port);
full.resolveMany([Port, ping]);
void full.override(Port, () => new Impl());
void full.overrideMany([[Port, () => new Impl()]]);
const listened: Parameters<Parameters<Container['on']>[1]>[0] = Port;
context.resolve(Port);
context.resolveAll(Port);
context.resolveMany([Port]);
defineBuilderConfig({ injections: [{ token: Port, provider: Impl }] });
defineBuilderConfig({ injections: [{ token: Port, useFactory: true, provider: () => new Impl() }] });
defineBuilderConfig({ injections: [{ token: Impl }, { token: Port, useExisting: Impl }] });
defineBuilderConfig({ injections: [{ token: Port, provider: Impl }, { token: ping, useExisting: Port }] });
const alias: Alias<typeof Port, typeof Port> = { token: Port, useExisting: Port };
defineBuilderConfig({
  optimization: { mode: 'closed', roots: [Port, { all: Port }], eager: [Port, { all: Port }] },
  injections: [{ token: ping, useFactory: true, dependencies: [Port, { all: Port }], provider: () => new Impl() }],
});
definePartialConfig({ expects: [Port] });
`);
    expect(diagnostics).toEqual([]);
  });

  it('resolve of an abstract class is typed as the abstract class', () => {
    const diagnostics = check(`
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const resolved = full.resolve(Port);
const exact: Equal<typeof resolved, Port> = true;
resolved.ping();
resolved.onlyImpl;
`);
    expect(diagnostics).toEqual([{ line: 'resolved.onlyImpl;', code: 2339 }]);
  });

  it('an abstract class is refused alone, as a provider and as a useProperty class, and nowhere else', () => {
    const refused = [
      'defineBuilderConfig({ injections: [{ token: Port }] });',
      'defineBuilderConfig({ injections: [{ token: ping, provider: Port }] });',
      "useProperty<string>(Port, 'url');",
      'const concrete: Constructor<Port> = Port;',
    ];
    const diagnostics = check(`
const control: Token<Port> = Port;
defineBuilderConfig({ injections: [{ token: Port, provider: Impl }] });
${refused.join('\n')}
`);
    expect(diagnostics.map((diagnostic) => diagnostic.line)).toEqual(refused);
  });
});
