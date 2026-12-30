import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/index';
import { toStableDiagnostic } from '../../src/analyzer/errors/stableDiagnostic';
import { HashUtils } from '../../src/analyzer/shared/HashUtils';
import { TSContext } from '../../src/TSContext';

/** A class of a built package (a `.d.ts`) registered as the provider of a token in an application (#639). */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const scratch: string[] = [];
const TIMEOUT = 60_000;

afterEach(() => {
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

/** A published package: `Logger` and `Mailer` are listed, `Secret` and the classes are not. */
const DECLARATIONS = `import type { InterfaceToken } from '@djodjonx/neosyringe';
export interface Logger { log(message: string): void }
export interface Mailer { send(message: string): void }
export interface Secret { key: string }
export declare class Transport { write(message: string): void }
export declare class LogMailer implements Mailer { constructor(logger: Logger); send(message: string): void }
export declare class SecretMailer implements Mailer { constructor(secret: Secret); send(message: string): void }
export declare class TlsMailer extends SecretMailer {}
export declare class TransportMailer implements Mailer { constructor(transport: Transport); send(message: string): void }
export declare const LoggerToken: InterfaceToken<Logger>;
export declare const MailerToken: InterfaceToken<Mailer>;
`;

function manifest(): string {
  const entry = (type: string) => {
    const descriptor = `v1|named|pkg/@acme/tokens/dist/index.d.ts|${type}|`;
    return {
      exportPath: 'dist/index.d.ts',
      exportName: `${type}Token`,
      runtimeKey: `${type}_${HashUtils.hashDescriptor(descriptor)}`,
      descriptor,
      typeExport: { exportPath: 'dist/index.d.ts', exportName: type },
    };
  };
  return JSON.stringify({ schemaVersion: 1, packageName: '@acme/tokens', contractVersion: '1', tokens: [entry('Logger'), entry('Mailer')] });
}

const BARE_DECLARATIONS = `export interface Port { n: number }
export declare class Server { n: number; constructor(port: Port); }
`;

interface Said {
  code: string | undefined;
  file: string;
  line: number;
  message: string;
}

/**
 * The errors of `main.ts` in an application that installed `@acme/tokens`, `@acme/bare` (depends on NeoSyringe, no manifest)
 * and `@acme/plain` (no manifest, no dependency on it). A crash of the analyzer is returned as its message.
 */
function analyze(source: string): Said[] | string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-package-class-')));
  scratch.push(root);
  const built = (name: string, extra: Record<string, unknown>) => JSON.stringify({ name, version: '1.0.0', type: 'module', types: './dist/index.d.ts', ...extra });
  write(root, {
    'package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', type: 'module' }),
    'main.ts': source,
    'node_modules/@acme/tokens/package.json': built('@acme/tokens', {
      dependencies: { '@djodjonx/neosyringe': '*' },
      neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    }),
    'node_modules/@acme/tokens/dist/index.d.ts': DECLARATIONS,
    'node_modules/@acme/tokens/dist/tokens-manifest.json': manifest(),
    'node_modules/@acme/bare/package.json': built('@acme/bare', { dependencies: { '@djodjonx/neosyringe': '*' } }),
    'node_modules/@acme/bare/dist/index.d.ts': BARE_DECLARATIONS,
    'node_modules/@acme/plain/package.json': built('@acme/plain', {}),
    'node_modules/@acme/plain/dist/index.d.ts': BARE_DECLARATIONS,
  });
  mkdirSync(path.join(root, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(repoRoot, 'packages/neosyringe'), path.join(root, 'node_modules/@djodjonx/neosyringe'), 'junction');
  const program = ts.createProgram([path.join(root, 'main.ts')], {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    types: [],
  });
  try {
    return new Analyzer(program, { root, validation: 'strict' }).extractAllErrors().map((error) => {
      const { code, file, line, message } = toStableDiagnostic(error);
      return { code, file: path.basename(file ?? ''), line: line ?? 0, message };
    });
  } catch (error) {
    return `crash: ${error instanceof Error ? error.message : String(error)}`;
  }
}

const HEAD = "import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';\n";
const LOGGER = '{ token: useInterface<Logger>(), provider: ConsoleLogger }';
const CONSOLE = 'class ConsoleLogger implements Logger { log(message: string): void {} }';
/** The way that works for a constructor the application cannot edit. */
const FACTORY = /useFactory: true\) whose dependencies are tokens of this project or tokens a manifest lists, not /;
const SUBCLASS = /its own constructor, with parameter types this project can use/;
/** The two ways, named after the registered class: a class of a package is extended, a class of the project is edited. */
const factoryOf = (name: string): string => `register ${name} with a factory (useFactory: true)`;
const subclassOf = (name: string): string => `or register a class of this project that extends ${name} and declares its own constructor`;
const editOf = (name: string): string => `or give ${name} its own constructor`;
/** Per refusal of `REFUSED`: the class that declares the constructor, then the two ways. */
const WAYS = [
  ['SecretMailer', factoryOf('SecretMailer'), subclassOf('SecretMailer')],
  ['TransportMailer', factoryOf('TransportMailer'), subclassOf('TransportMailer')],
  ['Server', factoryOf('Server'), subclassOf('Server')],
  ['SecretMailer', factoryOf('Inherits'), editOf('Inherits')],
  ['SecretMailer', factoryOf('TlsMailer'), subclassOf('TlsMailer')],
];

/** Each refusal is one registration on its own line, so its place is its line. */
const REFUSED = `${HEAD}import { LogMailer, SecretMailer, TlsMailer, TransportMailer, type Logger, type Mailer } from '@acme/tokens';
import { Server } from '@acme/bare';
interface Listener { n: number }
${CONSOLE}
class Inherits extends SecretMailer {}
export const unlisted = defineBuilderConfig({ injections: [
  { token: useInterface<Mailer>(), provider: SecretMailer },
] });
export const packageClass = defineBuilderConfig({ injections: [
  { token: useInterface<Mailer>(), provider: TransportMailer },
] });
export const noManifest = defineBuilderConfig({ injections: [
  { token: useInterface<Listener>(), provider: Server },
] });
export const inherited = defineBuilderConfig({ injections: [
  { token: useInterface<Mailer>(), provider: Inherits },
] });
export const packageInherited = defineBuilderConfig({ injections: [
  { token: useInterface<Mailer>(), provider: TlsMailer },
] });
`;

describe('a class of a built package as a provider', { timeout: TIMEOUT }, () => {
  it('A2 refused package class provider is located', () => {
    const said = analyze(REFUSED);
    const refusals = typeof said === 'string' ? said : said.map(({ code, file, line, message }) => [code, `${file}:${line}`, message.split('. ')[0]]);
    const lineOf = (needle: string): string => `main.ts:${REFUSED.split('\n').findIndex((text) => text.includes(needle)) + 1}`;
    const refused = (needle: string, head: string) => ['NEO_TOKEN_BOUNDARY_UNSUPPORTED', lineOf(needle), `NEO_TOKEN_BOUNDARY_UNSUPPORTED: ${head}`];
    expect(refusals).toEqual([
      refused('provider: SecretMailer', 'token-not-listed @acme/tokens Secret'),
      refused('provider: TransportMailer', 'token-not-listed @acme/tokens Transport'),
      refused('provider: Server', 'manifest-absent @acme/bare Port'),
      refused('provider: Inherits', 'token-not-listed @acme/tokens Secret'),
      refused('provider: TlsMailer', 'token-not-listed @acme/tokens Secret'),
    ]);
    for (const [index, [owner, factory, other]] of WAYS.entries()) {
      const message = (said as Said[])[index]?.message;
      expect(message).toContain(`the constructor of ${owner}, a class of a package,`);
      expect(message).toContain(factory);
      expect(message).toContain(other);
    }
    for (const { message } of said as Said[]) {
      expect(message).toMatch(FACTORY);
      expect(message).toMatch(SUBCLASS);
      expect(message, 'the application cannot edit the constructor of a package').not.toContain('as the parameter type');
      expect(message, 'the application cannot publish the manifest of a package').not.toContain('neosyringe-check --tokens-manifest');
    }
  });

  it('A2 a listed interface dependency is accepted', () => {
    expect(analyze(`${HEAD}import { LogMailer, type Logger, type Mailer } from '@acme/tokens';
${CONSOLE}
export const container = defineBuilderConfig({ injections: [${LOGGER}, { token: useInterface<Mailer>(), provider: LogMailer }] });
`)).toEqual([]);
  });

  it('A2 a factory and a subclass with its own constructor are accepted', () => {
    expect(analyze(`${HEAD}import { SecretMailer, TransportMailer, Transport, type Logger, type Mailer } from '@acme/tokens';
${CONSOLE}
class Own extends TransportMailer { constructor(logger: Logger) { super(new Transport()); } }
export const factory = defineBuilderConfig({ injections: [
  { token: useInterface<Mailer>(), useFactory: true, dependencies: [], provider: () => new SecretMailer({ key: 'k' }) },
] });
export const subclass = defineBuilderConfig({ injections: [${LOGGER}, { token: useInterface<Mailer>(), provider: Own }] });
`)).toEqual([]);
  });

  it('A2 useProperty is accepted on a project class', () => {
    expect(analyze(`${HEAD}class Service { constructor(url: string) {} }
export const container = defineBuilderConfig({ injections: [
  { token: useProperty<string>(Service, 'url'), useValue: 'x' },
  { token: Service },
] });
`)).toEqual([]);
  });

  it('A2 useProperty on a package class and a package class as the token stay refused at their place', () => {
    const said = analyze(`${HEAD}import { LogMailer, type Logger } from '@acme/tokens';
export const property = defineBuilderConfig({ injections: [
  { token: useProperty<Logger>(LogMailer, 'logger'), useValue: { log: () => {} } },
] });
export const token = defineBuilderConfig({ injections: [
  { token: LogMailer },
] });
`);
    expect(typeof said === 'string' ? said : said.map(({ code, line }) => [code, line])).toEqual([
      ['NEO_TOKEN_BOUNDARY_UNSUPPORTED', 4],
      ['NEO_TOKEN_BOUNDARY_UNSUPPORTED', 7],
    ]);
  });

  it('A2 a missing provider of a dependency of the package class', () => {
    const said = analyze(`${HEAD}import { LogMailer, type Mailer } from '@acme/tokens';
export const container = defineBuilderConfig({ injections: [{ token: useInterface<Mailer>(), provider: LogMailer }] });
`);
    expect(typeof said === 'string' ? said : said.map(({ code, line }) => [code, line])).toEqual([['NEO_MISSING_PROVIDER', 3]]);
  });

  it('A2 a package with no manifest and no dependency on NeoSyringe stays accepted', () => {
    const said = analyze(`${HEAD}import { Server } from '@acme/plain';
interface Listener { n: number }
export const container = defineBuilderConfig({ injections: [{ token: useInterface<Listener>(), provider: Server }] });
`);
    expect(typeof said === 'string' ? said : said.map(({ code }) => code)).toEqual(['NEO_MISSING_PROVIDER']);
  });
});
