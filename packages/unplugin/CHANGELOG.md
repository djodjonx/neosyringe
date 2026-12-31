# @djodjonx/neosyringe-plugin

## [0.13.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.12.0...neosyringe-plugin-v0.13.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **core:** [MG-71] find partials and parents by identity in the capture check

### Bug Fixes

* **core:** [MG-71] find partials and parents by identity in the capture check ([647684c](https://github.com/djodjonx/neosyringe/commit/647684cb57290bfe9c440e8aad2765d011bb24f3))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.6.0
    * @djodjonx/neosyringe-ui bumped to 0.4.5

## [0.12.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.11.0...neosyringe-plugin-v0.12.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **core:** [MG-67] refuse a provider or resolve argument with no value at run time

### Bug Fixes

* **core:** [MG-67] refuse a provider or resolve argument with no value at run time ([3c19420](https://github.com/djodjonx/neosyringe/commit/3c19420a9f79d33d2b953e6ceffa893fb6a0bf88))
* **core:** name type-only arguments, accept shorthand members ([#637](https://github.com/djodjonx/neosyringe/issues/637)) ([095fc6a](https://github.com/djodjonx/neosyringe/commit/095fc6abf88d072ed48905b520332ba95564092e))
* name a missing generic with its argument, and the file of a build error in its header ([#641](https://github.com/djodjonx/neosyringe/issues/641)) ([66f9d0e](https://github.com/djodjonx/neosyringe/commit/66f9d0e12e9e66e5c46b7eedd115210984534e07))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.5.0
    * @djodjonx/neosyringe-ui bumped to 0.4.4
  * peerDependencies
    * @djodjonx/neosyringe bumped to 0.9.0

## [0.11.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.10.0...neosyringe-plugin-v0.11.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* **core:** [MG-65] refuse a property token that does not fit its constructor parameter
* **plugin:** [MG-64] a wrong scope value stops a tsc build and neosyringe-check build ([#579](https://github.com/djodjonx/neosyringe/issues/579))
* **core:** [MG-61] refuse resolveAll of a token registered without multi

### Bug Fixes

* **core:** [MG-61] refuse resolveAll of a token registered without multi ([2d7e690](https://github.com/djodjonx/neosyringe/commit/2d7e690143f4f0474fc9d479778d38333878c2be))
* **core:** [MG-65] refuse a property token that does not fit its constructor parameter ([783f780](https://github.com/djodjonx/neosyringe/commit/783f780802e981a251220a154301baf7f517f56b))
* **core:** a mixed multi error of the build says its fix ([#577](https://github.com/djodjonx/neosyringe/issues/577)) ([9fc2f02](https://github.com/djodjonx/neosyringe/commit/9fc2f02c1b39a62b4050a1bbc41df67e934a1eff))
* **core:** a project file under a monorepo root is not of another package ([41573b7](https://github.com/djodjonx/neosyringe/commit/41573b707980e99e7cccd09c826930c44568197a))
* **core:** a token call over a broken import is refused at the import ([#583](https://github.com/djodjonx/neosyringe/issues/583)) ([efd3b55](https://github.com/djodjonx/neosyringe/commit/efd3b5598b4dce32df882e41f9e19073d9e86398))
* **core:** carry the marks of generated text beside the edits of a plan ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([2db43b7](https://github.com/djodjonx/neosyringe/commit/2db43b790ad99ebf5ecefab7e258defe7d399ccf))
* **core:** fitting messages for built packages, and their token constants register ([9c793b5](https://github.com/djodjonx/neosyringe/commit/9c793b52cd017bd2aa11dc088cc33dea846768c2))
* **core:** the fix of a useValue list read says to register a factory ([#577](https://github.com/djodjonx/neosyringe/issues/577)) ([42e0dda](https://github.com/djodjonx/neosyringe/commit/42e0dda3ae1fb6b5c5686d287c8f026059a3744d))
* **errors:** six messages give the right fix, and the errors page says them ([#588](https://github.com/djodjonx/neosyringe/issues/588)) ([3233b6d](https://github.com/djodjonx/neosyringe/commit/3233b6de1a478247da3d6375bb9735cc7cb3aead))
* **plugin:** [MG-64] a wrong scope value stops a tsc build and neosyringe-check build ([#579](https://github.com/djodjonx/neosyringe/issues/579)) ([a128c72](https://github.com/djodjonx/neosyringe/commit/a128c721ba4c0f2a94f93c37f51ed07114440792))
* **plugin:** follow what is outside the root and show each refusal of the terminal ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([82e8ea1](https://github.com/djodjonx/neosyringe/commit/82e8ea100f2a871681f9b1da2e46f59a00169544))
* **plugin:** give each plan of the graph page the graphs of its file alone ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([e1b08cf](https://github.com/djodjonx/neosyringe/commit/e1b08cf8e1621f45214bfebfd4318667541da3b5))
* **plugin:** leave out what imports a container that cannot be read, not the container alone ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([8aa46f8](https://github.com/djodjonx/neosyringe/commit/8aa46f8eb79fd33dee8caadb166899ad09480d86))
* **plugin:** name the folders outside the root in one spelling, for Windows ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([b4eb2d0](https://github.com/djodjonx/neosyringe/commit/b4eb2d09590bc83a608b0a1a99fb1351100cf2f5))
* **plugin:** plan the files left out of the graphs, so the page keeps their errors ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([552fab4](https://github.com/djodjonx/neosyringe/commit/552fab468a0ff4f1c50a3e10df8351c31d16b54b))
* **plugin:** plan the transforms of the devtools on the analysis already made ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([d267b43](https://github.com/djodjonx/neosyringe/commit/d267b439c644ae318a1ec0735f2b518e245f3869))
* **plugin:** read the graph page from each transform's plan and a build's check ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([8d10785](https://github.com/djodjonx/neosyringe/commit/8d10785c2c3cfaec24cc2e6261eb952bda4cccd3))
* **plugin:** read the other containers once when one of them cannot be read ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([0cb5019](https://github.com/djodjonx/neosyringe/commit/0cb501953de47d155d588f7eefc03bf919a4f9fd))
* **plugin:** the Vite graph page follows the source ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([ce57c6b](https://github.com/djodjonx/neosyringe/commit/ce57c6b6db7e005d43bb2a06384a505585f56bc5))
* **plugin:** watch a tree outside the root with one handle and leave out what is excluded ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([4d5ec23](https://github.com/djodjonx/neosyringe/commit/4d5ec2335251cc3f2e8629c7d9625111ecd07a8a))
* **plugin:** watch below a program folder, and a linked folder under a tree ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([1bb58d8](https://github.com/djodjonx/neosyringe/commit/1bb58d864f3344f0d3a647c77a08bdefa0fd8db7))
* **unplugin:** a build that rewrites no file keeps the related places of the cache ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([6fb35fb](https://github.com/djodjonx/neosyringe/commit/6fb35fb3e96be1c072ce5bd9a0b14e57dd76c8f6))
* **unplugin:** a related place is cached on the source text in every program ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([ddc2b35](https://github.com/djodjonx/neosyringe/commit/ddc2b35696684c58466c1d7249f26d04fc5025a1))
* **unplugin:** a type error of a rewritten file is given at its source ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([797f0bc](https://github.com/djodjonx/neosyringe/commit/797f0bcced6e2be7b3879f167e7e64448b58e050))
* **unplugin:** leave a program that reaches no marker untouched ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([32db1b3](https://github.com/djodjonx/neosyringe/commit/32db1b302896e88e4cdf2db093ebeb08dd51f57d))
* **unplugin:** no type error lost or left at an old place by the cache of a build ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([98712fc](https://github.com/djodjonx/neosyringe/commit/98712fc1f3281f441cd795b38c52994a9400d2a6))


### Performance Improvements

* **core:** a dev rebuild asks the token imports of what an edit reaches, not of every module ([#597](https://github.com/djodjonx/neosyringe/issues/597)) ([50c82e1](https://github.com/djodjonx/neosyringe/commit/50c82e10e8a9b8a3d40a5ac685c67582bb773493))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.4.0
    * @djodjonx/neosyringe-ui bumped to 0.4.3
  * peerDependencies
    * @djodjonx/neosyringe bumped to 0.8.0

## [0.10.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.9.0...neosyringe-plugin-v0.10.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* **core:** [MG-59] a class token is answered from the reads of its container
* **core:** [MG-58] check a provider against a token held by a const or an object
* **plugin:** [MG-54] webpack and Rspack put the errors of a wrong resolve call on the compilation. A build script must read stats.hasErrors() too.
* **core:** [MG-56] a container reports the refused registrations of the partials it extends

### Bug Fixes

* **core:** [MG-59] a class token is answered from the reads of its container ([976be9e](https://github.com/djodjonx/neosyringe/commit/976be9e247352310799fe6f24e49f757a931585c))
* **core:** [MG-56] a container reports the refused registrations of the partials it extends ([855ec56](https://github.com/djodjonx/neosyringe/commit/855ec56f7457b161e6ef9137f669ab0c28b8da9e))
* **core:** [MG-58] check a provider against a token held by a const or an object ([b4fc4f1](https://github.com/djodjonx/neosyringe/commit/b4fc4f1a06850e979cae3a20151e042c750379db))
* **generator:** name a file with its extension where tsc needs it ([e42e214](https://github.com/djodjonx/neosyringe/commit/e42e214139ed695acba98661b0f34917946b03fc))
* **plugin:** a build prints a refused registration of a partial once ([038718c](https://github.com/djodjonx/neosyringe/commit/038718c8a5517497185c15115f1054817aea89a0))
* **plugin:** check a resolve call of a dev server with the tsconfig as it is now ([1fc6f38](https://github.com/djodjonx/neosyringe/commit/1fc6f38b4ac6839ddd9fef5c6988adb3507714a5))
* **plugin:** give each file of a failed transform to the watcher once ([8122aca](https://github.com/djodjonx/neosyringe/commit/8122aca7c80ef46a4900d7c8ce49877cf4734fb7))
* **plugin:** give the errors of the resolve calls to the webpack or Rspack compilation ([c09c72d](https://github.com/djodjonx/neosyringe/commit/c09c72d2e35d5306ce9709c403a8d6389e6375c8))
* **plugin:** import linked source by its link when the bundler keeps the links ([7a8f252](https://github.com/djodjonx/neosyringe/commit/7a8f2521b95385ce431e96d2070099240649e9e0))
* **plugin:** invalidate the containers of every Vite environment when a service changes ([921ab88](https://github.com/djodjonx/neosyringe/commit/921ab883eb46bf00e2af1a5cb52c719261d961e0))
* **plugin:** keep the containers out of the module cache Vitest writes on the disk ([22764ed](https://github.com/djodjonx/neosyringe/commit/22764ed10a9454355be4b31dddbecc92d971b6e4))
* **plugin:** read a Vite config that carries no resolve section ([379d2cf](https://github.com/djodjonx/neosyringe/commit/379d2cf633d89e1382e4f4ac850749fa1a667dfc))
* **plugin:** read again a file a webpack or Rspack watch takes back from a cache ([89e023f](https://github.com/djodjonx/neosyringe/commit/89e023fe63a029305ee9fad2ef4b3ce2733715cf))
* **plugin:** watch the files of a container whose transform failed ([80d171c](https://github.com/djodjonx/neosyringe/commit/80d171c1c66776eb51d4d84df06913bcf5cd230c))
* **unplugin:** an incremental tsc writes the files changed during a build NeoSyringe refused ([fd41c38](https://github.com/djodjonx/neosyringe/commit/fd41c38bb250dbb50220310fcc58cdef3614ed61))
* **unplugin:** build again in webpack and Rspack once a missing imported file is created ([de25536](https://github.com/djodjonx/neosyringe/commit/de25536479318da34baeb9242ff97c0018d99326))
* **unplugin:** refuse TypeScript 7.1 by name in the tsc transformer ([18ec359](https://github.com/djodjonx/neosyringe/commit/18ec3591f2152e2f8927e1f4cad969a4503d7262))
* **unplugin:** the editor reads the source when its TypeScript is patched ([0c17d82](https://github.com/djodjonx/neosyringe/commit/0c17d8204d49eed5e5401f462703c63ba21684b8))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.3.0
    * @djodjonx/neosyringe-ui bumped to 0.4.2
  * peerDependencies
    * @djodjonx/neosyringe bumped to 0.7.0

## [0.9.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.8.0...neosyringe-plugin-v0.9.0) (2026-12-25)


### ⚠ BREAKING CHANGES

* **unplugin:** [MG-49] neosyringe-tsc-guard also exits 1 while ts-patch has not patched TypeScript. Run npx ts-patch install before the build.

### Bug Fixes

* **lint:** run the type-aware rules the configuration lists ([2e2d4aa](https://github.com/djodjonx/neosyringe/commit/2e2d4aa7f670f6ae919fc50a9d43b653676fd7d4))
* **plugin:** ask the classic binding again for a resolution at each build ([aa19e4a](https://github.com/djodjonx/neosyringe/commit/aa19e4a3d7122c3cc4ab6e61c935dce9917f1f50))
* **unplugin:** [MG-49] state in the README that the guard stops an unpatched compiler ([16ba212](https://github.com/djodjonx/neosyringe/commit/16ba21210ffec30ad7caf908626edd72f66987da))
* **unplugin:** check no resolve call of a component script module in the Vite dev server ([512c818](https://github.com/djodjonx/neosyringe/commit/512c81820acfe3acfb774b3506391673b4e1328d))
* **unplugin:** invalidate the script modules of a component with it in the Vite dev server ([b966fcc](https://github.com/djodjonx/neosyringe/commit/b966fcc3ee61a729736fb28a573b87dfc9b7993b))
* **unplugin:** print the path of a build error below the root on Windows with Vite 8.4 ([70e04c9](https://github.com/djodjonx/neosyringe/commit/70e04c95bf708934384a519cdb725fc83e32c6fb))
* **unplugin:** replace the token calls of a Vue component in the Vite dev server ([cdc08ec](https://github.com/djodjonx/neosyringe/commit/cdc08ec4f7b497046fcb5858f8c9728faa2fd5c6))
* **unplugin:** stop an unpatched compiler, and move the NestJS recipe to NestJS 12 ([a3353f1](https://github.com/djodjonx/neosyringe/commit/a3353f1076e40b26a76414769a93143b87bebccd))
* **unplugin:** the script module of a tsx component follows a dependency change in every environment ([4ae535d](https://github.com/djodjonx/neosyringe/commit/4ae535d411d301e40ca2211b00756d23693975fc))


### Performance Improvements

* **plugin:** keep module resolutions and facts between builds, and read no source to resolve ([5aa3510](https://github.com/djodjonx/neosyringe/commit/5aa35104c725d2eab6271000081f3b9b302d94a1))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.2.0
    * @djodjonx/neosyringe-ui bumped to 0.4.1
  * peerDependencies
    * @djodjonx/neosyringe bumped to 0.6.0

## [0.8.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.7.0...neosyringe-plugin-v0.8.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* **core:** analysis errors carry plain origin, line and character
* **core:** pass one options object to the generator
* **core:** the generator reads plain data and imports no compiler
* **core:** the analysis takes its root and validation from an AnalysisContext
* **core:** import from @djodjonx/neosyringe-core/analyzer, /generator and /context only the names listed in scripts/ci/lib/core-exports.json. The six names ConfigCollector, HashUtils, NormalizedDiagnostic, analysisCounters, memberKindOf and normalizeDiagnostic come from @djodjonx/neosyringe-core/testing.

### Features

* **binding:** pick the compiler binding by TypeScript version, 7.1 is native and supported ([34acbf8](https://github.com/djodjonx/neosyringe/commit/34acbf880825b5e49df910cc8060981fd6227c65))
* **cli:** neosyringe-check build compiles a tsc-only project on TypeScript 7.1.2 ([614a89f](https://github.com/djodjonx/neosyringe/commit/614a89f5d27553d454510dc06ca3d664f58a5dde))
* **core:** open a project through CompilerSession and key the plugin caches on its revision ([a02748b](https://github.com/djodjonx/neosyringe/commit/a02748b111531ed4b284279785ccc36e67c3bc6a))
* **core:** read a project of a deno.json, imports resolved as Deno resolves them ([#418](https://github.com/djodjonx/neosyringe/issues/418)) ([7a22554](https://github.com/djodjonx/neosyringe/commit/7a225540e4b1206aef82f8ebd831c5bf6497bb90))
* **core:** read configs, modules and files through the compiler binding ([8f0f74e](https://github.com/djodjonx/neosyringe/commit/8f0f74e3befdc4fbebb2e15af2c27bfd9190f436))
* **plugin:** run containers in bun run and bun test with a preload ([a94dc68](https://github.com/djodjonx/neosyringe/commit/a94dc687df9fc340dbdecfc62fa011b5d5635537))
* **plugin:** run containers on Deno and Node with the register entry ([#415](https://github.com/djodjonx/neosyringe/issues/415)) ([07a1c9e](https://github.com/djodjonx/neosyringe/commit/07a1c9ebcb13ee6ffad167443bf76ab9651a042c))


### Bug Fixes

* **core:** a watch build recovers from a dead compiler process ([#387](https://github.com/djodjonx/neosyringe/issues/387)) ([705490e](https://github.com/djodjonx/neosyringe/commit/705490ec6c5a6ef755a0bee9957560a400c0d591))
* **core:** refuse a TypeScript 7 the native binding cannot read, with a clear message ([49c57fe](https://github.com/djodjonx/neosyringe/commit/49c57fe8bd6163eb297edcce633519d91ff3e1b3))
* **core:** the tsc transformer reads the compiler options once, the new port members have rows ([ba658ae](https://github.com/djodjonx/neosyringe/commit/ba658ae654bd394a173102190c6adff7f7700cfa))
* **generator:** a class built in place reads the cache once, an empty listener set is not iterated ([fd5123a](https://github.com/djodjonx/neosyringe/commit/fd5123a8e9f9c6ff972e2a64af04b2bce2e1cba4))
* **generator:** short per-service member names with the debug flag off ([87e11fc](https://github.com/djodjonx/neosyringe/commit/87e11fc5b339123083822e5bacf5f9613448bd4c))
* **plugin:** build with Bun.build from any directory and keep the user lines ([c1a2c6f](https://github.com/djodjonx/neosyringe/commit/c1a2c6fb7c89af170d96350a44c3f470a20d3d43))
* **plugin:** keep the computed reads and the legal comment lines in a Bun.build ([6f3f654](https://github.com/djodjonx/neosyringe/commit/6f3f6546f3044adc469403d1a29094879f8772ad))
* **plugin:** leave to the runtime what it cannot load or run ([#415](https://github.com/djodjonx/neosyringe/issues/415)) ([b3dec5b](https://github.com/djodjonx/neosyringe/commit/b3dec5b7e1822fecef503106c6737e67fa2c8a97))
* **plugin:** read the project, the use sites and the usage check through the compiler binding ([79ecb9f](https://github.com/djodjonx/neosyringe/commit/79ecb9f1ac1f1bd0ad9e52da23ccbba8f8f1c43f))
* **unplugin:** a host program gives the generator no root, MG-45 names TokenResolverService ([146d263](https://github.com/djodjonx/neosyringe/commit/146d263e257d30c63a042682638f9475d81b1188))
* **unplugin:** keep compileWith at its baseline length ([3989225](https://github.com/djodjonx/neosyringe/commit/39892250d46b5d0b6ccda409aa1c13e79d1c18b6))
* **unplugin:** one binding selection for buildStart, the transform and the session ([e12bd5a](https://github.com/djodjonx/neosyringe/commit/e12bd5a45d61d113dfdb3541dfbe68618c0cafe7))
* **unplugin:** only a host program without a config file gives the generator no root ([df95b95](https://github.com/djodjonx/neosyringe/commit/df95b95b3a9d655be9f323639cddd93a02d2692a))
* **unplugin:** the end of a build replaces a dead session, on the roots of now ([#387](https://github.com/djodjonx/neosyringe/issues/387)) ([f5638c5](https://github.com/djodjonx/neosyringe/commit/f5638c58260cc740b6d8848778229e67570acea4))
* **unplugin:** the replacement of a dead session reads the roots of the project again ([#387](https://github.com/djodjonx/neosyringe/issues/387)) ([909d221](https://github.com/djodjonx/neosyringe/commit/909d221bcda28c6e60fc6f42cbf0c64686692dee))
* **unplugin:** watch the configuration of a transform that fails ([#418](https://github.com/djodjonx/neosyringe/issues/418)) ([04009d5](https://github.com/djodjonx/neosyringe/commit/04009d5271d730be7216220c91df5a42e4f5c6f2))


### Performance Improvements

* **core:** bring the bundler build back to the time of plugin 0.7.0 ([#398](https://github.com/djodjonx/neosyringe/issues/398)) ([1ca4abb](https://github.com/djodjonx/neosyringe/commit/1ca4abb8395e18ab9027d65c14648631b72f734b))


### Code Refactoring

* **core:** analysis errors carry plain origin, line and character ([2c1e110](https://github.com/djodjonx/neosyringe/commit/2c1e1100f6c2b34e146c617f3e17a3e911302085))
* **core:** export an explicit list of names ([97a85f7](https://github.com/djodjonx/neosyringe/commit/97a85f7d2a64321f861446a427288352dd2832ca))
* **core:** pass one options object to the generator ([d19b70c](https://github.com/djodjonx/neosyringe/commit/d19b70c8bd4fac2305b9862e086a3ad91af3efd1))
* **core:** the analysis takes its root and validation from an AnalysisContext ([7eb844b](https://github.com/djodjonx/neosyringe/commit/7eb844b5afdecb107fb205a864319ca0f4ea87d9))
* **core:** the generator reads plain data and imports no compiler ([efc3338](https://github.com/djodjonx/neosyringe/commit/efc333810dd20ad88721507bebc740a2887e92b2))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.1.0
    * @djodjonx/neosyringe-ui bumped to 0.4.0
  * peerDependencies
    * @djodjonx/neosyringe bumped to 0.5.0

## [0.7.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.6.1...neosyringe-plugin-v0.7.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* **config:** [MG-43] follow an as const token object to its useInterface calls, refuse the rest
* **multi:** [MG-40] refuse a required constructor parameter of a multi-only token
* **packaging:** [MG-39] typesVersions for node10, runtime peer of the plugin, attw in distribution
* **unplugin:** [MG-38] one esbuild watchFiles list per module, unplugin ^3.7.0, Node >=22.12.0
* **unplugin:** [MG-37] refuse @rollup/plugin-typescript, show one TypeScript step per bundler
* **unplugin:** [MG-36] print the block of the CLI for each build error in every bundler
* **core:** [MG-34] refuse a literal resolve outside dependencies in a strict factory build
* **core:** [MG-33] refuse a definePartialConfig call written inside extends
* **ci:** [MG-31] drop Node 20, test Node 22, 24 and 26, require node >=22
* **unplugin:** [MG-30] fail the no-bundler tsc build on TypeScript 7 with NEO_TYPESCRIPT_UNSUPPORTED ([#154](https://github.com/djodjonx/neosyringe/issues/154))
* [MG-29] give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152))
* **ui:** [MG-28] ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150))
* **core:** [MG-25] report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130))
* **unplugin:** [MG-22] report transformer errors as TypeScript diagnostics ([#124](https://github.com/djodjonx/neosyringe/issues/124))
* **unplugin:** [MG-20] [MG-21] resolve the tsconfig from the bundler root and refuse a references-only tsconfig ([#123](https://github.com/djodjonx/neosyringe/issues/123))
* **unplugin:** [MG-19] fail the build when a container call is left untransformed ([#122](https://github.com/djodjonx/neosyringe/issues/122))
* **core:** [MG-16] stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117))
* **core:** [MG-13] refuse configuration shapes the build cannot read ([#112](https://github.com/djodjonx/neosyringe/issues/112))
* **unplugin:** [MG-02] the `configureServer` hook of the plugin is `async` ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **unplugin:** [MG-12] on the program the plugin rewrites, an interface or property token is typed: a factory that does not match its token stops compiling ([#64](https://github.com/djodjonx/neosyringe/issues/64))

### Features

* **ci:** drop Node 20, test Node 22, 24 and 26, require node &gt;=22 ([5021650](https://github.com/djodjonx/neosyringe/commit/50216503bad398754ef28dd9d6ced1fcbef28e3e))
* **multi:** refuse a required constructor parameter of a multi-only token ([d772289](https://github.com/djodjonx/neosyringe/commit/d772289a1e6eebd73814d100269fa6dd09cd3f79))
* **packaging:** typesVersions for node10, runtime peer of the plugin, attw in distribution ([d7ac55d](https://github.com/djodjonx/neosyringe/commit/d7ac55d1428f132ff38453c75985c9c74c06af7a))
* support TypeScript 6 in the plugin, the CLI and the editor ([#133](https://github.com/djodjonx/neosyringe/issues/133)) ([32dd7ce](https://github.com/djodjonx/neosyringe/commit/32dd7ce945a064ca9565eb267a40c6304d697d6a))
* **unplugin:** free the session when a Rolldown watch build closes, document Rolldown ([cf0d7de](https://github.com/djodjonx/neosyringe/commit/cf0d7ded0f5d2380d43a9ccc1f0400d61b3e27ae))
* **unplugin:** print the block of the CLI for each build error in every bundler ([c802e86](https://github.com/djodjonx/neosyringe/commit/c802e861654053652fc2a48f7fd40950c28b8321))
* **unplugin:** refuse @rollup/plugin-typescript, show one TypeScript step per bundler ([a5a7602](https://github.com/djodjonx/neosyringe/commit/a5a7602363fbe978812e0ff04aec217330d3bd66))


### Bug Fixes

* **ci:** raise the coverage thresholds of the seven packages to their measured floor ([d7eddf5](https://github.com/djodjonx/neosyringe/commit/d7eddf5d3da7ddcdc88a0058409d150a77da5ea3))
* **ci:** repair Windows paths, checkout and archive validation ([#63](https://github.com/djodjonx/neosyringe/issues/63)) ([d8dfed3](https://github.com/djodjonx/neosyringe/commit/d8dfed3b98a585999d596aed45e40ef9dd94372d))
* **config:** follow an as const token object to its useInterface calls, refuse the rest ([588415f](https://github.com/djodjonx/neosyringe/commit/588415fe28406ec6b040e50e383142ebb7e665d7))
* **core:** canonical token identity without silent collision (T02) ([#37](https://github.com/djodjonx/neosyringe/issues/37)) ([c8be9d5](https://github.com/djodjonx/neosyringe/commit/c8be9d5e65f8fd170ba7bfd65e8aff3b9047913b))
* **core:** closed optimization mode with roots, eager and safe graph pruning (T16) ([#48](https://github.com/djodjonx/neosyringe/issues/48)) ([f20cab3](https://github.com/djodjonx/neosyringe/commit/f20cab3c3bc90fb521d292f8faaa75cdb1d7da31))
* **core:** emit generated code that typechecks under strict compiler flags ([#138](https://github.com/djodjonx/neosyringe/issues/138)) ([a66f324](https://github.com/djodjonx/neosyringe/commit/a66f324a7fb182754558993a9bf4ea2cc154dd10))
* **core:** key parent-provided factory dependencies by their token id ([#125](https://github.com/djodjonx/neosyringe/issues/125)) ([4901794](https://github.com/djodjonx/neosyringe/commit/49017944026ba15d8af625be73c67808c9f2cdab))
* **core:** name the token in runtime lifecycle errors ([#141](https://github.com/djodjonx/neosyringe/issues/141)) ([d4494ce](https://github.com/djodjonx/neosyringe/commit/d4494ce2fa838691858cc7a21be7b5c4c4e15592))
* **core:** refuse a definePartialConfig call written inside extends ([50718ea](https://github.com/djodjonx/neosyringe/commit/50718eaaaa99c6fa69c665e437b5d00533d9eebd))
* **core:** refuse a literal resolve outside dependencies in a strict factory build ([a56445e](https://github.com/djodjonx/neosyringe/commit/a56445e7bc7c4e7bdb0b5935f625fd08df312624))
* **core:** refuse configuration shapes the build cannot read ([#112](https://github.com/djodjonx/neosyringe/issues/112)) ([6f71699](https://github.com/djodjonx/neosyringe/commit/6f71699fcff2a64a153547f54f8d759fbbd0d9ef))
* **core:** report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130)) ([b0a331a](https://github.com/djodjonx/neosyringe/commit/b0a331acddc3c138155942e5f978ee9fb5e668ea))
* **core:** reset caches on override and clearOverrides, build-time testOverrides (T10) ([#47](https://github.com/djodjonx/neosyringe/issues/47)) ([4ac260c](https://github.com/djodjonx/neosyringe/commit/4ac260c6fe20c59edb95a233e364b2cb2b2113e8))
* **core:** stop child containers from retaining parent transients ([#120](https://github.com/djodjonx/neosyringe/issues/120)) ([bcc5dfb](https://github.com/djodjonx/neosyringe/commit/bcc5dfbc9d3c3e48c35051f8104bcc5e5a35d324))
* **core:** stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117)) ([a06beb6](https://github.com/djodjonx/neosyringe/commit/a06beb6e453052a69dee2e026eff37c2664563bd))
* **core:** validate factory dependencies in the graph and limit the factory context (T05) ([#39](https://github.com/djodjonx/neosyringe/issues/39)) ([3ad0be1](https://github.com/djodjonx/neosyringe/commit/3ad0be187bb61e5dc6bb7f858f355b4e41b1a105))
* **core:** validate resolve and resolveAll against the container each call targets (T06) ([#42](https://github.com/djodjonx/neosyringe/issues/42)) ([cfc9347](https://github.com/djodjonx/neosyringe/commit/cfc9347e996cfefba63a874fe9c5c79a27801d83))
* **deps:** bump vite to &gt;=8.3.7 (GHSA-p4f5-76q4-ffq7) ([90f91d4](https://github.com/djodjonx/neosyringe/commit/90f91d483fc674eb7a9be5783d6e822b42b6b076))
* **generator:** create _borrowed on the first borrow, a seedless container and scope hold undefined ([cd93c49](https://github.com/djodjonx/neosyringe/commit/cd93c49d772d4bf898e36cb49b5909134cda3c35))
* give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152)) ([ed04d33](https://github.com/djodjonx/neosyringe/commit/ed04d336e38af2d51198e0a96e2af853ce4b4376))
* preserve generated token types and qualify exact release archives ([#65](https://github.com/djodjonx/neosyringe/issues/65)) ([5ba3347](https://github.com/djodjonx/neosyringe/commit/5ba3347a74a9cc6b49780dc436949d76093e232a))
* **release:** publish npm packages with a valid provenance statement ([#111](https://github.com/djodjonx/neosyringe/issues/111)) ([3a81fd6](https://github.com/djodjonx/neosyringe/commit/3a81fd6adc4ae874f503340731b43c77009fa55d))
* **ui:** ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150)) ([76f787c](https://github.com/djodjonx/neosyringe/commit/76f787cf2bc2c953d788241d8455929cc35d9803))
* **unplugin:** annotate generated containers and definePartialConfig calls as PURE (T14) ([#36](https://github.com/djodjonx/neosyringe/issues/36)) ([33dc374](https://github.com/djodjonx/neosyringe/commit/33dc3741921fce3a464d6493b33f3d9072971286))
* **unplugin:** announce an invalid resolve call and name the receivers that work ([dddc677](https://github.com/djodjonx/neosyringe/commit/dddc6770df2952b1d02c2d2f9a23b9c2866786fd))
* **unplugin:** devtools registry per container and file, serve-only, full serialization (T12) ([#41](https://github.com/djodjonx/neosyringe/issues/41)) ([86cba45](https://github.com/djodjonx/neosyringe/commit/86cba45822111f2614360b511bf2f5a05cf03721))
* **unplugin:** emit source maps for transformed files in webpack and Rspack ([#142](https://github.com/djodjonx/neosyringe/issues/142)) ([75aaf47](https://github.com/djodjonx/neosyringe/commit/75aaf478029bc9ac7b8f7153bd54c70ce25e09ad))
* **unplugin:** fail the build when a container call is left untransformed ([#122](https://github.com/djodjonx/neosyringe/issues/122)) ([5fb89f7](https://github.com/djodjonx/neosyringe/commit/5fb89f7c9342c44013816bf84730d5eedbeda935))
* **unplugin:** fail the no-bundler tsc build on TypeScript 7 with NEO_TYPESCRIPT_UNSUPPORTED ([#154](https://github.com/djodjonx/neosyringe/issues/154)) ([5b1fe90](https://github.com/djodjonx/neosyringe/commit/5b1fe90f7dadf8926de41e0cf7f47762688b7799))
* **unplugin:** ignore module ids whose query replaces the file content ([#144](https://github.com/djodjonx/neosyringe/issues/144)) ([678e2cd](https://github.com/djodjonx/neosyringe/commit/678e2cd389f0c73b44805f810e2fb4c6dcb4857a))
* **unplugin:** keep the 1000-token resolveMany inside its factory and declare the tokens ([d0356e2](https://github.com/djodjonx/neosyringe/commit/d0356e29db09787cf9c450e4cc3de545e01052d2))
* **unplugin:** keep the CommonJS build, silence tsdown legacyCjs check on Node &gt;=22.12 ([acb15ff](https://github.com/djodjonx/neosyringe/commit/acb15ffee178d313214441cf5d82a63a230840f4))
* **unplugin:** one compilation session for plugin, transformer and CLI (T11) ([#40](https://github.com/djodjonx/neosyringe/issues/40)) ([d02a5da](https://github.com/djodjonx/neosyringe/commit/d02a5da1498a7fa4d6bffba773eff9f5584021d0))
* **unplugin:** one esbuild watchFiles list per module, unplugin ^3.7.0, Node &gt;=22.12.0 ([4ed9205](https://github.com/djodjonx/neosyringe/commit/4ed9205fee2848c60aa7009ab0934e9c36545a09))
* **unplugin:** provide E17-P22 tokens as aliases of one class ([5603390](https://github.com/djodjonx/neosyringe/commit/56033909a4f7b9f512b0aa39b26627951b6e1728))
* **unplugin:** recognise NeoSyringe markers by symbol provenance (T01) ([#35](https://github.com/djodjonx/neosyringe/issues/35)) ([f997f0f](https://github.com/djodjonx/neosyringe/commit/f997f0f253d7ba703ce8982fe57f48d5b3932282))
* **unplugin:** regenerate the container when a file it depends on changes ([#113](https://github.com/djodjonx/neosyringe/issues/113)) ([7632559](https://github.com/djodjonx/neosyringe/commit/7632559799810e4f2b6934bf97ae7bf4f9e340c5))
* **unplugin:** report transformer errors as TypeScript diagnostics ([#124](https://github.com/djodjonx/neosyringe/issues/124)) ([73df310](https://github.com/djodjonx/neosyringe/commit/73df310a113a4cd1d8aff29c5ff015c960f7b4f3))
* **unplugin:** resolve the tsconfig from the bundler root and refuse a references-only tsconfig ([#123](https://github.com/djodjonx/neosyringe/issues/123)) ([f657262](https://github.com/djodjonx/neosyringe/commit/f65726278a37cb43ed111fb0980dfb7e405385ac))
* **unplugin:** run the resolve check in the Vite dev server ([#145](https://github.com/djodjonx/neosyringe/issues/145)) ([9dd1f58](https://github.com/djodjonx/neosyringe/commit/9dd1f58913ad7cd3057db290ed9194c5390c35fa))
* **unplugin:** skip the buildEnd usage check when the build already failed ([140029c](https://github.com/djodjonx/neosyringe/commit/140029cfa376b448a9be64e8caa326e5d0d799ed))
* **unplugin:** the transformed source files carry the version of their text ([305fad1](https://github.com/djodjonx/neosyringe/commit/305fad1b9d0fb47b37b7adac052ff9262f459f37))


### Performance Improvements

* **unplugin:** analyse each container once per build ([#126](https://github.com/djodjonx/neosyringe/issues/126)) ([770c4ee](https://github.com/djodjonx/neosyringe/commit/770c4ee00ed81fa2b9f8b3e23c3153dbed76a82a))
* **unplugin:** content-based tsconfig invalidation, per-instance caches and compile-cost benchmark (T18) ([#52](https://github.com/djodjonx/neosyringe/issues/52)) ([bf23efa](https://github.com/djodjonx/neosyringe/commit/bf23efa6bff03ed0f67cc86b45996381f1305a08))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.0.0
    * @djodjonx/neosyringe-ui bumped to 0.3.0
  * peerDependencies
    * @djodjonx/neosyringe bumped to 0.4.0

## [0.6.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.6.0...neosyringe-plugin-v0.6.1) (2026-09-12)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-ui bumped to 0.2.1

## [0.6.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.5.0...neosyringe-plugin-v0.6.0) (2026-09-12)


### Features

* graph visualization (UI package, CLI export, Vite devtools, VSCode extension) ([0d1ea7d](https://github.com/djodjonx/neosyringe/commit/0d1ea7db51680777fc3ab63742ead9c70d3a90d4))
* **plugin:** add devtools middleware for Vite dev-server ([b9cee96](https://github.com/djodjonx/neosyringe/commit/b9cee9661a642126d2e016f49962065911af5250))


### Bug Fixes

* raise timeout for real-fs transformer debug-option tests ([6ee6187](https://github.com/djodjonx/neosyringe/commit/6ee6187f474bbd76f0dfe48c9469d4a18a5c9a55))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-ui bumped to 0.2.0

## [0.5.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.4.5...neosyringe-plugin-v0.5.0) (2026-09-12)


### Features

* **core:** build-time debug option to strip _graph/_dependencyGraph data ([d381f06](https://github.com/djodjonx/neosyringe/commit/d381f06768143df7e559a9c1cf689a083287dc9a))
* **core:** resolve class tokens across useContainer, plus DX fixes ([c67b158](https://github.com/djodjonx/neosyringe/commit/c67b1589f10db17d14ce0ff964e00624da459160))


### Bug Fixes

* **core:** debug option is opt-in, not opt-out ([026af10](https://github.com/djodjonx/neosyringe/commit/026af1038a03268cec1669bb04ea4cfc6c7919e3))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.2.0

## [0.4.5](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.4.4...neosyringe-plugin-v0.4.5) (2026-09-11)


### Bug Fixes

* **core:** reject unsupported defineBuilderConfig() shapes at build time ([bf06faf](https://github.com/djodjonx/neosyringe/commit/bf06faf949cce70c9aa2873f940891806fe4d5f5))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.2

## [0.4.4](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.4.3...neosyringe-plugin-v0.4.4) (2026-09-11)


### Bug Fixes

* **core:** fix useContainer parent/child wiring and same-file class collision ([9882d41](https://github.com/djodjonx/neosyringe/commit/9882d4155cf27fa26567eedaf67575a352365c5b))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.1

## [0.4.3](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.4.2...neosyringe-plugin-v0.4.3) (2026-06-15)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.0

## [0.4.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.4.1...neosyringe-plugin-v0.4.2) (2026-06-12)


### Bug Fixes

* use namespace import for default exports to prevent bundler ReferenceError ([061dd2f](https://github.com/djodjonx/neosyringe/commit/061dd2f2090a51ff3e6745dcda9db9ce3187124d))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.0.1

## [0.4.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.4.0...neosyringe-plugin-v0.4.1) (2026-06-11)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.0.0

## [0.4.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.3.1...neosyringe-plugin-v0.4.0) (2026-06-11)


### Features

* **example/nestjs:** replace webpack with ts-patch TypeScript transformer ([0891f3a](https://github.com/djodjonx/neosyringe/commit/0891f3a7970d760f4249759744a49e867b78ff76))
* **plugin:** track generated container variable names ([534c1db](https://github.com/djodjonx/neosyringe/commit/534c1db8d6ab84f60112113aa8bed42d53ba2686))
* **unplugin:** add TypeScript compiler transformer for ts-patch ([fb54297](https://github.com/djodjonx/neosyringe/commit/fb54297a3f7fecadd283f18191917a980db7d8c1))
* **unplugin:** expose ./transformer export path for ts-patch usage ([630c5b5](https://github.com/djodjonx/neosyringe/commit/630c5b5868e30d678c140aa8817c588c20bd8bcf))
* **unplugin:** init @djodjonx/neosyringe-plugin ([ff89e74](https://github.com/djodjonx/neosyringe/commit/ff89e744255f248638de4998eb9ab819ff80514b))


### Bug Fixes

* address all remaining code review issues ([2ce9310](https://github.com/djodjonx/neosyringe/commit/2ce9310ce3da4bb49d6ab9b540d7eee9a06aae94))
* address code review feedback ([75fe611](https://github.com/djodjonx/neosyringe/commit/75fe611c933e5ddce015a9c59296af85ea95a9ea))
* address PR review feedback (C2, C4, C5, C6, C7) ([05bd819](https://github.com/djodjonx/neosyringe/commit/05bd8193ebf825e9acbba9f3c41afd8a3a53d085))
* **cli,unplugin,core:** remove deprecated GraphValidator.validate() and report all errors ([e29df2c](https://github.com/djodjonx/neosyringe/commit/e29df2c271df8e39faa84c4166b0ea51d8499151))
* **core,lsp,unplugin:** fix type validation bugs and eliminate code duplication ([92fa8cd](https://github.com/djodjonx/neosyringe/commit/92fa8cd68debfcdcebb791e0e9c9165d628dba86))
* normalize sourceFileName paths for Windows ([4f6cb2c](https://github.com/djodjonx/neosyringe/commit/4f6cb2cb7b47ad4336bf63242c614f74aa4acf0d))
* **plugin:** generate all containers per file ([1a978c1](https://github.com/djodjonx/neosyringe/commit/1a978c1d56d3c0b83231651daeeafcc1a36a3ba0))
* **tests:** use source imports instead of published packages ([0f92646](https://github.com/djodjonx/neosyringe/commit/0f926468cc75aaa03eb53242c2eaa187aa9ce269))
* **unplugin:** track useInterface tokens in container-file branch ([477c6c5](https://github.com/djodjonx/neosyringe/commit/477c6c5c8ce9e08b0477f9ca9f30fd4efd069785))
* **unplugin:** update to use new Analyzer APIs ([0c6aab6](https://github.com/djodjonx/neosyringe/commit/0c6aab6b36eabe82dfed158e1a03c71fdcec26ba))


### Performance Improvements

* **unplugin:** cache per-file TypeScript programs to avoid redundant createProgram calls ([428dc29](https://github.com/djodjonx/neosyringe/commit/428dc294982367a2e878138cb7a713f9198a2af6))

## [0.3.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.3.0...neosyringe-plugin-v0.3.1) (2026-06-11)


### Dependencies

* bump @djodjonx/neosyringe-core to 2.2.2

## [0.3.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.2.1...neosyringe-plugin-v0.3.0) (2026-06-10)


### Features

* **plugin:** track generated container variable names ([534c1db](https://github.com/djodjonx/neosyringe/commit/534c1db8d6ab84f60112113aa8bed42d53ba2686))


### Bug Fixes

* normalize sourceFileName paths for Windows ([4f6cb2c](https://github.com/djodjonx/neosyringe/commit/4f6cb2cb7b47ad4336bf63242c614f74aa4acf0d))
* **plugin:** generate all containers per file ([1a978c1](https://github.com/djodjonx/neosyringe/commit/1a978c1d56d3c0b83231651daeeafcc1a36a3ba0))
* **unplugin:** track useInterface tokens in container-file branch ([477c6c5](https://github.com/djodjonx/neosyringe/commit/477c6c5c8ce9e08b0477f9ca9f30fd4efd069785))

## [0.2.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.2.0...neosyringe-plugin-v0.2.1) (2026-05-06)


### Bug Fixes

* address all remaining code review issues ([2ce9310](https://github.com/djodjonx/neosyringe/commit/2ce9310ce3da4bb49d6ab9b540d7eee9a06aae94))
* address code review feedback ([75fe611](https://github.com/djodjonx/neosyringe/commit/75fe611c933e5ddce015a9c59296af85ea95a9ea))
* address PR review feedback (C2, C4, C5, C6, C7) ([05bd819](https://github.com/djodjonx/neosyringe/commit/05bd8193ebf825e9acbba9f3c41afd8a3a53d085))


### Performance Improvements

* **unplugin:** cache per-file TypeScript programs to avoid redundant createProgram calls ([428dc29](https://github.com/djodjonx/neosyringe/commit/428dc294982367a2e878138cb7a713f9198a2af6))

## [0.2.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.1.0...neosyringe-plugin-v0.2.0) (2026-04-22)


### Features

* **example/nestjs:** replace webpack with ts-patch TypeScript transformer ([0891f3a](https://github.com/djodjonx/neosyringe/commit/0891f3a7970d760f4249759744a49e867b78ff76))
* **unplugin:** add TypeScript compiler transformer for ts-patch ([fb54297](https://github.com/djodjonx/neosyringe/commit/fb54297a3f7fecadd283f18191917a980db7d8c1))
* **unplugin:** expose ./transformer export path for ts-patch usage ([630c5b5](https://github.com/djodjonx/neosyringe/commit/630c5b5868e30d678c140aa8817c588c20bd8bcf))

## [0.1.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-plugin-v0.0.7...neosyringe-plugin-v0.1.0) (2026-04-21)


### Features

* **unplugin:** init @djodjonx/neosyringe-plugin ([ff89e74](https://github.com/djodjonx/neosyringe/commit/ff89e744255f248638de4998eb9ab819ff80514b))


### Bug Fixes

* **cli,unplugin,core:** remove deprecated GraphValidator.validate() and report all errors ([30b7c4d](https://github.com/djodjonx/neosyringe/commit/30b7c4dead1fb92d192f29ec60b652819514e0a6))
* **core,lsp,unplugin:** fix type validation bugs and eliminate code duplication ([92fa8cd](https://github.com/djodjonx/neosyringe/commit/92fa8cd68debfcdcebb791e0e9c9165d628dba86))
* **tests:** use source imports instead of published packages ([0f92646](https://github.com/djodjonx/neosyringe/commit/0f926468cc75aaa03eb53242c2eaa187aa9ce269))
* **unplugin:** update to use new Analyzer APIs ([0c6aab6](https://github.com/djodjonx/neosyringe/commit/0c6aab6b36eabe82dfed158e1a03c71fdcec26ba))

## 0.0.7

### Patch Changes

- Updated dependencies [14cb50c]
  - @djodjonx/neosyringe-core@1.3.0

## 0.0.6

### Patch Changes

- Updated dependencies
  - @djodjonx/neosyringe-core@1.2.0

## 0.0.5

### Patch Changes

- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @djodjonx/neosyringe-core@1.1.0

## 0.0.4

### Patch Changes

- Updated dependencies
  - @djodjonx/neosyringe-core@1.0.0

## 0.0.3

### Patch Changes

- afbcc52: fix dependencies versions in all packages published
- Updated dependencies [afbcc52]
  - @djodjonx/neosyringe-core@0.1.2

## 0.0.2

### Patch Changes

- Add MIT license to all packages and fix test imports to use source code instead of published packages. This ensures tests run against the actual source code in CI environments.
- Updated dependencies
  - @djodjonx/neosyringe-core@0.1.1

## 0.0.1

### Patch Changes

- # Initial Release & Internal Refactoring

  - **Encapsulated Factories:** Refactored the container generator to produce private factory methods inside the `NeoContainer` class instead of global functions.
  - **API Cleanup:** Removed the unused `createChildContainer` method from the `Container` interface and generated code.
  - **Branding:** Standardized the brand name to **NeoSyringe** across all packages and documentation.
  - **Internal:** Standardized package imports and fixed internal resolution issues.

- Updated dependencies
  - @djodjonx/neosyringe-core@0.1.0
