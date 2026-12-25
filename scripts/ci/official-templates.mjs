#!/usr/bin/env node
// scripts/ci/official-templates.mjs
// `pnpm templates:check pinned|latest`, after `pnpm build` and `pnpm exec playwright install chromium`. Needs the network.
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { latestTemplate, pinnedTemplate, placeProducts, runTemplates, TEMPLATES } from './lib/official-templates.mjs';

const mode = process.argv[2];
if (mode !== 'pinned' && mode !== 'latest') {
  console.error('usage: pnpm templates:check pinned|latest');
  process.exit(2);
}

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Outside the repository: a project must not resolve a dependency from the node_modules of the workspace.
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-official-templates-')));
try {
  const archives = path.join(scratch, 'packed');
  mkdirSync(archives);
  placeProducts(archives, repo, process.env.NEOSYRINGE_CANDIDATE);
  const context = {
    repo, pinnedDir: path.join(repo, 'tests/templates/pinned'), work: path.join(scratch, 'work'), archives,
    browser: () => chromium.launch(),
  };
  const template = mode === 'pinned' ? pinnedTemplate : latestTemplate;
  process.exitCode = await runTemplates(TEMPLATES.map((spec) => template(spec, context)));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
