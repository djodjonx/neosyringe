// scripts/ci/lib/official-templates.mjs
// The official starter templates on the archives packed from this checkout. `pinned`: the committed projects of
// tests/templates/pinned, third parties from their lockfiles. `latest`: what the newest generators write today, with the
// same additions. A Vite project is opened in its dev server, tested, built and opened again; the Nest project is built,
// started and asked one request.
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { placeArchives } from '../../../tests/ci/helpers/archives.ts';
import { checkPage } from './page-check.mjs';

export const TEMPLATES = [
  { name: 'vanilla-ts', kind: 'vite', generator: 'create-vite', entry: 'src/main.ts' },
  { name: 'react-ts', kind: 'vite', generator: 'create-vite', entry: 'src/main.tsx', project: 'tsconfig.app.json' },
  { name: 'vue-ts', kind: 'vite', generator: 'create-vite', entry: 'src/main.ts', project: 'tsconfig.app.json' },
  { name: 'nest', kind: 'nest', generator: '@nestjs/cli' },
];

/** What `src/neosyringe/show.ts` writes in the page: a name that went through the resolved service and the zod schema. */
const PAGE = { selector: '#neosyringe', expected: 'Resolved from the container: John Doe', timeout: 30_000 };
const PRODUCT = /(?:^|\/)node_modules\/(@djodjonx\/[^/]+)$/;
const RECIPE = 'docs/recipes/nestjs.md';
const LOCKED_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];
const SKIPPED = new Set(['node_modules', 'dist']);
const COMMAND_MINUTES = 10 * 60 * 1000;

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** `@scope/name` -> `scope-name.tgz`: no version, so a release changes no committed file. */
export function archiveName(name) {
  return `${name.replace('@', '').replace('/', '-')}.tgz`;
}

function productFolders(repo) {
  return readdirSync(path.join(repo, 'packages'))
    .filter((folder) => existsSync(path.join(repo, 'packages', folder, 'package.json')))
    .map((folder) => ({ folder, manifest: readJson(path.join(repo, 'packages', folder, 'package.json')) }))
    .filter(({ manifest }) => manifest.private !== true);
}

export function productManifests(repo) {
  return Object.fromEntries(productFolders(repo).map(({ manifest }) => [manifest.name, manifest]));
}

/** The archive of each product of the checkout in `dest`, under its stable name. */
export function placeProducts(dest, repo, candidate) {
  const products = productFolders(repo);
  const packed = mkdtempSync(path.join(dest, '.packed-'));
  placeArchives(packed, candidate, repo, products.map(({ folder }) => folder));
  for (const { manifest } of products) {
    const pnpmName = archiveName(manifest.name).replace(/\.tgz$/, `-${manifest.version}.tgz`);
    renameSync(path.join(packed, pnpmName), path.join(dest, archiveName(manifest.name)));
  }
  rmSync(packed, { recursive: true, force: true });
}

/**
 * What the product entries of a lockfile no longer say of the checkout. `npm ci` accepts such a lockfile and leaves a new
 * dependency out. A product is compared by name only (its version moves with each release), a third party by name and range.
 */
export function staleProducts(lock, manifests) {
  const problems = [];
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    const name = PRODUCT.exec(key)?.[1];
    if (name === undefined) continue;
    const manifest = manifests[name];
    if (manifest === undefined) {
      problems.push(`${name}: not a package of the checkout`);
      continue;
    }
    for (const field of LOCKED_FIELDS) {
      const locked = entry[field] ?? {};
      const wanted = manifest[field] ?? {};
      const found = [
        ...Object.keys(locked).filter((dep) => !(dep in wanted)).map((dep) => `${dep} is only in the lockfile`),
        ...Object.keys(wanted).filter((dep) => !(dep in locked)).map((dep) => `${dep} is missing from the lockfile`),
        ...Object.keys(wanted)
          .filter((dep) => dep in locked && !dep.startsWith('@djodjonx/') && locked[dep] !== wanted[dep])
          .map((dep) => `${dep} is ${locked[dep]} in the lockfile and ${wanted[dep]} in the checkout`),
      ];
      if (found.length > 0) problems.push(`${name}: ${field} differ from the package.json of the checkout: ${found.join(', ')}`);
    }
  }
  return problems;
}

/** The environment of a child, without what `pnpm run` adds for its own npm. */
function childEnv(extra) {
  const own = Object.entries(process.env).filter(([key]) => !/^(npm_|INIT_CWD$)/i.test(key));
  return { ...Object.fromEntries(own), ...extra };
}

/** Its own process group: a stop reaches the grandchildren of `npm run` too. */
function start(command, args, cwd, env) {
  const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const run = { child, output: '', status: undefined };
  const collect = (chunk) => (run.output = `${run.output}${chunk}`.slice(-8000));
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  run.closed = new Promise((resolve) => {
    child.on('error', (error) => {
      collect(error.message);
      resolve((run.status = 'not started'));
    });
    child.on('close', (code, signal) => resolve((run.status = code ?? signal)));
  });
  return run;
}

function signalGroup(child, signal) {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group is already gone.
  }
}

async function stop(run) {
  signalGroup(run.child, 'SIGTERM');
  const forced = setTimeout(() => signalGroup(run.child, 'SIGKILL'), 5000);
  await run.closed;
  clearTimeout(forced);
  signalGroup(run.child, 'SIGKILL');
}

/** Runs the command to its end; its output, or an error with it. */
async function command(name, args, cwd, context) {
  const run = start(name, args, cwd, childEnv(context.env));
  const late = setTimeout(() => signalGroup(run.child, 'SIGKILL'), COMMAND_MINUTES);
  const status = await run.closed;
  clearTimeout(late);
  if (status !== 0) throw new Error(`${name} ${args.join(' ')} exited ${String(status)}\n${run.output}`);
  return run.output;
}

const npm = (dir, args, context) => command('npm', args, dir, context);

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** Starts a server, waits for it to answer `url`, runs `use`, and stops its process group. */
async function withServer({ name, args, cwd, env, url }, use) {
  const run = start(name, args, cwd, env);
  try {
    const deadline = Date.now() + 60_000;
    let answered = false;
    while (!answered) {
      if (run.status !== undefined) throw new Error(`${name} ${args.join(' ')} stopped (${String(run.status)}) before it answered ${url}`);
      if (Date.now() > deadline) throw new Error(`no answer from ${url}`);
      answered = await fetch(url, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
      if (!answered) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await use();
  } catch (error) {
    throw new Error(`${error.message}\n--- server output ---\n${run.output}`, { cause: error });
  } finally {
    await stop(run);
  }
}

/** Dev server, Vitest test, build, built app. */
async function verifyVite(dir, context) {
  const browser = await context.browser();
  const open = async (script, label) => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}/`;
    const args = ['run', script, '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'];
    await withServer({ name: 'npm', args, cwd: dir, env: childEnv(context.env), url }, async () => {
      const failures = await checkPage(browser, url, PAGE);
      if (failures.length > 0) throw new Error(`${label}:\n${failures.map(({ kind, text }) => `${kind}: ${text}`).join('\n')}`);
    });
  };
  try {
    await open('dev', 'dev server');
    await npm(dir, ['test'], context);
    await npm(dir, ['run', 'build'], context);
    await open('preview', 'built app');
  } finally {
    await browser.close();
  }
}

/** Build, start, one request answered by the repository the container wires into the service. */
async function verifyNest(dir, context) {
  await npm(dir, ['run', 'build'], context);
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/cats`;
  await withServer({ name: 'node', args: ['dist/main'], cwd: dir, env: childEnv({ ...context.env, PORT: String(port) }), url }, async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const body = await response.text();
    if (response.status !== 200 || !body.startsWith('[')) throw new Error(`GET /cats answered ${response.status}: ${body}`);
  });
}

const verify = (spec, dir, context) => (spec.kind === 'vite' ? verifyVite(dir, context) : verifyNest(dir, context));

function attempt(read) {
  try {
    const value = read();
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The installed version, else the one of the lockfile, else the range of package.json, else `unknown`. */
function versionOf(dir, name) {
  return attempt(() => readJson(path.join(dir, 'node_modules', name, 'package.json')).version)
    ?? attempt(() => readJson(path.join(dir, 'package-lock.json')).packages[`node_modules/${name}`].version)
    ?? attempt(() => {
      const manifest = readJson(path.join(dir, 'package.json'));
      return manifest.dependencies?.[name] ?? manifest.devDependencies?.[name];
    })
    ?? 'unknown';
}

function versionsLine(spec, generator, dir) {
  const tools = spec.kind === 'vite'
    ? `TypeScript ${versionOf(dir, 'typescript')}, Vite ${versionOf(dir, 'vite')}`
    : `CLI ${versionOf(dir, '@nestjs/cli')}, TypeScript ${versionOf(dir, 'typescript')}`;
  return `${spec.name}: template ${generator}, ${tools}`;
}

/** The archives beside the projects: their package.json names them as `file:../archives/<name>.tgz`. */
function shareArchives(context) {
  mkdirSync(context.work, { recursive: true });
  cpSync(context.archives, path.join(context.work, 'archives'), { recursive: true });
}

export async function installPinned(spec, context) {
  const dir = path.join(context.work, spec.name);
  shareArchives(context);
  rmSync(dir, { recursive: true, force: true });
  cpSync(path.join(context.pinnedDir, spec.name), dir, { recursive: true, filter: (source) => !SKIPPED.has(path.basename(source)) });
  const problems = staleProducts(readJson(path.join(dir, 'package-lock.json')), productManifests(context.repo));
  if (problems.length > 0) throw new Error(problems.join('\n'));
  await npm(dir, ['ci', '--no-audit', '--no-fund'], context);
  return dir;
}

export function pinnedTemplate(spec, context) {
  return {
    name: spec.name,
    versions: () => {
      const generator = attempt(() => readJson(path.join(context.pinnedDir, 'versions.json'))[spec.name]) ?? `${spec.generator}@unknown`;
      return versionsLine(spec, generator, path.join(context.work, spec.name));
    },
    run: async () => verify(spec, await installPinned(spec, context), context),
  };
}

/**
 * What a Vite project gets beyond its generator: the quick start, the zod file, the page value and the test of
 * `src/neosyringe`, the import of the page value, the plugin in the Vite config, and their dependencies. The pinned
 * project is the source of each, so both modes add the same.
 */
function addToViteProject(spec, dir, pinned) {
  cpSync(path.join(pinned, 'src/neosyringe'), path.join(dir, 'src/neosyringe'), { recursive: true });
  const entry = path.join(dir, spec.entry);
  if (!existsSync(entry)) throw new Error(`the template has no ${spec.entry}`);
  appendFileSync(entry, "import './neosyringe/show';\n");

  const config = path.join(dir, 'vite.config.ts');
  if (!existsSync(config)) cpSync(path.join(pinned, 'vite.config.ts'), config);
  else {
    const source = readFileSync(config, 'utf8');
    if (!source.includes('plugins: [')) throw new Error('vite.config.ts of the template has no `plugins: [`');
    const options = spec.project === undefined ? '' : `{ project: '${spec.project}' }`;
    writeFileSync(config, `import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin'\n${source.replace('plugins: [', `plugins: [neoSyringePlugin.vite(${options}), `)}`);
  }

  const manifest = readJson(path.join(dir, 'package.json'));
  const added = readJson(path.join(pinned, 'package.json'));
  for (const [field, names] of [['dependencies', ['@djodjonx/neosyringe', 'zod']], ['devDependencies', ['@djodjonx/neosyringe-plugin', 'vitest']]]) {
    manifest[field] = { ...manifest[field], ...Object.fromEntries(names.map((name) => [name, added[field][name]])) };
  }
  manifest.scripts = { ...manifest.scripts, test: added.scripts.test };
  manifest.overrides = added.overrides;
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** The files the recipe includes, and the commands of its shell blocks up to the start one, on TypeScript 6. */
function readRecipe(repo) {
  const page = readFileSync(path.join(repo, RECIPE), 'utf8');
  const files = [...page.matchAll(/^<<<\s+@\/\.\.\/examples\/nestjs\/([^\s#{]+)/gm)].map((match) => match[1]);
  const commands = [...page.matchAll(/^```(?:bash|sh|shell)\n([\s\S]*?)^```/gm)]
    .flatMap((match) => match[1].split('\n'))
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#') && !line.startsWith('node ') && !/\bts-patch@3\b/.test(line));
  return { files, commands };
}

/** The recipe page followed on a project `nest new` wrote: its files, its commands, each product as its archive. */
async function followRecipe(dir, context) {
  const { files, commands } = readRecipe(context.repo);
  for (const file of files) cpSync(path.join(context.repo, 'examples/nestjs', file), path.join(dir, file), { recursive: true });
  const archive = (name) => `file:../archives/${archiveName(name)}`;
  // A package the page installs by name gets its archive on the command line: npm refuses an override of the same name.
  const named = new Set(commands.join(' ').match(/@djodjonx\/[\w-]+/g));
  const manifest = readJson(path.join(dir, 'package.json'));
  manifest.overrides = Object.fromEntries(
    Object.keys(productManifests(context.repo)).filter((name) => !named.has(name)).map((name) => [name, archive(name)]),
  );
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await npm(dir, ['install', '--no-audit', '--no-fund'], context);
  for (const line of commands) {
    const resolved = line.startsWith('npm install ') ? line.replace(/@djodjonx\/[\w-]+(?=\s|$)/g, archive) : line;
    await command('sh', ['-c', resolved], dir, context);
  }
}

async function generate(spec, version, context) {
  const exec = (bin, args) => command('npm', ['exec', '--yes', `--package=${spec.generator}@${version}`, '--', bin, ...args], context.work, context);
  if (spec.kind === 'vite') await exec('create-vite', [spec.name, '--template', spec.name, '--no-interactive']);
  else await exec('nest', ['new', spec.name, '--skip-git', '--skip-install', '--package-manager', 'npm']);
}

export function latestTemplate(spec, context) {
  const dir = path.join(context.work, spec.name);
  let version = 'unknown';
  return {
    name: spec.name,
    versions: () => versionsLine(spec, `${spec.generator}@${version}`, dir),
    run: async () => {
      shareArchives(context);
      version = (await command('npm', ['view', `${spec.generator}@latest`, 'version'], context.work, context)).trim().split('\n').at(-1);
      await generate(spec, version, context);
      if (spec.kind === 'vite') {
        addToViteProject(spec, dir, path.join(context.pinnedDir, spec.name));
        await npm(dir, ['install', '--no-audit', '--no-fund'], context);
      } else await followRecipe(dir, context);
      await verify(spec, dir, context);
    },
  };
}

export async function runTemplates(templates, { log = console.log } = {}) {
  const failed = [];
  for (const template of templates) {
    let failure;
    try {
      await template.run();
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    log(template.versions());
    if (failure === undefined) log(`${template.name}: passed`);
    else {
      log(`${template.name}: FAILED\n${failure}`);
      failed.push(template.name);
    }
  }
  if (failed.length > 0) log(`Failed templates: ${failed.join(', ')}`);
  return failed.length === 0 ? 0 : 1;
}
