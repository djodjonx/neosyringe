// The child of tests/e2e/plugin-on-ts71.test.ts. It runs in a sandbox whose `typescript` is the compiler under test, so what it
// reads is what the plugin reads there. It prints one line, `RESULT <json>`, and never throws: a failure is a value.
//   node plugin-on-ts71-child.mjs <scenario> '<json arguments>'
// Scenarios: `build`, `failure`, `watch` (the compiler processes and the output), `golden` (the plugin and the analyzer on cases).
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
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
  return { ...(await selection()), during: seen.pids, after: compilerPids(), failed: outcome.failed, output: outcome.output, expectFailure: failing };
}

/**
 * A Vite dev server watching the project: every file is transformed once, one file is rewritten, and the files are asked for again.
 * The transform runs again on the files Vite no longer holds: the changed one, and the importers the plugin invalidated.
 */
async function closed(server) {
  await server.close();
  return compilerPids();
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
    return { ...(await selection()), during, ids, heard: changed.has(args.changed), after: await closed(server) };
  } finally {
    await server.close();
  }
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

const scenarios = { build: () => buildOrFail(false), failure: () => buildOrFail(true), watch, golden };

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
