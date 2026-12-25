// What `npm ci` of a pinned project installs under @djodjonx is the archive packed from this checkout (the packages
// must be built: `pnpm build`). Third parties come from the registry: it needs the network.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import { archiveName, installPinned, placeProducts, TEMPLATES } from '../../scripts/ci/lib/official-templates.mjs';
import { extractTarball } from '../../scripts/ci/lib/tarball-proof.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-templates-')));

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** Every `node_modules/@djodjonx/<name>` folder under `dir`, nested ones included. */
function installedProducts(dir: string): { name: string; folder: string }[] {
  const found: { name: string; folder: string }[] = [];
  const modules = path.join(dir, 'node_modules');
  if (!existsSync(modules)) return found;
  for (const entry of readdirSync(modules, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const folders = entry.name.startsWith('@')
      ? readdirSync(path.join(modules, entry.name)).map((name) => ({ name: `${entry.name}/${name}`, folder: path.join(modules, entry.name, name) }))
      : [{ name: entry.name, folder: path.join(modules, entry.name) }];
    for (const installed of folders) {
      if (installed.name.startsWith('@djodjonx/')) found.push(installed);
      found.push(...installedProducts(installed.folder));
    }
  }
  return found;
}

describe('pinned templates', () => {
  it('installed products are the packed ones', { timeout: 10 * 60 * 1000 }, async () => {
    expect(TEMPLATES.map((spec) => spec.name)).toEqual(['vanilla-ts', 'react-ts', 'vue-ts', 'nest']);
    const archives = path.join(scratch, 'archives');
    mkdirSync(archives);
    placeProducts(archives, root, process.env.NEOSYRINGE_CANDIDATE);
    const context = { repo: root, pinnedDir: path.join(root, 'tests/templates/pinned'), work: path.join(scratch, 'work'), archives, browser: () => chromium.launch() };
    for (const spec of TEMPLATES) {
      const dir = await installPinned(spec, context);
      const installed = installedProducts(dir);
      expect(installed.map(({ name }) => name), spec.name).toContain('@djodjonx/neosyringe-core');
      for (const { name, folder } of installed) {
        const unpacked = extractTarball(path.join(archives, archiveName(name)), path.join(scratch, 'extracted', spec.name, name.replace('/', '__')));
        const files = readdirSync(unpacked, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
        expect(files.length, name).toBeGreaterThan(1);
        for (const file of files) {
          const relative = path.relative(unpacked, path.join(file.parentPath, file.name));
          const target = path.join(folder, relative);
          expect(existsSync(target), `${spec.name}: ${name}/${relative} is missing`).toBe(true);
          expect(readFileSync(target).equals(readFileSync(path.join(unpacked, relative))), `${spec.name}: ${name}/${relative} differs from the archive`).toBe(true);
        }
      }
    }
  });
});
