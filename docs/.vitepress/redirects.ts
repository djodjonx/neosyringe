/**
 * The redirect map: one entry per page that moved or was removed.
 * Key: the old site path, without the base and without `.html` (`/guide/getting-started`).
 * Value: a site path of an existing page (it may end with `#anchor`), or an absolute `https://` URL.
 * A value is never itself a key: a chain is a problem for `scripts/docs/check-urls.mjs`.
 * Keep this file dependency-free and erasable TypeScript (no enum, no import): plain `node` loads it.
 */
export const REDIRECTS: Readonly<Record<string, string>> = {}
