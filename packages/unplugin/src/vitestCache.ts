import { diskFiles } from '@djodjonx/neosyringe-core/context';
import { bindingOf, projectWithoutTsconfig } from './compilerBinding';
import { ensureFilterMemo, rootDir, type PluginHost } from './hostState';
import { mayReachNeoSyringe } from './markerUtils';
import { isComponentScript, isRawComponent, moduleExtension, programFileName, resolvedProject, shouldTransformId } from './session';
import { componentScript } from './vueScripts';

/** What Vitest hands to the generator of a key: `false` keeps the module out of the cache, `undefined` adds nothing to its key. */
type CacheKeyGenerator = (module: { id: string; sourceCode: string }) => false | undefined;

/** The part of the `configureVitest` context this plugin reads. Vitest 4 has the second name alone. */
interface VitestContext {
  defineCacheKeyGenerator?(generator: CacheKeyGenerator): void;
  experimental_defineCacheKeyGenerator?(generator: CacheKeyGenerator): void;
}

/** The hook Vitest calls on the plugins of a project. Vite alone never does. The package does not depend on Vitest. */
export interface VitestHook {
  configureVitest(context: VitestContext): void;
}

/** The TypeScript of a module as the transform reads it, or undefined when the transform leaves the module alone. */
function scriptOf(id: string, sourceCode: string): { name: string; text: string } | undefined {
  if (!shouldTransformId(id)) return undefined;
  if (isRawComponent(id) || isComponentScript(id)) {
    const script = componentScript(sourceCode);
    return script && { name: `${programFileName(id)}?lang.${script.lang}`, text: script.text };
  }
  const extension = moduleExtension(id);
  return extension === '.ts' || extension === '.tsx' ? { name: programFileName(id), text: sourceCode } : undefined;
}

/**
 * Vitest keeps a transformed module on the disk under a key made of its own text. The output of a module that reaches
 * NeoSyringe also depends on the types of other files, on files that do not exist yet and on the tsconfig: it is transformed
 * in each run. The transform returns any other module as it is, so Vitest may keep it. The check of a resolve call is then
 * not made again for a test file that did not change: the container itself refuses an unknown token when the test runs.
 */
function dependsOnOtherFiles(host: PluginHost, id: string, sourceCode: string): boolean {
  const script = scriptOf(id, sourceCode);
  if (script === undefined) return false;
  const root = rootDir(host);
  const project = (host.project ? undefined : projectWithoutTsconfig(root)) ?? resolvedProject(host.state, root, host.project);
  return mayReachNeoSyringe(script.text, script.name, { binding: bindingOf(), files: diskFiles, project, memo: ensureFilterMemo(host.state) });
}

export function vitestHook(host: PluginHost): VitestHook {
  const generator: CacheKeyGenerator = ({ id, sourceCode }) => {
    try {
      return dependsOnOtherFiles(host, id, sourceCode) ? false : undefined;
    } catch {
      // A tsconfig that does not read, for example: the transform reports it.
      return false;
    }
  };
  return {
    configureVitest(context) {
      (context.defineCacheKeyGenerator ?? context.experimental_defineCacheKeyGenerator)?.(generator);
    },
  };
}
