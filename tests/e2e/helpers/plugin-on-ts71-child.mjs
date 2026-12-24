// The child of tests/e2e/plugin-on-ts71.test.ts and tests/e2e/dev-server.test.ts. It runs in a sandbox whose `typescript` is the compiler under test, so what it
// reads is what the plugin reads there. It prints one line, `RESULT <json>`, and never throws: a failure is a value.
//   node plugin-on-ts71-child.mjs <scenario> '<json arguments>'
// Scenarios: `build`, `failure`, `watch` (the compiler processes and the output), `golden` (the plugin and the analyzer on cases),
// `rollupWatch` (a Rollup watch whose session process is killed), `esbuild` (an esbuild build and the error it stops with),
// `serve` (a Vite dev server over HTTP, and every module reached from one URL), `library` (an esbuild context or a Rollup watch
// rebuilt once per step, with what the import filter resolved and parsed in each build).
import childProcess, { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [scenario = '', raw = '{}'] = process.argv.slice(2);
const args = JSON.parse(raw);

/**
 * The ids of the processes below this one, `ps` itself left out: the compiler processes the plugin started. A process that ended
 * and is not yet collected by its parent (state `Z`) is gone: it is left out too.
 */
function compilerPids() {
  // The `ps` of Git for Windows has no `-A`: processes are not counted there, and the files seen are still reported.
  if ((process.env.CHILD_PLATFORM ?? process.platform) === 'win32') return [];
  const listing = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,stat=,comm='], { encoding: 'utf8' });
  const parentOf = new Map();
  const left = new Set();
  for (const line of listing.split('\n')) {
    const found = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (found === null) continue;
    parentOf.set(Number(found[1]), Number(found[2]));
    if (found[3].startsWith('Z') || path.basename(found[4].trim()) === 'ps') left.add(Number(found[1]));
  }
  const below = [];
  for (const [pid] of parentOf) {
    if (left.has(pid)) continue;
    for (let at = parentOf.get(pid); at !== undefined; at = parentOf.get(at)) {
      if (at === process.pid) {
        below.push(pid);
        break;
      }
    }
  }
  return below.sort((a, b) => a - b);
}

/** The binding the plugin picks: the same call as `selectedBinding` in the plugin, on the compiler of this sandbox. */
async function selection() {
  const { installedCompiler, selectBinding } = await import('@djodjonx/neosyringe-core/context');
  const { version } = installedCompiler();
  const picked = selectBinding({ version });
  return { version, binding: 'unsupported' in picked ? picked.unsupported : picked.binding.id };
}

/**
 * The plugin, wrapped so that its transform is observed where it ends: after it returns (the session is open), and in its error
 * path before the error leaves (the session is still open too). `seen` holds the compiler processes at those points and the
 * ids the transform ran on, in order.
 */
async function observedPlugin(options) {
  const { neoSyringePlugin } = await import('@djodjonx/neosyringe-plugin');
  const plugin = neoSyringePlugin.vite(options);
  const seen = { pids: [], ids: [] };
  const inner = typeof plugin.transform === 'function' ? plugin.transform : plugin.transform.handler;
  const sample = () => {
    const now = compilerPids();
    if (now.length > seen.pids.length) seen.pids = now;
  };
  const wrapped = function transform(code, id, ...rest) {
    seen.ids.push(id);
    try {
      const out = inner.call(this, code, id, ...rest);
      if (out !== null && typeof out === 'object' && typeof out.then === 'function') {
        return out.then((value) => {
          sample();
          return value;
        }, (error) => {
          sample();
          throw error;
        });
      }
      sample();
      return out;
    } catch (error) {
      sample();
      throw error;
    }
  };
  plugin.transform = typeof plugin.transform === 'function' ? wrapped : { ...plugin.transform, handler: wrapped };
  return { plugin, seen };
}

async function viteBuild(plugin, project, entry) {
  const { build } = await import('vite');
  return build({
    root: project,
    configFile: false,
    logLevel: 'silent',
    plugins: [plugin],
    build: {
      outDir: path.join(project, 'dist'),
      emptyOutDir: true,
      minify: false,
      lib: { entry: path.join(project, entry), formats: ['es'], fileName: 'out' },
      rollupOptions: { external: [/^@djodjonx\/neosyringe/] },
    },
  });
}

function codeOf(output) {
  const bundles = Array.isArray(output) ? output : [output];
  return bundles.flatMap((bundle) => bundle.output.map((chunk) => chunk.code ?? '')).join('\n');
}

async function buildOrFail(failing) {
  const { plugin, seen } = await observedPlugin({ project: path.join(args.project, 'tsconfig.json') });
  let outcome;
  try {
    outcome = { output: codeOf(await viteBuild(plugin, args.project, args.entry)), failed: false };
  } catch (error) {
    outcome = { output: error instanceof Error ? error.message : String(error), failed: true };
  }
  return { ...(await selection()), during: seen.pids, after: await stillBelow(seen.pids), failed: outcome.failed, output: outcome.output, expectFailure: failing };
}

/**
 * A Vite dev server watching the project: every file is transformed once, one file is rewritten, and the files are asked for again.
 * The transform runs again on the files Vite no longer holds: the changed one, and the importers the plugin invalidated.
 */
async function closed(server, seen) {
  await server.close();
  return stillBelow(seen);
}

async function watch() {
  const { createServer } = await import('vite');
  const { plugin, seen } = await observedPlugin({ project: path.join(args.project, 'tsconfig.json') });
  const changed = new Set();
  const watcher = { name: 'probe-watch-change', watchChange(id) { changed.add(path.basename(id)); } };
  const server = await createServer({
    root: args.project,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    plugins: [plugin, watcher],
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    for (const file of args.files) await server.transformRequest(`/${file}`);
    const during = seen.pids;
    seen.ids.length = 0;
    const file = path.join(args.project, args.changed);
    // The watcher misses a write made before it scanned the file: the write is repeated until the plugin hears of it.
    for (let round = 0; round < 80 && !changed.has(args.changed); round += 1) {
      appendFileSync(file, `// write ${round}\n`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    for (const name of args.files) await server.transformRequest(`/${name}`);
    const ids = [...new Set(seen.ids.map((id) => path.basename(id)))].sort();
    return { ...(await selection()), during, ids, heard: changed.has(args.changed), after: await closed(server, seen.pids) };
  } finally {
    await server.close();
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The ids still alive once each has had `ms` to exit. */
async function leftAlive(pids, ms = 30_000) {
  const start = Date.now();
  while (pids.some(alive) && Date.now() - start < ms) await new Promise((resolve) => setTimeout(resolve, 10));
  return pids.filter(alive);
}

/**
 * The ids below this process once the compiler processes, those of `seen` and those listed now, have had the time `leftAlive`
 * gives them to exit. The `close()` of TypeScript 7.1.2 returns before its process has: a process still listed did not end.
 */
async function stillBelow(seen) {
  await leftAlive([...new Set([...seen, ...compilerPids()])]);
  return compilerPids();
}

/**
 * A Rollup watch on one file. The process of the session is killed after the first bundle, then the file is edited twice.
 * `builds` holds every build, in order: the error of a failed one, the bundle of another.
 */
async function rollupWatch() {
  /** Every process this child starts from here: the compiler processes of the plugin. */
  const spawned = [];
  const spawn = childProcess.spawn;
  childProcess.spawn = (...spawnArgs) => {
    const child = spawn(...spawnArgs);
    spawned.push(child.pid);
    return child;
  };
  const { neoSyringePlugin } = await import('@djodjonx/neosyringe-plugin');
  const { watch: watchBundle } = await import('rollup');
  const { transformWithOxc } = await import('vite');
  const plugin = neoSyringePlugin.rollup({ project: path.join(args.project, 'tsconfig.json') });
  // Rollup reads JavaScript: the types go after the plugin has read the TypeScript.
  const strip = {
    name: 'strip-types',
    async transform(code, id) {
      if (!id.endsWith('.ts')) return null;
      const out = await transformWithOxc(code, id);
      return { code: out.code, map: out.map };
    },
  };
  const file = path.join(args.project, args.entry);
  const bundle = path.join(args.project, 'dist', 'out.js');
  const builds = [];
  let ended = () => {};
  /** True at the end of the next build, false when none ended within `ms`. */
  const nextEnd = (ms) => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    ended = () => {
      clearTimeout(timer);
      resolve(true);
    };
  });
  const watcher = watchBundle({
    input: file,
    external: [/^@djodjonx\/neosyringe/],
    plugins: [plugin, strip],
    output: { file: bundle, format: 'es' },
    watch: { clearScreen: false },
  });
  watcher.on('event', (event) => {
    if (event.code === 'BUNDLE_END') builds.push({ failed: false, output: readFileSync(bundle, 'utf8') });
    if (event.code === 'ERROR') builds.push({ failed: true, message: String(event.error?.message) });
    if (event.code === 'BUNDLE_END' || event.code === 'ERROR') void event.result?.close();
    if (event.code === 'END') ended();
  });
  await nextEnd(120_000);

  const stateKey = Object.getOwnPropertySymbols(plugin).find((symbol) => symbol.description === 'neoSyringe.sessionState');
  const session = plugin[stateKey]?.project?.pid;
  // The shared process of the binding starts first, the one of the session second.
  const killed = spawned.length === 2 && spawned[1] === session ? 'the session process' : `${session} of ${spawned.join(', ')}`;
  process.kill(session, 'SIGKILL');
  await leftAlive([session]);

  /** Writes the edit until a build answers it: the watcher misses a write made before it scanned the file. */
  const edit = async (mark) => {
    const before = builds.length;
    const answered = () => builds.slice(before).some((build) => build.failed || build.output.includes(mark));
    for (let round = 0; round < 60 && !answered(); round += 1) {
      writeFileSync(file, `${args.source.replace('MARK0', mark)}// ${round}\n`);
      await nextEnd(1_000);
    }
  };
  await edit('MARK1');
  await edit('MARK2');

  let closed = true;
  try {
    await watcher.close();
  } catch (error) {
    closed = String(error);
  }
  return { ...(await selection()), killed, builds, closed, left: await leftAlive(spawned) };
}

async function golden() {
  const { neoSyringePlugin } = await import('@djodjonx/neosyringe-plugin');
  const { Analyzer, toStableDiagnostic } = await import('@djodjonx/neosyringe-core/analyzer');
  const { installedCompiler, selectBinding } = await import('@djodjonx/neosyringe-core/context');
  const picked = selectBinding({ version: installedCompiler().version });
  if ('unsupported' in picked) throw new Error(picked.unsupported);
  const { binding } = picked;
  const rows = {};
  for (const one of args.cases) {
    const row = { plugin: null, diagnostics: null };
    try {
      const plugin = neoSyringePlugin.vite({ project: args.tsconfig, validation: one.validation });
      try {
        const out = plugin.transform(readFileSync(one.entry, 'utf8'), one.entry);
        // The usage check of the build runs at its end, as `pluginOutputOf` does: its errors are the build's.
        plugin.buildEnd();
        row.plugin = typeof out === 'string' ? { code: out, map: null } : out === null || out === undefined ? null : { code: out.code, map: out.map ?? null };
      } catch (error) {
        row.plugin = { error: error instanceof Error ? error.message : String(error) };
        try {
          plugin.buildEnd();
        } catch {
          // The build failed already: its end must only free what it holds.
        }
      }
      const project = binding.resolveProject({ cwd: args.root, project: args.tsconfig });
      const view = binding.openView({ options: project.options, fileNames: [one.entry] });
      try {
        const errors = new Analyzer(view, { root: args.root, validation: one.validation }).extractAllErrors();
        row.diagnostics = errors.map((error) => {
          const stable = toStableDiagnostic(error);
          return {
            code: stable.code ?? error.type,
            severity: stable.severity,
            message: error.message,
            file: error.origin.file.replace(/\\/g, '/'),
            start: error.origin.start,
            length: error.origin.length,
          };
        });
      } finally {
        view.close?.();
      }
    } catch (error) {
      row.failure = error instanceof Error ? error.stack ?? error.message : String(error);
    }
    rows[one.name] = row;
  }
  binding.close?.();
  return { ...(await selection()), rows };
}

async function esbuildBuild() {
  const { neoSyringePlugin } = await import('@djodjonx/neosyringe-plugin');
  const { build } = await import('esbuild');
  try {
    await build({
      absWorkingDir: args.project,
      entryPoints: [args.entry],
      bundle: true,
      write: false,
      format: 'esm',
      logLevel: 'silent',
      external: ['@djodjonx/neosyringe'],
      plugins: [neoSyringePlugin.esbuild({ project: path.join(args.project, 'tsconfig.json') })],
    });
    return { failed: false, output: '' };
  } catch (error) {
    return { failed: true, output: error instanceof Error ? error.message : String(error) };
  }
}

/** The specifiers a module served by Vite imports, read from its tree: an import written in a string or a comment is not one. */
function importsOf(node, found = []) {
  if (Array.isArray(node)) {
    for (const child of node) importsOf(child, found);
  } else if (typeof node === 'object' && node !== null) {
    if (/^(ImportDeclaration|ImportExpression|ExportNamedDeclaration|ExportAllDeclaration)$/.test(node.type) && typeof node.source?.value === 'string') {
      found.push(node.source.value);
    }
    for (const child of Object.values(node)) importsOf(child, found);
  }
  return found;
}

/** What a browser asks for from a page: the `src` of each script, and what each inline module script imports. */
async function scriptsOf(html, parse) {
  const found = [];
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = /\bsrc="([^"]*)"/.exec(attributes);
    if (src !== null) found.push(src[1]);
    else found.push(...importsOf(await parse(body)));
  }
  return found;
}

/**
 * A Vite dev server over HTTP, on a free port, with the dependency handling Vite has by default. `entry` is requested, then every
 * module it imports, recursively: nothing else is asked for. One answer per URL; the text of the ones named in `keep` is returned.
 */
async function serve() {
  const { createServer, parseAstAsync } = await import('vite');
  const { neoSyringePlugin } = await import('@djodjonx/neosyringe-plugin');
  const plugins = [neoSyringePlugin.vite({ project: path.join(args.project, 'tsconfig.json') })];
  if (args.react) plugins.push((await import('@vitejs/plugin-react')).default());
  const server = await createServer({ root: args.project, configFile: false, logLevel: 'silent', plugins, server: { host: '127.0.0.1', port: 0 } });
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    const queue = [new URL(args.entry, origin).href];
    const asked = new Set(queue);
    const answers = [];
    for (const url of queue) {
      const { pathname } = new URL(url);
      const response = await fetch(url, { headers: { accept: pathname === '/' ? 'text/html' : '*/*' } });
      const text = await response.text();
      const type = response.headers.get('content-type')?.split(';')[0] ?? '';
      const answer = { path: pathname, status: response.status, type };
      if (args.keep?.includes(pathname)) answer.text = text;
      // The error page of Vite holds the error as one line of JSON.
      const failure = /const error = (\{.*\})/.exec(text);
      if (response.status !== 200) answer.message = failure === null ? text.slice(0, 500) : JSON.parse(failure[1]).message;
      answers.push(answer);
      if (response.status !== 200) continue;
      const imported = type === 'text/html' ? await scriptsOf(text, parseAstAsync) : type.endsWith('javascript') ? importsOf(await parseAstAsync(text)) : [];
      for (const specifier of imported) {
        const next = new URL(specifier, url).href;
        if (!asked.has(next)) {
          asked.add(next);
          queue.push(next);
        }
      }
    }
    return { ...(await selection()), answers };
  } finally {
    await server.close();
  }
}

/** The changes of one step: files written, then package links retargeted. A step without changes rebuilds as is. */
function applyStep(step) {
  for (const [file, text] of Object.entries(step.write ?? {})) {
    mkdirSync(path.dirname(path.join(args.project, file)), { recursive: true });
    writeFileSync(path.join(args.project, file), text);
  }
  for (const [link, target] of Object.entries(step.link ?? {})) {
    mkdirSync(path.dirname(path.join(args.project, link)), { recursive: true });
    rmSync(path.join(args.project, link), { force: true });
    symlinkSync(path.join(args.project, target), path.join(args.project, link), 'dir');
  }
}

/** What the filter did since the last call, read on the state of the plugin, and the files the transform ran on. */
function filterMeter(stateOf, ids) {
  const before = { resolutions: 0, parses: 0, pairs: 0 };
  return (outcome) => {
    const state = stateOf() ?? {};
    const pairs = state.filterResolutionPairs ?? [];
    const built = pairs.slice(before.pairs);
    const report = {
      ...outcome,
      resolutions: state.filterResolutions === undefined ? 'no counter' : state.filterResolutions - before.resolutions,
      parses: (state.filterParses ?? 0) - before.parses,
      duplicates: built.filter((pair, index) => built.indexOf(pair) !== index),
      ids: [...new Set(ids.splice(0))].sort(),
    };
    Object.assign(before, { resolutions: state.filterResolutions ?? 0, parses: state.filterParses ?? 0, pairs: pairs.length });
    return report;
  };
}

const stateOfPlugin = (plugin) => plugin[Object.getOwnPropertySymbols(plugin).find((symbol) => symbol.description === 'neoSyringe.sessionState')];

async function esbuildSteps() {
  const { neoSyringePlugin } = await import('@djodjonx/neosyringe-plugin');
  const { createEsbuildPlugin } = await import('unplugin');
  const { context } = await import('esbuild');
  const raw = neoSyringePlugin.raw({ project: path.join(args.project, 'tsconfig.json') }, { framework: 'esbuild' });
  const ids = [];
  const transform = raw.transform;
  raw.transform = function observed(code, id) {
    ids.push(path.basename(id));
    return transform.call(this, code, id);
  };
  const meter = filterMeter(() => stateOfPlugin(raw), ids);
  const built = await context({
    absWorkingDir: args.project,
    entryPoints: [args.entry],
    bundle: true,
    write: false,
    format: 'esm',
    logLevel: 'silent',
    resolveExtensions: ['.ts', '.tsx', '.js'],
    external: ['@djodjonx/neosyringe'],
    plugins: [createEsbuildPlugin(() => raw)()],
  });
  const builds = [];
  try {
    for (const step of [{}, ...(args.steps ?? [])]) {
      applyStep(step);
      try {
        const out = await built.rebuild();
        builds.push(meter({ failed: false, output: out.outputFiles.map((file) => file.text).join('\n') }));
      } catch (error) {
        builds.push(meter({ failed: true, output: String(error instanceof Error ? error.message : error) }));
      }
    }
  } finally {
    await built.dispose();
  }
  return { ...(await selection()), builds };
}

/** Rollup reads neither `.ts` specifiers nor a package: the two forms the projects of these tests use. */
const resolveTypeScript = {
  name: 'resolve-typescript',
  resolveId(source, importer) {
    if (importer === undefined || source.startsWith('@djodjonx/')) return null;
    if (source.startsWith('.')) return `${path.resolve(path.dirname(importer), source)}.ts`;
    return path.join(args.project, 'node_modules', source, 'index.ts');
  },
  // Every module goes through `transform` again, the cached ones too.
  shouldTransformCachedModule: () => true,
};

async function rollupSteps() {
  const { neoSyringePlugin } = await import('@djodjonx/neosyringe-plugin');
  const { watch: watchBundle } = await import('rollup');
  const { transformWithOxc } = await import('vite');
  const plugin = neoSyringePlugin.rollup({ project: path.join(args.project, 'tsconfig.json') });
  const ids = [];
  const transform = plugin.transform;
  const observed = function observed(code, id) {
    ids.push(path.basename(id));
    return (typeof transform === 'function' ? transform : transform.handler).call(this, code, id);
  };
  plugin.transform = typeof transform === 'function' ? observed : { ...transform, handler: observed };
  const strip = {
    name: 'strip-types',
    async transform(code, id) {
      const out = await transformWithOxc(code, id);
      return { code: out.code, map: out.map };
    },
  };
  const bundle = path.join(args.project, 'dist', 'out.js');
  const meter = filterMeter(() => stateOfPlugin(plugin), ids);
  let last;
  let ended = () => {};
  const nextEnd = (ms) => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    ended = () => {
      clearTimeout(timer);
      resolve(true);
    };
  });
  const first = nextEnd(120_000);
  const watcher = watchBundle({
    input: path.join(args.project, args.entry),
    external: [/^@djodjonx\/neosyringe/],
    plugins: [resolveTypeScript, plugin, strip],
    output: { file: bundle, format: 'es' },
    watch: { clearScreen: false },
  });
  watcher.on('event', (event) => {
    if (event.code === 'BUNDLE_END') last = { failed: false, output: readFileSync(bundle, 'utf8') };
    if (event.code === 'ERROR') last = { failed: true, output: String(event.error?.message) };
    if (event.code === 'BUNDLE_END' || event.code === 'ERROR') void event.result?.close();
    if (event.code === 'END') ended();
  });
  const builds = [];
  try {
    await first;
    builds.push(meter(last));
    for (const step of args.steps ?? []) {
      // The watcher misses a write made before it scanned the file: the write is repeated until a build answers it.
      let answered = false;
      for (let round = 0; round < 60 && !answered; round += 1) {
        const end = nextEnd(2_000);
        applyStep(step);
        answered = (await end) && (step.until === undefined || last.output.includes(step.until));
      }
      builds.push(answered ? meter(last) : meter({ failed: true, output: 'no build answered the step' }));
    }
  } finally {
    await watcher.close();
  }
  return { ...(await selection()), builds };
}

const scenarios = { build: () => buildOrFail(false), failure: () => buildOrFail(true), watch, golden, rollupWatch, esbuild: esbuildBuild, serve, library: () => (args.tool === 'rollup' ? rollupSteps() : esbuildSteps()) };

let result;
try {
  const run = scenarios[scenario];
  if (run === undefined) throw new Error(`no scenario named ${scenario}`);
  result = await run();
} catch (error) {
  result = { error: error instanceof Error ? (error.stack ?? error.message) : String(error) };
}
// A compiler process left open must not keep the child alive: it ends with this process, once the pipe holds the whole line.
process.stdout.write(`\nRESULT ${JSON.stringify(result)}\n`, () => process.exit(0));
