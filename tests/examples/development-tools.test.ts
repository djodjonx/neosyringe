import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { placeArchives } from '../ci/helpers/archives';
import { execute, start, type Command, type Ran } from '../ci/helpers/npm-registry';

// Follows docs/guide/setup/development.md: the configs of examples/setup/{tsup,next}/ beside the quick start, in one project
// that installed the archives packed from this checkout, then the commands of the page. The tools the page does not support
// run on the same project and must fail with the text the page quotes.
// It needs the network and the built packages (`pnpm build`): it runs as `pnpm test:examples`.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINUTES = 10 * 60 * 1000;
const CONFIGS = ['examples/setup/tsup/tsup.config.ts', 'examples/setup/next/next.config.ts'];
/** The versions the page was measured with. */
const DEPENDENCIES = { '@djodjonx/neosyringe': '*', next: '16.5.3', react: '19.3.1', 'react-dom': '19.3.1' };
const DEV_DEPENDENCIES = {
  '@djodjonx/neosyringe-plugin': '*',
  '@types/node': '22.20.8',
  '@types/react': '19.3.4',
  'ts-node': '10.9.2',
  tsup: '9.0.0',
  tsx: '4.23.16',
  typescript: '6.0.3',
};

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-development-')));
const project = path.join(scratch, 'app');

/** The environment of a reader's shell: no binary of this repository on PATH, nothing the running Vitest set. */
function readerEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: (process.env.PATH ?? '').split(path.delimiter).filter((entry) => !entry.startsWith(`${root}${path.sep}`)).join(path.delimiter),
    NO_COLOR: '1',
    NEXT_TELEMETRY_DISABLED: '1',
  };
  for (const name of ['NODE_ENV', 'NODE_PATH', 'NODE_OPTIONS', 'TEST', 'VITEST', 'VITEST_MODE', 'VITEST_POOL_ID', 'VITEST_WORKER_ID', 'FORCE_COLOR']) delete env[name];
  return env;
}

const shell = (line: string, cwd = project): Command => ({ command: 'sh', args: ['-c', line], cwd, env: readerEnv() });
const said = (ran: Ran): string => `exit ${String(ran.status)}\n${ran.stdout.slice(-4000)}\n${ran.stderr.slice(-4000)}`;

function read(file: string): string {
  return existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : '';
}

const page = (): string => read('docs/guide/setup/development.md');

/** The line of a `bash` block of the page that holds `part`. */
function commandOfPage(part: string): string {
  const lines = [...page().matchAll(/^```bash\n([\s\S]*?)^```$/gm)].flatMap((match) => (match[1] ?? '').split('\n'));
  const found = lines.find((line) => line.includes(part));
  expect(found, `the development page gives ${part}`).toBeDefined();
  return found ?? '';
}

/** The missing plugin error, as the page quotes it. */
function quotedByPage(): string {
  const quoted = /^```text\n(NeoSyringe: .*)\n```$/m.exec(page())?.[1];
  expect(quoted, 'the development page quotes the error').toBeDefined();
  return quoted ?? '';
}

function write(file: string, text: string): void {
  const target = path.join(project, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
}

/** One archive per public package of the checkout, by package name. */
function archivesOfCommit(): Record<string, string> {
  const dir = path.join(scratch, 'archives');
  mkdirSync(dir, { recursive: true });
  const manifests = readdirSync(path.join(root, 'packages')).flatMap((folder) => {
    const file = path.join(root, 'packages', folder, 'package.json');
    if (!existsSync(file)) return [];
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as { name: string; version: string; private?: boolean };
    return manifest.private === true ? [] : [{ folder, ...manifest }];
  });
  placeArchives(dir, process.env.NEOSYRINGE_CANDIDATE, root, manifests.map(({ folder }) => folder));
  return Object.fromEntries(manifests.map(({ name, version }) => [name, path.join(dir, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`)]));
}

const LAYOUT = `export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
`;
const PAGE_TSX = `import { container } from '../container.ts';
import { UserService } from '../services/user.service.ts';

export default function Page() {
  const user = container.resolve(UserService).createUser('John Doe');
  return <main>{\`created \${user.name}\`}</main>;
}
`;

/** The stylesheets of the Next build, as one text. */
function builtCss(): string {
  const dir = path.join(project, '.next/static');
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.css'))
    .map((file) => readFileSync(path.join(dir, file), 'utf8'))
    .join('\n');
}

let installed = false;

/** The quick start with the configs of the page, installed once for the file. */
async function install(): Promise<void> {
  for (const config of CONFIGS) expect(existsSync(path.join(root, config)), `${config} exists`).toBe(true);
  if (installed) return;
  mkdirSync(project, { recursive: true });
  const packed = archivesOfCommit();
  const local = (dependencies: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(dependencies).map(([name, version]) => [name, packed[name] ? `file:${packed[name]}` : version]));
  // Overrides: the @djodjonx/* packages the manifest does not name must come from the archives too, not from the registry.
  const overrides = Object.fromEntries(Object.entries(packed).map(([name, file]) => [name, `file:${file}`]));
  write('package.json', JSON.stringify({ private: true, type: 'module', dependencies: local(DEPENDENCIES), devDependencies: local(DEV_DEPENDENCIES), pnpm: { overrides } }));

  cpSync(path.join(root, 'examples/setup/deno/src'), path.join(project, 'src'), { recursive: true });
  for (const config of CONFIGS) cpSync(path.join(root, config), path.join(project, path.basename(config)));
  write('src/app/layout.tsx', LAYOUT);
  write('src/app/page.tsx', PAGE_TSX);
  const compilerOptions = {
    target: 'ES2022', lib: ['dom', 'dom.iterable', 'es2022'], module: 'esnext', moduleResolution: 'bundler', jsx: 'react-jsx',
    allowImportingTsExtensions: true, noEmit: true, strict: true, skipLibCheck: true, esModuleInterop: true, isolatedModules: true,
  };
  write('tsconfig.json', JSON.stringify({ compilerOptions, include: ['next-env.d.ts', 'src/**/*.ts', 'src/**/*.tsx'], exclude: ['node_modules'] }));

  // ts-node runs a CommonJS project: the quick start with no extension, in a folder of its own.
  cpSync(path.join(root, 'examples/getting-started'), path.join(project, 'commonjs/src'), { recursive: true });
  write('commonjs/package.json', JSON.stringify({ type: 'commonjs' }));
  write('commonjs/tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'commonjs', moduleResolution: 'bundler', strict: true, skipLibCheck: true, rootDir: 'src' }, include: ['src'] }));

  const ran = await execute(shell('pnpm install'));
  expect(ran.status, said(ran)).toBe(0);
  installed = true;
}

/** The command of the page that builds with Next.js, or starts its server, run from a project with no build left. */
async function cleanNext(): Promise<void> {
  await install();
  rmSync(path.join(project, '.next'), { recursive: true, force: true });
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') throw new Error('no port');
  return address.port;
}

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('the tools of the development page', () => {
  it('the Next config of the page builds and the HTML holds the user', { timeout: MINUTES }, async () => {
    await cleanNext();

    const ran = await execute(shell(commandOfPage('next build')));

    expect(ran.status, said(ran)).toBe(0);
    expect(readFileSync(path.join(project, '.next/server/app/index.html'), 'utf8')).toContain('created John Doe');
  });

  it('next dev with the config of the page answers with the user', { timeout: MINUTES }, async () => {
    await cleanNext();
    const command = commandOfPage('next dev');
    const port = await freePort();
    const server = start(shell(`${command} --port ${port}`));
    try {
      await server.printed('Ready');

      const answer = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(120_000) });

      const html = await answer.text();
      expect(answer.status, `${html.slice(-2000)}\n${server.output()}`).toBe(200);
      expect(html).toContain('created John Doe');
    } finally {
      await server.stop();
    }
  });

  it('the tsup config of the page builds and prints the user', { timeout: MINUTES }, async () => {
    await install();

    const built = await execute(shell(commandOfPage('npx tsup')));
    expect(built.status, said(built)).toBe(0);
    const ran = await execute(shell(commandOfPage('node dist/')));

    expect(ran.status, said(ran)).toBe(0);
    expect(ran.stdout).toContain('[LOG] Creating user: John Doe');
    expect(ran.stdout).toContain("name: 'John Doe'");
  });

  it('tsx, ts-node and Turbopack fail with the error of the page', { timeout: MINUTES }, async () => {
    const quoted = quotedByPage();
    await cleanNext();
    const runs: ReadonlyArray<readonly [string, Command]> = [
      ['tsx', shell('npx tsx src/main.ts')],
      ['ts-node', shell('npx ts-node src/main.ts', path.join(project, 'commonjs'))],
      ['Turbopack', shell('npx next build --turbopack')],
    ];

    for (const [tool, command] of runs) {
      const ran = await execute(command);

      expect(ran.status, `${tool}\n${said(ran)}`).not.toBe(0);
      expect(`${ran.stdout}\n${ran.stderr}`, tool).toContain(quoted);
      expect(ran.stdout, tool).not.toContain('[LOG] Creating user');
    }
  });

  // A Tailwind starter of `create-next-app`: its stylesheet and a utility class. The package and the PostCSS config are
  // those the page gives, nothing else.
  it('the Next build of a Tailwind starter writes its utility classes', { timeout: MINUTES }, async () => {
    await cleanNext();
    const section = page().split('\n## Next.js with webpack\n')[1]?.split('\n## ')[0] ?? '';
    const packages = [...section.matchAll(/^npm install -D (.+)$/gm)].flatMap((match) => (match[1] ?? '').split(' '));
    const includes = [...section.matchAll(/^<<< @\/\.\.\/(\S+)$/gm)].map((match) => match[1] ?? '');
    write('src/app/globals.css', '@import "tailwindcss";\n');
    write('src/app/layout.tsx', `import './globals.css';\n\n${LAYOUT}`);
    write('src/app/page.tsx', PAGE_TSX.replace('<main>', '<main className="flex">'));
    try {
      const added = await execute(shell(`pnpm add -D ${['tailwindcss', ...packages].map((name) => `${name}@4.3.3`).join(' ')}`));
      expect(added.status, said(added)).toBe(0);
      for (const file of includes) cpSync(path.join(root, file), path.join(project, path.basename(file)));

      const ran = await execute(shell(commandOfPage('next build')));

      expect(ran.status, said(ran)).toBe(0);
      const css = builtCss();
      expect(css, 'a utility class of the page').toMatch(/\.flex\s*\{\s*display:\s*flex/);
      expect(css).not.toContain('@tailwind');
    } finally {
      write('src/app/layout.tsx', LAYOUT);
      write('src/app/page.tsx', PAGE_TSX);
      for (const file of ['src/app/globals.css', 'postcss.config.mjs']) rmSync(path.join(project, file), { force: true });
    }
  });
});
