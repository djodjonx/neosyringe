/**
 * The redirect map: one entry per page that moved or was removed.
 * Key: the old site path, without the base and without `.html` (`/guide/getting-started`).
 * Value: a site path of an existing page (it may end with `#anchor`), or an absolute `https://` URL.
 * A value is never itself a key: a chain is a problem for `scripts/docs/check-urls.mjs`.
 * Keep this file dependency-free and erasable TypeScript (no enum, no import): plain `node` loads it.
 */
export const REDIRECTS: Readonly<Record<string, string>> = {
  '/guide/what-is-neo-syringe': '/guide/',
  '/guide/why-neo-syringe': '/guide/',
  '/guide/getting-started': '/guide/quick-start',
  '/guide/basic-usage': '/guide/registering',
  '/guide/injection-types': '/guide/registering',
  '/guide/scoped-injections': '/guide/parent-container',
  '/guide/states-and-ownership': '/guide/container-states',
  '/guide/async-factories': '/guide/container-states',
  '/guide/closed-mode': '/guide/profiles',
  '/guide/generated-code': '/guide/how-it-works',
  '/guide/migration': '/guide/upgrading',
  '/guide/legacy-migration': '/guide/migrate-from-other-di',
  '/guide/alternatives': '/guide/comparison',
  '/guide/cli': '/tools/cli',
  '/guide/ide-plugin': '/tools/editor',
  '/guide/graph-visualization': '/tools/graph',
  '/guide/production-http': '/recipes/node-http',
  '/guide/production-support': '/recipes/production',
  '/release/candidate-changelog': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/release/candidate-changelog.md',
  '/release/compatibility': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/release/compatibility.md',
  '/release/exact-archives': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/release/exact-archives.md',
  '/release/qualification': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/release/qualification.md',
  '/release/typescript-7': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md',
  '/benchmarks/G04-incremental-session': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/G04-incremental-session.md',
  '/benchmarks/G15-light-loading': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/G15-light-loading.md',
  '/benchmarks/T18-compilation-cost': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/T18-compilation-cost.md',
  '/benchmarks/chunk-split-size': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/chunk-split-size.md',
  '/benchmarks/esbuild-watch-files': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/esbuild-watch-files.md',
  '/benchmarks/runtime-cost': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/runtime-cost.md',
  '/benchmarks/stage-d-fix': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/stage-d-fix.md',
  '/benchmarks/stage-f-compile-overhead': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/stage-f-compile-overhead.md',
  '/benchmarks/stage-h-final': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/stage-h-final.md',
  '/benchmarks/stage-j-final': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/stage-j-final.md',
  '/benchmarks/topic-01-09-14': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/topic-01-09-14.md',
  '/benchmarks/topic-02-13': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/topic-02-13.md',
  '/benchmarks/topic-16-override-many': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/topic-16-override-many.md',
  '/benchmarks/topic-20-alias': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/topic-20-alias.md',
  '/production-readiness': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/release/production-readiness.md',
}
