import { createRequire } from 'node:module';
import * as path from 'node:path';
import { selectBinding, type SelectedBinding } from '@djodjonx/neosyringe-core/context';

type Installed = NonNullable<Parameters<typeof selectBinding>[0]>;

/** The binding an analysis reads with, and the lines the output channel shows for it. */
export interface CompilerChoice {
  selected: SelectedBinding;
  /** `compiler: <binding id> <version>`, then `why: ...` when the shipped compiler stands in for the workspace one. */
  lines: string[];
}

/**
 * The TypeScript of the workspace folder, resolved from its `package.json` as Node would for a file there, with the modules of
 * TypeScript 7.1 read from the same folder. The bundled worker has no `import.meta.url` that names it: `native` says where they are.
 */
function workspaceTypeScript(workspaceRoot: string): Installed | undefined {
  const load = createRequire(path.join(workspaceRoot, 'package.json'));
  let compiler: unknown;
  try {
    compiler = load('typescript');
  } catch {
    return undefined;
  }
  const version = typeof compiler === 'object' && compiler !== null ? Reflect.get(compiler, 'version') : undefined;
  if (typeof version !== 'string') return undefined;
  return {
    version,
    module: compiler as Installed['module'],
    native: () => ({
      version,
      sync: load('typescript/sync'),
      ast: load('typescript/ast'),
      is: load('typescript/ast/is'),
      fs: load('typescript/fs'),
    }),
  };
}

function shipped(why: string | undefined): CompilerChoice {
  const selected = selectBinding();
  const lines = 'binding' in selected ? [`compiler: ${selected.binding.id} ${selected.binding.version}`] : [];
  return { selected, lines: why === undefined ? lines : [...lines, `why: ${why}`] };
}

/**
 * Trusted and in range (5.9 and 6.0 classic, 7.1.x native): the workspace TypeScript. None, out of range such as 7.0.2,
 * or an untrusted workspace: the compiler the extension ships. Chosen at each analysis, so a grant of trust shows at the next one.
 */
export function chooseCompiler(workspaceRoot: string, trusted: boolean): CompilerChoice {
  if (!trusted) return shipped('untrusted workspace');
  const own = workspaceTypeScript(workspaceRoot);
  if (own === undefined) return shipped('no workspace TypeScript');
  const selected = selectBinding(own);
  if ('unsupported' in selected) return shipped('unsupported version');
  return { selected, lines: [`compiler: ${selected.binding.id} ${selected.binding.version}`] };
}

/** Ends what the binding holds open (the native compiler process). A classic binding holds nothing. */
export function closeCompiler(selected: SelectedBinding): void {
  if ('binding' in selected) selected.binding.close?.();
}
