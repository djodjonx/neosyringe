# TypeScript 7

Examined: typescript 7.0.2 on 2026-12-03.

This page records what NeoSyringe needs from the compiler, what `typescript@7.0.2` offers, and the decision for each integration (issue #104). Runs: Node 24.7.0, npm 11.5.1, ts-patch 4.0.1, archives packed from this repository. The decision is published on the [compatibility page](./compatibility.md).

## Setup

Every command below runs in this consumer, outside the repository:

```sh
mkdir ts7 && cd ts7 && npm init -y && npm pkg set type=module
npm install -D typescript@7.0.2
node -p "Object.keys(require('typescript'))"                        # [ 'version', 'versionMajorMinor' ]
node -p "JSON.stringify(require('typescript/package.json').exports)" # "." is ./lib/version.cjs, 11 subpaths under ./unstable/
cat > has.mjs <<'EOF'
// node has.mjs <name...>: prints "<name>: yes|no" for typescript 7. ts.X: a key of any ./unstable/* subpath.
// API.X, Program.X, Checker.X: a member of that class of typescript/unstable/sync.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const subpaths = Object.keys(require('typescript/package.json').exports).filter((key) => key.startsWith('./unstable/'));
const namespace = new Set();
for (const subpath of subpaths) for (const key of Object.keys(await import(`typescript${subpath.slice(1)}`))) namespace.add(key);
const sync = await import('typescript/unstable/sync');
for (const name of process.argv.slice(2)) {
  const [owner, member] = name.split('.');
  const found = owner === 'ts' ? namespace.has(member) : member in sync[owner].prototype;
  console.log(`${name}: ${found ? 'yes' : 'no'}`);
}
EOF
```

The main entry of 7.0.2 exports `version` and `versionMajorMinor` only. The compiler API lives under the eleven `typescript/unstable/*` subpaths. A name found there proves neither its signature nor its behaviour.

## Capabilities

| Capability | Call on 5.9 | TypeScript 7.0.2 | Command |
|---|---|---|---|
| Config reading | `ts.findConfigFile`, `ts.readConfigFile`, `ts.parseJsonConfigFileContent`, `ts.sys` (`packages/core/src/resolveProjectConfig.ts:21`, `:28`, `:33`) | None of the four. `API.parseConfigFile` exists. | `node has.mjs ts.findConfigFile ts.readConfigFile ts.parseJsonConfigFileContent ts.sys API.parseConfigFile` |
| Program creation | `ts.createProgram`, `ts.createCompilerHost` (`packages/cli/src/index.ts:206`, `packages/unplugin/src/projectSession.ts:332`, `packages/unplugin/src/transformer.ts:49`, `:60`) | Neither. A program is `Project.program` of a snapshot opened with `API.updateSnapshot`. | `node has.mjs ts.createProgram ts.createCompilerHost API.updateSnapshot` |
| Source file access | `Program.getSourceFiles`, `Program.getSourceFile`, `Program.getRootFileNames` (`packages/core/src/bindings/typescript-classic/view.ts` (`createView`), `packages/cli/src/index.ts:207`, `packages/unplugin/src/transformer.ts:60`) | `getSourceFile` yes. `getSourceFiles` and `getRootFileNames` no; `getSourceFileNames` exists. | `node has.mjs Program.getSourceFile Program.getSourceFiles Program.getRootFileNames Program.getSourceFileNames` |
| AST guards and traversal | `ts.isCallExpression`, `ts.isTypeAssertionExpression`, `ts.forEachChild`, `ts.createSourceFile` (`packages/core/src/analyzer/parsers/InjectionParser.ts` (`checkPrimitiveTokenForValue`), `packages/core/src/analyzer/parsers/factoryContract.ts` (`initializerIsConfigCall`), `packages/core/src/bindings/typescript-classic/syntax.ts` (`treeReads`), `packages/unplugin/src/markerUtils.ts:20`) | `isCallExpression` and `createSourceFile` yes. `isTypeAssertion` instead of `isTypeAssertionExpression`. No `forEachChild` function; a node has a `forEachChild` method. | `node has.mjs ts.isCallExpression ts.isTypeAssertionExpression ts.isTypeAssertion ts.forEachChild ts.createSourceFile` |
| Symbol and type queries | `Program.getTypeChecker`, `Checker.getSymbolAtLocation`, `Checker.getTypeAtLocation`, `Checker.getAliasedSymbol` (`packages/core/src/analyzer/snapshot.ts:138`, `packages/core/src/generator/tokensManifest.ts:189`, `packages/core/src/bindings/typescript-classic/semantics.ts` (`typesAt`), `packages/core/src/generator/tokensManifest.ts:181`) | No `getTypeChecker`: the checker is `Project.checker`. The three checker methods exist. | `node has.mjs Program.getTypeChecker Checker.getSymbolAtLocation Checker.getTypeAtLocation Checker.getAliasedSymbol` |
| Scope lookup | `Checker.getSymbolsInScope` (`packages/core/src/generator/reservedNames.ts:22`, `packages/core/src/bindings/typescript-classic/semantics.ts` (`scopeSymbols`)) | No. `Checker.resolveName` exists. | `node has.mjs Checker.getSymbolsInScope Checker.resolveName` |
| Module resolution | `ts.resolveModuleName`, `ts.createModuleResolutionCache` (`packages/unplugin/src/projectSession.ts:346`, `:350`, `packages/core/src/analyzer/shared/markerProvenance.ts:263`) | Neither. | `node has.mjs ts.resolveModuleName ts.createModuleResolutionCache` |
| Emit interception | `program.emit` is wrapped (`packages/unplugin/src/transformer.ts:272`) | No `Program.emit`. An `Emitter` export exists; it was not examined. | `node has.mjs Program.emit ts.Emitter` |
| Editor plugin host | tsserver plugin: `init` receives the TypeScript module (`packages/lsp/src/index.ts:62`) | No JS `tsserver` library: the package's lib folder has five files, none of them `tsserver.js` or `tsserverlibrary.js`; no `server` namespace, no `createLanguageService`. So the `init({ typescript })` plugin of `packages/lsp` has no host. 7.0.2 has a native language server, `tsc --lsp` (its help prints `Usage of lsp:` with `-pipe`, `-socket`, `-stdio`, exit 2); whether it loads plugins was not examined. | `ls node_modules/typescript/lib && node has.mjs ts.server ts.createLanguageService && npx tsc --lsp --help` |
| Transformer host | ts-patch Program transformer (`packages/unplugin/src/transformer.ts:63`) | The package's `tsc` bin imports the package's `tsc.js`, which starts a native executable with `process.execve` or `execFileSync`. ts-patch 4.0.1 cannot patch 7.0.2. | `cat node_modules/typescript/bin/tsc node_modules/typescript/lib/tsc.js && npx --no-install ts-patch install -s` |

## Signature differences

Read in `node_modules/typescript/dist` of 7.0.2. Only the names below were read; the other names that match by name were not.

- `Checker.getSymbolAtLocation` and `Checker.getTypeAtLocation` also take an array of nodes and return an array (`grep -n "getSymbolAtLocation\|getTypeAtLocation" node_modules/typescript/dist/api/sync/api.d.ts`).
- `Program.getSourceFile` takes a `DocumentIdentifier`, not a file name string with a language version (`grep -n "getSourceFile(file" node_modules/typescript/dist/api/sync/api.d.ts`).
- `Symbol.declarations` holds `NodeHandle` objects, not nodes (`grep -n "readonly declarations" node_modules/typescript/dist/api/sync/api.d.ts`).
- A type's `symbol` field is a number; the symbol comes from `getSymbol()` (`grep -n "readonly symbol: number\|getSymbol()" node_modules/typescript/dist/api/sync/api.d.ts`).
- `Checker.resolveName(name, meaning, location?, excludeGlobals?)` takes a node or a document position (`grep -n "resolveName" node_modules/typescript/dist/api/sync/api.d.ts`).
- Traversal is a method, `node.forEachChild(visitor, visitArray?)` (`grep -n "forEachChild<T>" node_modules/typescript/dist/ast/ast.d.ts`).
- `TypeFlags` values differ. The ten flags read by `packages/core/src/analyzer/shared/tokenDescriptor.ts:33-42` give, on 7.0.2, `String=32 Number=64 BigInt=128 Boolean=256 Void=16 Undefined=4 Null=8 Never=262144 ESSymbol=512 NonPrimitive=131072`, and on 5.9.3 `String=4 Number=8 BigInt=64 Boolean=16 Void=16384 Undefined=32768 Null=65536 Never=131072 ESSymbol=4096 NonPrimitive=67108864`. `NonPrimitive` on 7.0.2 has the value of `Never` on 5.9.3 (`node -p "const f=require('typescript/unstable/sync').TypeFlags; ['String','Number','BigInt','Boolean','Void','Undefined','Null','Never','ESSymbol','NonPrimitive'].map(n=>n+'='+f[n]).join(' ')"`, and the same on `require('typescript')` in this repository).

## Prototype

The analysis runs on a `ts.Program` (`packages/core/src/analyzer/Analyzer.ts:44`). The trace below runs the real `Analyzer` of `packages/core/dist` on TypeScript 5.9.3, on a container whose `Service` needs an unregistered `ILogger`, and records each function member read on `TSContext.ts`, the Program and its checker (`typeof value === 'function'`), in first-read order. Other reads are not traced: the enums `ts.SymbolFlags`, `ts.TypeFlags` and `ts.InternalSymbolName` (the same trace with every key of `TSContext.ts` adds these three, and `node has.mjs` answers `yes` for each on 7.0.2), and every read on nodes, types and symbols.

```sh
# from the repository root, after pnpm build; F is an empty temp directory
mkdir -p $F/src $F/node_modules/@djodjonx && ln -s $PWD/packages/neosyringe $F/node_modules/@djodjonx/neosyringe
echo '{"type":"module"}' > $F/package.json
cat > $F/src/main.ts <<'EOF'
import { defineBuilderConfig } from '@djodjonx/neosyringe';
interface ILogger { log(message: string): void }
class Service { constructor(private logger: ILogger) {} }
export const container = defineBuilderConfig({ injections: [{ token: Service }] });
EOF
cat > $F/trace.mjs <<'EOF'
import { createRequire } from 'node:module';
import path from 'node:path';
const [root, fixture] = process.argv.slice(2);
const ts = createRequire(path.join(root, 'packages/core/package.json'))('typescript');
const { Analyzer } = await import(path.join(root, 'packages/core/dist/analyzer/index.mjs'));
const { TSContext } = await import(path.join(root, 'packages/core/dist/TSContext.mjs'));
const order = [];
const note = (name) => { if (!order.includes(name)) order.push(name); };
const record = (target, label, wrap = {}) => new Proxy(target, {
  get(object, key) {
    const value = Reflect.get(object, key);
    if (typeof key !== 'string' || typeof value !== 'function') return value;
    note(`${label}.${key}`);
    return wrap[key] ?? value.bind(object);
  },
});
TSContext.ts = new Proxy(ts, { get(object, key) { if (typeof key === 'string' && typeof object[key] === 'function') note(`ts.${key}`); return Reflect.get(object, key); } });
const program = ts.createProgram([path.join(fixture, 'src/main.ts')], { strict: true, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022, skipLibCheck: true });
const checker = record(program.getTypeChecker(), 'Checker');
for (const error of new Analyzer(record(program, 'Program', { getTypeChecker: () => checker })).extractAllErrors()) {
  const at = error.sourceFile.getLineAndCharacterOfPosition(error.node.getStart());
  console.log(error.code, path.basename(error.sourceFile.fileName), at.line + 1, at.character + 1, error.message.split('\n')[0]);
}
console.log(`${order.length} members, first ${order[0]}`);
console.log(order.join(' '));
EOF
node $F/trace.mjs $PWD $F
```

On 5.9.3 it prints `NEO_MISSING_PROVIDER main.ts 4 63 Missing injection: 'ILogger' required by 'Service' is not registered in this builder nor its parents/extends`, then `41 members, first Program.getTypeChecker`. The 41 names given to `node has.mjs` in the consumer above answer `no` for five of them:

Calls absent by name on 7.0.2: `Program.getTypeChecker`, `Program.getSourceFiles`, `ts.forEachChild`, `ts.isTypeAssertionExpression`, `Checker.getSymbolsInScope`

They are listed in trace order. They are absent by name, which does not prove the capability is missing. So the unchanged `Analyzer` cannot run on 7.0.2: it takes a `ts.Program` (`packages/core/src/analyzer/Analyzer.ts:44`), and the analysis reads the checker with `program.getTypeChecker()` (`packages/core/src/analyzer/snapshot.ts:138`). Four of the five have a counterpart in the Capabilities table: `Project.checker` for `Program.getTypeChecker`, `Program.getSourceFileNames` with `Program.getSourceFile` for `Program.getSourceFiles`, the `node.forEachChild` method for `ts.forEachChild`, `ts.isTypeAssertion` for `ts.isTypeAssertionExpression`. The compiler contract suite below reads through `project.checker` and `node.forEachChild`. `Checker.getSymbolsInScope` is the first call with no counterpart verified: `Checker.resolveName` is a candidate and was not tried. No adapter of the `Analyzer` was tried.

The prototype that ran on 7.0.2 in CI is replaced by the compiler contract suite (`packages/core/tests/compiler`, issue #320). It runs the compiler port on TypeScript 5.9.3 and 6.0.3 with the classic binding, and on 7.1.2 with the native binding, which reads the dev dependency alias `typescript-native` of core. It runs in the jobs `test`, `typescript-6` and each leg of `distribution`, in the step `Compiler contract`, and on Windows with the unit tests of every package. A port operation that the native binding cannot answer fails the suite and is named. `scripts/ci/consumer-dist.mjs --typescript 7.0.2` still proves that a user on TypeScript 7 is refused and that the no-bundler build stops; a 7.x run that skips the no-bundler proof fails (`scripts/ci/consumer-dist.mjs`). The suite does not report `NEO_MISSING_PROVIDER`: the unchanged `Analyzer` cannot run on 7.x, and no adapter was tried. `tests/ci/typescript-7-statement.test.ts` checks that each of the five exists on the workspace TypeScript, so the list names real calls.

Commands: `node scripts/ci/consumer-dist.mjs --typescript 7.0.2` for the refusal, `pnpm --filter @djodjonx/neosyringe-core exec vitest run tests/compiler` for the contract suite.

## No-bundler tsc path

Measured in the consumer above with the archives (`npm pkg set scripts.prepare="ts-patch install -s"` first, then `npm pkg set scripts.build="neosyringe-tsc-guard && tsc -p no-bundler/tsconfig.json"`, as Getting Started asks):

| Command | Exit | Output |
|---|---|---|
| `npm install -D typescript@7.0.2 ts-patch@4.0.1 <archives>` | 1 | `ERESOLVE`, `peer typescript@"~5.9.3 \|\| ~6.0.3" from @djodjonx/neosyringe-lsp@0.4.6` |
| the same with `--legacy-peer-deps` | 0 | `added 59 packages`; `prepare` does not run |
| `npm install --legacy-peer-deps` | 1 | `prepare` runs `ts-patch install -s`: `TypeError: Cannot read properties of undefined (reading 'LineFeed')` |
| `npx --no-install ts-patch install -s`, `npx --no-install ts-patch check` | 1 | the same `TypeError` |
| `npm run build` (`neosyringe-tsc-guard && tsc -p no-bundler/tsconfig.json`) | 1 | `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 \|\| ~6.0.3; found 7.0.2. ...`; no `dist/main.js` |
| `npx tsc -p tsconfig.json` (the transformer listed in `plugins`), no guard | 0 | no output; `npx tsc -v` prints `Version 7.0.2` |
| `node dist/main.js` | 1 | `Error: NeoSyringe: defineBuilderConfig() called at runtime. ...` (`packages/neosyringe/src/types.ts:730`) |
| `npx --no-install neosyringe-check` | 1 | `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 \|\| ~6.0.3; found 7.0.2. ...` |

`tsc` 7 is a native executable (Transformer host row above) and runs no NeoSyringe code, so the transformer gate (`packages/unplugin/src/transformer.ts:69`) is never reached. The documented build script puts the `neosyringe-tsc-guard` bin before `tsc` (`packages/unplugin/package.json:10-12`, `packages/unplugin/src/tscGuard.ts:13-23`). It reads the installed TypeScript version and, outside the supported range, exits 1 with the `NEO_TYPESCRIPT_UNSUPPORTED` message of the other integrations. `scripts/ci/consumer-dist.mjs:1211-1259` proves it on the real `typescript@7.0.2`, with `ts-patch@4.0.1`: `npm run build` exits 1 with that message and writes no `dist/main.js`.

Limits, pinned by the same proof (`scripts/ci/consumer-dist.mjs:1250-1258`):

- A bare `tsc` or `npx tsc`, and any command that skips the `build` script, still exits 0 and emits a program that throws at start. The guard runs only where the script puts it.
- A pre-release of TypeScript 7 or later whose `x.y.z` is outside the range is not supported: the guard exits 1 with that message, as `neosyringe-check` does (`7.1.0-beta`, `7.2.0-dev.20261217.1`; `packages/core/src/typescriptSupport.ts`). A 7.1 pre-release inside it, such as `7.1.2-beta`, gets the bundler-plugin text.
- A project that keeps its old `build` script gets no guard (migration row MG-30).
- `npm install` on 7.0.2 still fails first, on the ts-patch `TypeError` of the rows above.

Not chosen: a guard in the `prepare` script alone, which does not run after `npm install -D <packages>`, `pnpm add` or `--ignore-scripts`.

## Decision

| Integration | Status on 7.0.2 | Reason | Follow-up |
|---|---|---|---|
| Bundler plugin | not supported | The unchanged analysis calls `Program.getTypeChecker`, `Program.getSourceFiles`, `ts.forEachChild`, `ts.isTypeAssertionExpression` and `Checker.getSymbolsInScope`, absent by name from 7.0.2, so it cannot run; `Checker.getSymbolsInScope` has no counterpart verified and no adapter was tried (Prototype); the plugin also creates programs and resolves modules itself (Program creation, Module resolution rows). The build stops with `NEO_TYPESCRIPT_UNSUPPORTED`. | — |
| CLI | not supported | Same analysis; `ts.createProgram` and the config readers are absent (Program creation, Config reading rows). `neosyringe-check` exits 1 with `NEO_TYPESCRIPT_UNSUPPORTED`. | — |
| Editor plugin | not supported | 7.0.2 ships no JS `tsserver` library, so the `init({ typescript })` plugin of `packages/lsp` has no host (Editor plugin host row). 7.0.2 has a native server (`tsc --lsp`); its plugin loading was not examined. No editor was run. | — |
| No-bundler tsc path | not supported | `tsc` 7 is native and loads no transformer; ts-patch 4.0.1 crashes on 7.0.2 (Transformer host row, No-bundler tsc path). The documented `npm run build` stops with `NEO_TYPESCRIPT_UNSUPPORTED`; a bare `tsc` does not. | — |

No second compiler package is added, and no published package depends on `typescript/unstable/*`. Install TypeScript 6 (`npm install -D typescript@~6.0.3`) or 5.9.

## TypeScript 7.1.2

Examined: typescript 7.1.2 on 2026-12-21. The 7.0.2 sections above stay as the dated record. TypeScript 7.0 is not supported; `~7.1.2` is. The CI run was read with `gh run view 50817843677`: its job `TypeScript 7.1` ended in success on commit `0523f6fcd` (other jobs of that run were still running when read).

### Setup

Every command below runs in a scratch consumer, outside the repository. Runs: Node 22.23.2, npm 10.9.8, ts-patch 4.0.1.

```sh
mkdir ts71 && cd ts71 && npm init -y && npm pkg set type=module
npm install -D typescript@7.1.2
npm install -D ts-patch@4.0.1
node -p "Object.keys(require('typescript'))"                        # [ 'version', 'versionMajorMinor' ]
cat > has.mjs <<'EOF'
// node has.mjs <name...>: prints "<name>: yes|no" for typescript 7.1. ts.X: a key of any ./ast* subpath.
// API.X, Program.X, Checker.X, ModuleResolver.X, LanguageService.X: a member of that class of typescript/sync.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const subpaths = Object.keys(require('typescript/package.json').exports).filter((key) => key === './ast' || key.startsWith('./ast/'));
const namespace = new Set();
for (const subpath of subpaths) for (const key of Object.keys(await import(`typescript${subpath.slice(1)}`))) namespace.add(key);
const sync = await import('typescript/sync');
for (const name of process.argv.slice(2)) {
  const [owner, member] = name.split('.');
  const found = owner === 'ts' ? namespace.has(member) : member in sync[owner].prototype;
  console.log(`${name}: ${found ? 'yes' : 'no'}`);
}
EOF
```

The main entry of 7.1.2 exports `version` and `versionMajorMinor` only, as 7.0.2 does. The compiler API lives under `typescript/sync`, `typescript/async` and the seven `typescript/ast*` subpaths. A name found on a prototype proves neither its signature nor its behaviour: `has.mjs` answers `yes` for a getter as for a method, and no call below was run unless its cell says so.

### Capabilities

| Capability | Call on 5.9 | TypeScript 7.1.2 | Command |
|---|---|---|---|
| Config reading | `ts.findConfigFile`, `ts.readConfigFile`, `ts.parseJsonConfigFileContent`, `ts.sys` (`packages/core/src/resolveProjectConfig.ts:21`, `:28`, `:33`) | `ts.findConfigFile`, `ts.readConfigFile`, `ts.parseJsonConfigFileContent` and `ts.sys` print `no`. `API.parseConfigFile`, `API.readConfigFile` and `API.parseJsonConfigFileContent` print `yes`. | `node has.mjs ts.findConfigFile ts.readConfigFile ts.parseJsonConfigFileContent ts.sys API.parseConfigFile API.readConfigFile API.parseJsonConfigFileContent` |
| Program creation | `ts.createProgram`, `ts.createCompilerHost` (`packages/cli/src/index.ts:206`, `packages/unplugin/src/projectSession.ts:332`, `packages/unplugin/src/transformer.ts:49`, `:60`) | `ts.createProgram` and `ts.createCompilerHost` print `no`. `API.createProgram` and `API.updateSnapshot` print `yes`. | `node has.mjs ts.createProgram ts.createCompilerHost API.createProgram API.updateSnapshot` |
| Source file access | `Program.getSourceFiles`, `Program.getSourceFile`, `Program.getRootFileNames` (`packages/core/src/bindings/typescript-classic/view.ts` (`createView`), `packages/cli/src/index.ts:207`, `packages/unplugin/src/transformer.ts:60`) | `getSourceFile`, `getRootFileNames` and `getSourceFileNames` print `yes`; `getSourceFiles` prints `no`. `Program.getSourceFile` is a getter at line 513 of `api.d.ts`; the call itself was not run. | `node has.mjs Program.getSourceFile Program.getSourceFiles Program.getRootFileNames Program.getSourceFileNames && grep -n "get getSourceFile()" node_modules/typescript/dist/api/sync/api.d.ts` |
| AST guards and traversal | `ts.isCallExpression`, `ts.isTypeAssertionExpression`, `ts.forEachChild`, `ts.createSourceFile` (`packages/core/src/analyzer/parsers/InjectionParser.ts` (`checkPrimitiveTokenForValue`), `packages/core/src/analyzer/parsers/factoryContract.ts` (`initializerIsConfigCall`), `packages/core/src/bindings/typescript-classic/syntax.ts` (`treeReads`), `packages/unplugin/src/markerUtils.ts:20`) | `ts.isCallExpression`, `ts.isTypeAssertion` and `ts.createSourceFile` print `yes`. `ts.isTypeAssertionExpression` and `ts.forEachChild` print `no`. `forEachChild<T>(visitor, visitArray?)` is a method of a node, at line 160 of `ast.d.ts`. | `node has.mjs ts.isCallExpression ts.isTypeAssertionExpression ts.isTypeAssertion ts.forEachChild ts.createSourceFile && grep -n "forEachChild<T>" node_modules/typescript/dist/ast/ast.d.ts` |
| Symbol and type queries | `Program.getTypeChecker`, `Checker.getSymbolAtLocation`, `Checker.getTypeAtLocation`, `Checker.getAliasedSymbol` (`packages/core/src/analyzer/snapshot.ts:138`, `packages/core/src/generator/tokensManifest.ts:189`, `packages/core/src/bindings/typescript-classic/semantics.ts` (`typesAt`), `packages/core/src/generator/tokensManifest.ts:181`) | `Program.getTypeChecker` prints `no`; `Checker.getSymbolAtLocation`, `Checker.getTypeAtLocation` and `Checker.getAliasedSymbol` print `yes`. The checker is the field `readonly checker: Checker` at line 441 of `api.d.ts`. | `node has.mjs Program.getTypeChecker Checker.getSymbolAtLocation Checker.getTypeAtLocation Checker.getAliasedSymbol && grep -n "readonly checker" node_modules/typescript/dist/api/sync/api.d.ts` |
| Scope lookup | `Checker.getSymbolsInScope` (`packages/core/src/generator/reservedNames.ts:22`, `packages/core/src/bindings/typescript-classic/semantics.ts` (`scopeSymbols`)) | `Checker.getSymbolsInScope` and `Checker.resolveName` print `yes`. | `node has.mjs Checker.getSymbolsInScope Checker.resolveName` |
| Module resolution | `ts.resolveModuleName`, `ts.createModuleResolutionCache` (`packages/unplugin/src/projectSession.ts:346`, `:350`, `packages/core/src/analyzer/shared/markerProvenance.ts:263`) | `ts.resolveModuleName` and `ts.createModuleResolutionCache` print `no`. `API.createModuleResolver` and `ModuleResolver.resolveModuleName` print `yes`. | `node has.mjs ts.resolveModuleName ts.createModuleResolutionCache API.createModuleResolver ModuleResolver.resolveModuleName` |
| Emit interception | `program.emit` is wrapped (`packages/unplugin/src/transformer.ts:272`) | `Program.emit` prints `yes`; `ts.Emitter` prints `no`. `Program.emit` is a getter whose call is `(emitOnly?: EmitOnly): EmitResult`, lines 674-675 of `api.d.ts`: no parameter for a transformer. No call was run, and no wrapping of `emit` was tried. | `node has.mjs Program.emit ts.Emitter && grep -n -A1 "get emit()" node_modules/typescript/dist/api/sync/api.d.ts` |
| Editor plugin host | tsserver plugin: `init` receives the TypeScript module (`packages/lsp/src/index.ts:62`) | `ls` prints five files (`getExePath.d.ts getExePath.js tsc.js version.cjs version.d.cts`), no `tsserver.js`. `ts.server` and `ts.createLanguageService` print `no`; `LanguageService.getCompletionsAtPosition` prints `yes`. `tsc --lsp --help` prints `Usage of lsp:` with `-pipe`, `-socket`, `-stdio` and exits 2. So the `init({ typescript })` plugin of `packages/lsp` has no JS host. Whether the native server loads plugins was not examined. | `ls node_modules/typescript/lib && node has.mjs ts.server ts.createLanguageService LanguageService.getCompletionsAtPosition && npx tsc --lsp --help` |
| Transformer host | ts-patch Program transformer (`packages/unplugin/src/transformer.ts:63`) | `bin/tsc` imports `../lib/tsc.js`, which starts a native executable with `process.execve`, or `execFileSync` as a fallback. `ts-patch install -s` (ts-patch 4.0.1) exits 1 with `TypeError: Cannot read properties of undefined (reading 'LineFeed')`. | `cat node_modules/typescript/bin/tsc node_modules/typescript/lib/tsc.js && npx --no-install ts-patch install -s` |

### Decision

| Path | Status on 7.1.2 | Evidence |
|---|---|---|
| bundler plugin | supported | CI run 50817843677, job `TypeScript 7.1`, steps `Plugin on TypeScript 7.1.2` and `Run the e2e suite on TypeScript 7.1.2`: success. |
| CLI | supported | CI run 50817843677, job `TypeScript 7.1`, step `CLI on TypeScript 7.1.2`: success. |
| VS Code extension | supported | CI run 50817843677, job `TypeScript 7.1`, step `Extension on TypeScript 7.1.2`: success. |
| tsc transformer | not supported | CI run 50817843677, job `TypeScript 7.1`, steps `Guard and transformer` and `Consumer distribution on TypeScript 7.1.2`: success. The guard and the transformer stop with the bundler plugin text. Use the bundler plugin. |
| tsserver plugin | not supported | `ls packages/core/node_modules/typescript-native/lib` prints `getExePath.d.ts getExePath.js tsc.js version.cjs version.d.cts`: no `tsserver.js`, so the plugin has no host. The editor adds one diagnostic that names the VS Code extension. Use the VS Code extension. |

## Sources

- The installed `typescript@7.0.2` package: its `package.json`, `lib/` and `dist/` declarations, read with the commands above. Its `README.md` says nothing about transformers or language-service plugins (`cat node_modules/typescript/README.md`).
- `ts-patch@4.0.1`, run as above.
- No statement of the TypeScript team was used. Every line of this page rests on a command shown here.
