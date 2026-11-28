// Builds the pilot of examples/production-http with the real esbuild plugin and drives it: the helper of the e2e tests, of
// the soak and of the cost bench. Needs a fresh `pnpm build` (packages/unplugin/dist). Nothing here is a test or a budget.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest, Agent } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const pilotEntry = path.join(repoRoot, 'examples/production-http/src/entry.ts');

const scratch = [];
let loads = 0;

function scratchDir(prefix) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** Builds the pilot bundle (cjs, node, production). `observation` is the build option of the plugin. */
export async function buildPilotBundle({ observation }) {
  const dir = scratchDir('t12-pilot-build-');
  const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
  const project = path.join(dir, 'tsconfig.json');
  writeFileSync(project, JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: [path.join(repoRoot, 'examples/production-http/src/**/*.ts').replace(/\\/g, '/')],
  }));
  const plugin = pluginRequire('./dist/index.cjs');
  const esbuild = pluginRequire('esbuild');
  const previousEnv = process.env.NODE_ENV;
  const previousWarn = console.warn;
  const warnings = [];
  process.env.NODE_ENV = 'production';
  console.warn = (...args) => {
    warnings.push(String(args[0]));
  };
  try {
    const result = await esbuild.build({
      absWorkingDir: repoRoot,
      entryPoints: [pilotEntry],
      tsconfig: project,
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [plugin.neoSyringePlugin.esbuild({ project, validation: 'strict', observation })],
    });
    return { code: result.outputFiles[0].text, warnings };
  } finally {
    console.warn = previousWarn;
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
}

/** Bundles one TypeScript program (`app.ts`) with the real plugin: the integration scenarios of the tests, not the pilot. */
export async function bundleProgram(source, pluginOptions, nodeEnv = 'production') {
  const dir = scratchDir('t12-program-');
  const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
  const project = path.join(dir, 'tsconfig.json');
  writeFileSync(path.join(dir, 'app.ts'), source);
  writeFileSync(project, JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['**/*.ts'],
  }));
  const plugin = pluginRequire('./dist/index.cjs');
  const esbuild = pluginRequire('esbuild');
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    const result = await esbuild.build({
      absWorkingDir: dir,
      entryPoints: ['app.ts'],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': JSON.stringify(nodeEnv) },
      plugins: [plugin.neoSyringePlugin.esbuild({ project, validation: 'strict', ...pluginOptions })],
    });
    return result.outputFiles[0].text;
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
}

/** The exports of a bundle, loaded as a fresh module. */
export function loadBundleModule(code) {
  const dir = scratchDir('t12-load-');
  loads += 1;
  const file = path.join(dir, `module-${loads}.cjs`);
  writeFileSync(file, code);
  return createRequire(file)(file);
}

/** A fresh copy of the module of a bundle: the containers of the pilot are module-level, one pilot owns them. */
export function loadPilotBundle(code) {
  const dir = scratchDir('t12-pilot-load-');
  loads += 1;
  const file = path.join(dir, `pilot-${loads}.cjs`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, code);
  const loaded = createRequire(file)(file);
  if (typeof loaded !== 'object' || loaded === null || typeof loaded.start !== 'function') {
    throw new Error('the pilot bundle exports no start');
  }
  return loaded;
}

export function disposePilotBuilds() {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  scratch.length = 0;
}

/** One request on a connection of `agent`. `done` never rejects: a reset is an Error value. */
export function call(agent, port, headers) {
  const request = httpRequest({ host: '127.0.0.1', port, headers, agent });
  const done = new Promise((resolve) => {
    request.once('error', (error) => resolve(error));
    request.once('response', (response) => {
      response.resume();
      response.once('end', () => resolve({ status: response.statusCode ?? 0 }));
      response.once('error', (error) => resolve(error));
      response.once('aborted', () => resolve(new Error('response aborted')));
    });
  });
  request.end();
  // A reset, not a close: a thousand clients that hang up with a FIN each keep a port in TIME_WAIT for a minute.
  return { done, abort: () => (request.socket === null ? request.destroy() : request.socket.resetAndDestroy()) };
}

// What a cycle of the soak does, in turn. Two ways to fail, one way to leave early, one resource that arrives late.
const SOAK_SCENARIOS = ['ok', 'business-error', 'hold-honour', 'late-resource', 'ok', 'init-fail', 'hold-honour', 'late-resource'];

/** The scenario of cycle `index`. */
export function soakScenario(index) {
  return SOAK_SCENARIOS[index % SOAK_SCENARIOS.length];
}

/**
 * Create, initialize and destroy `cycles` request scopes through a real server, in waves of `wave` concurrent requests,
 * alternating success, failure, abort and late resources, then drain the server. Returns the counts the pilot kept.
 * The pilot must be loaded from a build with `observation: true` for `activeScopes` to be a number.
 * `onWave(done)` runs between waves: the bench takes its memory samples there.
 */
export async function runSoak(entry, { cycles, wave = 50, onWave = () => {} }) {
  let reported = 0;
  const pilot = await entry.start({
    report: () => {
      reported += 1;
    },
    observation: { publish: () => {} },
    record: false,
  });
  const { probe, holds } = pilot.ports;
  const agent = new Agent({ keepAlive: true, maxSockets: wave });
  let skipped = 0;
  const cycle = async (index) => {
    const id = `s${index}`;
    const scenario = soakScenario(index);
    const sent = call(agent, pilot.port, { 'x-request-id': id, 'x-tenant': `t${index % 5}`, 'x-scenario': scenario });
    if (scenario === 'hold-honour' || scenario === 'late-resource') {
      // A request that ended without ever blocking was not served as it should: it is counted, not waited for.
      const blocked = await Promise.race([holds.whenWaiting(`init:${id}`).then(() => true), sent.done.then(() => false)]);
      if (!blocked) {
        skipped += 1;
        return;
      }
      const aborted = probe.waitFor(`aborted:${id}`);
      sent.abort();
      await aborted;
      // A late resource is built after the abort: the scope closes only once it has been, and the test lets it arrive.
      if (scenario === 'late-resource') holds.release(`init:${id}`);
    }
    await sent.done;
  };
  let done = 0;
  try {
    while (done < cycles) {
      const size = Math.min(wave, cycles - done);
      await Promise.all(Array.from({ length: size }, (_, offset) => cycle(done + offset)));
      await pilot.idle();
      done += size;
      onWave(done);
    }
  } finally {
    agent.destroy();
  }
  const drained = await pilot.drain({ deadline: new AbortController().signal });
  const report = {
    cycles: done,
    ownedBuilt: probe.get('txBuilt'),
    ownedDisposed: probe.get('txDisposed'),
    borrowedBuilt: probe.get('borrowedBuilt'),
    borrowedDisposed: probe.get('borrowedDisposed'),
    txLate: probe.get('txLate'),
    activeScopes: pilot.activeScopes(),
    listeners: pilot.listeners(),
    inFlight: pilot.inFlight(),
    skipped,
    reported,
    drained,
  };
  await pilot.shutdown({ deadline: new AbortController().signal });
  return report;
}

/** What `runSoak` must report for `cycles` cycles, from the list of scenarios alone. */
export function expectedSoak(cycles) {
  const counts = { built: 0, late: 0, reported: 0 };
  for (let index = 0; index < cycles; index += 1) {
    const scenario = soakScenario(index);
    if (scenario === 'ok' || scenario === 'business-error' || scenario === 'late-resource') counts.built += 1;
    if (scenario === 'late-resource') counts.late += 1;
    if (scenario !== 'ok') counts.reported += 1;
  }
  return {
    cycles,
    ownedBuilt: counts.built,
    ownedDisposed: counts.built,
    borrowedBuilt: cycles,
    borrowedDisposed: 0,
    txLate: counts.late,
    activeScopes: 0,
    listeners: 0,
    inFlight: 0,
    skipped: 0,
    reported: counts.reported,
    drained: { completed: true, pending: 0 },
  };
}

const SCRIPT_REPLY_KEYS = ['replies', 'reported', 'drained', 'listeners', 'resources'];

/** Throws unless the container and the hand assembly gave the same replies, errors and resource counts. */
export function verifyVariantResults(di, manual) {
  for (const key of SCRIPT_REPLY_KEYS) {
    if (JSON.stringify(di?.[key]) !== JSON.stringify(manual?.[key])) {
      throw new Error(`the pilot variants differ on ${key}: ${JSON.stringify(di?.[key])} against ${JSON.stringify(manual?.[key])}`);
    }
  }
}

/** The p-th percentile (0 to 1) of per-request samples: the nearest rank in the sorted samples, never a mean of batches. */
export function percentile(samples, p) {
  if (samples.length === 0) throw new Error('no samples');
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[rank - 1];
}

export function latencySummary(samples) {
  return { count: samples.length, p50: percentile(samples, 0.5), p95: percentile(samples, 0.95), p99: percentile(samples, 0.99) };
}

/**
 * Checks every variant with `verify(name, variant)` first, and samples them only if all of them passed. `variants` is a
 * list of `{ name, ... }`; `verify` throws to refuse; `sample(variant)` answers its measures.
 */
export async function measureVariants(variants, { verify, sample }) {
  for (const variant of variants) await verify(variant);
  const results = [];
  for (const variant of variants) results.push({ name: variant.name, ...(await sample(variant)) });
  return results;
}
