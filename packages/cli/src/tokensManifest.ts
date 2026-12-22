import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collectTokenEntries } from '@djodjonx/neosyringe-core/analyzer';
import { diskFiles, installedCompiler, selectBinding, type CompilerBinding, type ProgramView, type ViewHooks } from '@djodjonx/neosyringe-core/context';
import { writeTokensManifest } from '@djodjonx/neosyringe-core/generator';

export interface TokensManifestRequest {
  tokensManifest: string | undefined;
  contractVersion?: string | undefined;
  project?: string | undefined;
  cwd: string;
  /** Reuse the caller's view: this call opens none and closes none. Absent means a view is opened here and closed here. */
  program?: ProgramView;
  /** Given the binding this call reads with, before anything can throw with it: the caller waits for its compiler processes. */
  onBinding?: (binding: CompilerBinding) => void;
}

function packageRootOf(start: string): string {
  let dir = start;
  while (true) {
    if (diskFiles.exists(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
}

/**
 * `--tokens-manifest` writes protocol v1.
 * `--contract-version` is required and is not the package version.
 * `hooks.viewOpened` is called with the view this call opened, inside the `try` whose `finally` closes it.
 */
export function emitTokensManifest(request: TokensManifestRequest, hooks?: ViewHooks): string {
  if (request.tokensManifest === undefined || request.tokensManifest === '' || request.tokensManifest.startsWith('--')) {
    throw new Error('--tokens-manifest <file> is required');
  }
  if (!request.contractVersion) {
    throw new Error('NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version');
  }
  const compiler = installedCompiler(import.meta.url);
  const selected = selectBinding({ version: compiler.version, module: compiler });
  if ('unsupported' in selected) throw new Error(selected.unsupported);
  const { binding } = selected;
  request.onBinding?.(binding);
  const resolved = binding.resolveProject({ cwd: request.cwd, project: request.project, hint: 'Use --project <path>.' });
  if (resolved.parseErrors.length > 0) {
    throw new Error(resolved.parseErrors.map((error) => error.text).join('\n'));
  }
  const view = request.program ?? binding.openView(resolved);
  const opened = request.program === undefined ? view : undefined;
  try {
    if (opened !== undefined) hooks?.viewOpened(opened);
    const packageRoot = packageRootOf(resolved.root);
    const manifest = writeTokensManifest({
      entries: collectTokenEntries(view, packageRoot, resolved.root, binding.parseFile),
      packageRoot,
      contractVersion: request.contractVersion,
    });
    const outFile = path.resolve(request.cwd, request.tokensManifest);
    mkdirSync(path.dirname(outFile), { recursive: true });
    writeFileSync(outFile, `${JSON.stringify(manifest, null, 2)}\n`);
    return outFile;
  } finally {
    opened?.close();
    // The binding was selected here: it ends the compiler process and the `.d.ts` files its parse kept.
    binding.close?.();
  }
}
