import { readFileSync } from 'node:fs';
// The namespace: a named import of a missing `registerHooks` fails before the message of the refusal.
import * as nodeModule from 'node:module';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isNeoBuildError } from './buildErrors';
import { bunRoot } from './bunRoot';
import { bindingOf } from './compilerBinding';
import type { DirectHost } from './directEdits';
import { rewriteEmittedOutput, type EmittedSourceMap } from './emittedMap';
import { startBuild, transformModule } from './hostHooks';
import { createHost } from './hostState';
import type { SessionSourceMap } from './text/mappings';

/**
 * The entry of `deno run`, `deno test` and `node`: `--import` runs this module before the program. Each TypeScript file then
 * loaded goes through the transform of the build plugin, and a file the transform leaves alone is loaded by the runtime itself.
 * There is no build config: the project is found from the first TypeScript file, and there is no end of build: an error is
 * thrown while its file loads.
 */

/** Deno 2.8.0 to 2.8.2 have `registerHooks` and hang once a load hook is there. */
const DENO_MINIMUM = '2.8.3';
/** The first Node that strips types with no flag. */
const NODE_MINIMUM = '22.18.0';

const TYPESCRIPT = /\.(ts|tsx|mts|cts)$/;

/** The version of `Deno`, read from `globalThis`: the package has no Deno types. */
function denoVersion(): string | undefined {
  const deno: unknown = Reflect.get(globalThis, 'Deno');
  if (typeof deno !== 'object' || deno === null || !('version' in deno)) return undefined;
  const { version } = deno;
  return typeof version === 'object' && version !== null && 'deno' in version && typeof version.deno === 'string' ? version.deno : undefined;
}

function bunVersion(): string | undefined {
  const bun: unknown = Reflect.get(globalThis, 'Bun');
  return typeof bun === 'object' && bun !== null && 'version' in bun && typeof bun.version === 'string' ? bun.version : undefined;
}

/** The runtime this module is imported by. Throws on one the entry cannot run on, before anything is registered. */
function supportedRuntime(): DirectHost {
  const bun = bunVersion();
  if (bun !== undefined) {
    throw new Error(`NeoSyringe: @djodjonx/neosyringe-plugin/register is for Deno and Node, this is Bun ${bun}. Name @djodjonx/neosyringe-plugin/bun-preload in \`preload\` of bunfig.toml.`);
  }
  const deno = denoVersion();
  if (deno !== undefined) {
    // Numbers, not strings: 2.10.0 is newer than 2.8.3.
    if (deno.localeCompare(DENO_MINIMUM, 'en', { numeric: true }) < 0) {
      throw new Error(`NeoSyringe: @djodjonx/neosyringe-plugin/register needs Deno ${DENO_MINIMUM} or newer, this is Deno ${deno}.`);
    }
    return 'deno';
  }
  if (typeof nodeModule.registerHooks !== 'function' || !process.features.typescript) {
    throw new Error(`NeoSyringe: @djodjonx/neosyringe-plugin/register needs Node ${NODE_MINIMUM} or newer with type stripping on, this is Node ${process.versions.node}.`);
  }
  return 'node';
}

const runtime = supportedRuntime();
const host = createHost({}, runtime);
let started = false;

/** One project for the process, so a token has one id. A start that throws runs again at the next file. */
function start(file: string): void {
  if (started) return;
  host.flags.bundlerRoot = bunRoot({ entrypoints: [file] });
  startBuild(host, undefined);
  started = true;
}

/** The transform of a file. An analysis error is the text of a build alone: a runtime prints every property of an error. */
function transformed(file: string): { code: string; map: SessionSourceMap; original: string } | undefined {
  start(file);
  // Read from the disk: what Deno hands a hook is JavaScript already.
  const original = readFileSync(file, 'utf8');
  try {
    const result = transformModule(host, {}, original, file);
    return result === undefined || result.map == null ? undefined : { code: result.code, map: result.map, original };
  } catch (error) {
    if (!isNeoBuildError(error)) throw error;
    const report = new Error(error.message);
    report.name = error.name;
    report.stack = `${report.name}: ${report.message}`;
    throw report;
  }
}

/** The inline map of a text whose sources are file names: each is written as an absolute `file:` URL. */
function inlineMap(map: EmittedSourceMap, file: string): string {
  const sources = (map.sources ?? []).map((source) => (source === null ? null : pathToFileURL(path.resolve(path.dirname(file), source)).href));
  const encoded = Buffer.from(JSON.stringify({ ...map, sources }), 'utf8').toString('base64');
  // No `charset` parameter: Deno 2.8.3 drops a map that has one.
  return `\n//# sourceMappingURL=data:application/json;base64,${encoded}\n`;
}

/** Whether a text holds a decorator: Deno passes it through, and its engine does not read one. */
function holdsDecorator(code: string): boolean {
  const { syntax, root } = bindingOf().parseFile('neo-stripped.ts', code);
  let found = false;
  const visit = (node: typeof root): void => {
    if (syntax.hasModifier(node, 'decorator')) found = true;
    else syntax.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function cannotRun(file: string, holds: 'JSX' | 'decorators', cause?: unknown): Error {
  const error = new Error(`NeoSyringe: ${file} holds a container and ${holds}, which Deno cannot run from a load hook. Move the container to a file without ${holds}.`, { cause });
  error.stack = `${error.name}: ${error.message}`;
  return error;
}

/**
 * The JavaScript of a transformed file, for Deno. `stripTypeScriptTypes` names its source `file:///stripTypeScriptTypes.ts`
 * and ignores `sourceUrl`: its map is composed with the one of the transform.
 */
function javaScriptOf(file: string, { code, map, original }: NonNullable<ReturnType<typeof transformed>>): string {
  let stripped: string;
  try {
    stripped = nodeModule.stripTypeScriptTypes(code, { mode: 'transform', sourceMap: true });
  } catch (error) {
    // The strip reads the text as `.ts`: it does not parse JSX.
    if (file.endsWith('.tsx')) throw cannotRun(file, 'JSX', error);
    throw error;
  }
  const comment = /\/\/# sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)\s*$/.exec(stripped);
  const javaScript = comment === null ? stripped : stripped.slice(0, comment.index);
  if (holdsDecorator(javaScript)) throw cannotRun(file, 'decorators');
  if (comment === null) return javaScript;
  const emitted = JSON.parse(Buffer.from(comment[1] ?? '', 'base64').toString('utf8')) as EmittedSourceMap;
  const composed = rewriteEmittedOutput(
    `${file}.js.map`,
    JSON.stringify({ ...emitted, sources: [file] }),
    [{ fileName: file }],
    new Map([[file, { map, originalText: original }]]),
  );
  return `${javaScript}${inlineMap(JSON.parse(composed) as EmittedSourceMap, file)}`;
}

/**
 * Whether Node can run a container file as the user wrote it: a syntax error, an enum or a parameter property it only strips,
 * a decorator. Node strips what the hook returns, so it would name a line of the generated text.
 */
function nodeRuns(original: string): boolean {
  const mode = process.features.typescript === 'transform' ? 'transform' : 'strip';
  const emit = process.emitWarning;
  // `stripTypeScriptTypes` warns that it is experimental: a run has no more output than the runtime gives.
  process.emitWarning = () => undefined;
  try {
    return !holdsDecorator(nodeModule.stripTypeScriptTypes(original, { mode }));
  } catch {
    return false;
  } finally {
    process.emitWarning = emit;
  }
}

let mapped = false;

/** Synchronous: a `require` of a TypeScript file cannot wait for a loader. */
const load: nodeModule.LoadHookSync = (url, context, nextLoad) => {
  if (!url.startsWith('file:')) return nextLoad(url, context);
  const file = fileURLToPath(url);
  if (!TYPESCRIPT.test(file)) return nextLoad(url, context);
  // The runtime first: what it cannot load, it reports itself, with its own message and the place in the user file.
  const next = nextLoad(url, context);
  // Deno answers no source for a file that is not there or does not parse, and throws once the hook returns.
  if (runtime === 'deno' && next.source === null) return next;
  const result = transformed(file);
  if (result === undefined) return next;
  if (runtime === 'deno') return { format: 'module', source: javaScriptOf(file, result), shortCircuit: true };
  // The text as written: Node then refuses it at its line.
  if (!nodeRuns(result.original)) return next;
  // Node reads an inline map only with its source maps on, and then strips the types itself: every position stays.
  if (!mapped) {
    nodeModule.setSourceMapsSupport(true);
    mapped = true;
  }
  return { ...next, source: `${result.code}${inlineMap(result.map, file)}` };
};

nodeModule.registerHooks({ load });
