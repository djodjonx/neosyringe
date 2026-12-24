/** `\` → `/`, then drop `?query` and `#hash`. */
export function normalizeModuleId(id: string): string {
  const hash = id.indexOf('#');
  const noHash = hash === -1 ? id : id.slice(0, hash);
  const query = noHash.indexOf('?');
  const noQuery = query === -1 ? noHash : noHash.slice(0, query);
  return noQuery.replace(/\\/g, '/');
}

/** Query parameter names for which the module is a wrapper, not the file. */
const CONTENT_QUERY_NAMES = new Set(['raw', 'url', 'worker', 'sharedworker']);

/**
 * True when a query parameter is exactly `raw`, `url`, `worker` or `sharedworker`.
 * The query is the text between the first `?` and a `#`. No query, or an empty one, is false.
 */
export function isContentQuery(id: string): boolean {
  const hash = id.indexOf('#');
  const noHash = hash === -1 ? id : id.slice(0, hash);
  const queryAt = noHash.indexOf('?');
  if (queryAt === -1) return false;
  const query = noHash.slice(queryAt + 1);
  if (query.length === 0) return false;
  for (const part of query.split('&')) {
    const eq = part.indexOf('=');
    const name = eq === -1 ? part : part.slice(0, eq);
    if (CONTENT_QUERY_NAMES.has(name)) return true;
  }
  return false;
}

/** Extension of `id` before a query is removed. `.ts?v=1` is not `.ts`. */
function rawExtension(id: string): string {
  const hash = id.indexOf('#');
  const noHash = hash === -1 ? id : id.slice(0, hash);
  const slash = Math.max(noHash.lastIndexOf('/'), noHash.lastIndexOf('\\'));
  const dot = noHash.lastIndexOf('.');
  if (dot <= slash) return '';
  return noHash.slice(dot).toLowerCase();
}

/**
 * Name stored on the SourceFile.
 * An id whose own text ends in `.ts` or `.tsx` keeps its query (`App.vue?lang.ts`).
 * A query that merely follows a `.ts` path (`a.ts?v=1`) is removed.
 */
export function programFileName(id: string): string {
  const hash = id.indexOf('#');
  const noHash = hash === -1 ? id : id.slice(0, hash);
  const ext = rawExtension(noHash);
  if (ext === '.ts' || ext === '.tsx') return noHash.replace(/\\/g, '/');
  return normalizeModuleId(id);
}

export function moduleExtension(id: string): string {
  const ext = rawExtension(id);
  if (ext === '.ts' || ext === '.tsx' || ext === '.mts' || ext === '.cts') return ext;
  const base = normalizeModuleId(id);
  const slash = base.lastIndexOf('/');
  const dot = base.lastIndexOf('.');
  if (dot <= slash) return '';
  return base.slice(dot).toLowerCase();
}

const PLAIN_JS_EXTENSIONS = ['.js', '.jsx', '.mjs', '.cjs'];
const MODULE_SCRIPT_EXTENSIONS = ['.mts', '.cts'];

export function plainJavaScriptExtension(extension: string): boolean {
  return PLAIN_JS_EXTENSIONS.includes(extension);
}

export function refusedScriptExtension(extension: string): boolean {
  return PLAIN_JS_EXTENSIONS.includes(extension) || MODULE_SCRIPT_EXTENSIONS.includes(extension);
}

/** A script of a component served as a module of its own: `X.vue?vue&type=script&…`. */
export function isComponentScript(id: string): boolean {
  if (moduleExtension(normalizeModuleId(id)) !== '.vue') return false;
  const query = new URLSearchParams(id.slice(id.indexOf('?') + 1));
  return query.has('vue') && query.get('type') === 'script';
}

/** A component file itself, with no query: a Vite dev server reads its scripts from it. */
export function isRawComponent(id: string): boolean {
  const hash = id.indexOf('#');
  const noHash = hash === -1 ? id : id.slice(0, hash);
  return !noHash.includes('?') && moduleExtension(noHash) === '.vue';
}

export function shouldTransformId(id: string): boolean {
  if (isContentQuery(id)) return false;
  if (isRawComponent(id)) return true;
  const ext = moduleExtension(id);
  return ext === '.ts' || ext === '.tsx' || refusedScriptExtension(ext);
}
