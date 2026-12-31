# @djodjonx/neosyringe-cli

## [0.11.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.10.0...neosyringe-cli-v0.11.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **core:** [MG-71] find partials and parents by identity in the capture check

### Bug Fixes

* **core:** [MG-71] find partials and parents by identity in the capture check ([647684c](https://github.com/djodjonx/neosyringe/commit/647684cb57290bfe9c440e8aad2765d011bb24f3))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.6.0
    * @djodjonx/neosyringe-plugin bumped to 0.13.0
    * @djodjonx/neosyringe-ui bumped to 0.4.5

## [0.10.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.9.0...neosyringe-cli-v0.10.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **core:** [MG-68] refuse a disposable transient captured through a nested partial
* **core:** [MG-67] refuse a provider or resolve argument with no value at run time

### Bug Fixes

* **core:** [MG-67] refuse a provider or resolve argument with no value at run time ([3c19420](https://github.com/djodjonx/neosyringe/commit/3c19420a9f79d33d2b953e6ceffa893fb6a0bf88))
* **core:** [MG-68] refuse a disposable transient captured through a nested partial ([12b1abd](https://github.com/djodjonx/neosyringe/commit/12b1abdfec9813120aeb3d6963732680bbe4770f))
* **core:** name type-only arguments, accept shorthand members ([#637](https://github.com/djodjonx/neosyringe/issues/637)) ([095fc6a](https://github.com/djodjonx/neosyringe/commit/095fc6abf88d072ed48905b520332ba95564092e))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.5.0
    * @djodjonx/neosyringe-plugin bumped to 0.12.0
    * @djodjonx/neosyringe-ui bumped to 0.4.4

## [0.9.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.8.0...neosyringe-cli-v0.9.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* **core:** [MG-66] read the partials of a container at every depth (#629, #628)
* **core:** [MG-65] refuse a property token that does not fit its constructor parameter
* **plugin:** [MG-64] a wrong scope value stops a tsc build and neosyringe-check build ([#579](https://github.com/djodjonx/neosyringe/issues/579))
* **core:** [MG-63] resolve through the factory context, list the token in dependencies and, when another container registers it, make that container the parent with useContainer.
* **core:** [MG-62] import the class as a value, and export it as a value when a module gives it as a type only.
* **core:** [MG-61] refuse resolveAll of a token registered without multi

### Bug Fixes

* **cli:** ask the deno of the PATH and read deno.lock in doctor ([#594](https://github.com/djodjonx/neosyringe/issues/594)) ([4b1adf2](https://github.com/djodjonx/neosyringe/commit/4b1adf2b43078447a0b1f3947706830aafc13da0))
* **cli:** keep the Node report of doctor with a node_modules above the deno.json ([#594](https://github.com/djodjonx/neosyringe/issues/594)) ([42ddc1c](https://github.com/djodjonx/neosyringe/commit/42ddc1c36277e187b447812a4da1b793b1095944))
* **cli:** take a folder as project and refuse a lone manifest option ([#595](https://github.com/djodjonx/neosyringe/issues/595)) ([d3500e3](https://github.com/djodjonx/neosyringe/commit/d3500e3e6626b5dbef9ab2289307c371e7a99dcc))
* **core:** [MG-61] refuse resolveAll of a token registered without multi ([2d7e690](https://github.com/djodjonx/neosyringe/commit/2d7e690143f4f0474fc9d479778d38333878c2be))
* **core:** [MG-62] refuse a class imported as a type only at its registration ([866800a](https://github.com/djodjonx/neosyringe/commit/866800aadedff56b1dfa5fe9c817e0724e1e3446))
* **core:** [MG-63] refuse resolve on an imported container in a factory ([0b4df49](https://github.com/djodjonx/neosyringe/commit/0b4df49dd2502031df5c6b11ca54ebc4af6fd5c3))
* **core:** [MG-65] refuse a property token that does not fit its constructor parameter ([783f780](https://github.com/djodjonx/neosyringe/commit/783f780802e981a251220a154301baf7f517f56b))
* **core:** [MG-66] read the partials of a container at every depth ([#629](https://github.com/djodjonx/neosyringe/issues/629), [#628](https://github.com/djodjonx/neosyringe/issues/628)) ([5fdc081](https://github.com/djodjonx/neosyringe/commit/5fdc0812173bf17d90d11d2ba15660d0b8a52d29))
* **core:** a mock set or cleared on a parent reaches its children ([74e5f34](https://github.com/djodjonx/neosyringe/commit/74e5f342a2d878aec141537f2dd823f5e9633766))
* **core:** carry the marks of generated text beside the edits of a plan ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([2db43b7](https://github.com/djodjonx/neosyringe/commit/2db43b790ad99ebf5ecefab7e258defe7d399ccf))
* **core:** the fix of a useValue list read says to register a factory ([#577](https://github.com/djodjonx/neosyringe/issues/577)) ([42e0dda](https://github.com/djodjonx/neosyringe/commit/42e0dda3ae1fb6b5c5686d287c8f026059a3744d))
* **plugin:** [MG-64] a wrong scope value stops a tsc build and neosyringe-check build ([#579](https://github.com/djodjonx/neosyringe/issues/579)) ([a128c72](https://github.com/djodjonx/neosyringe/commit/a128c721ba4c0f2a94f93c37f51ed07114440792))
* **unplugin:** a type error of a rewritten file is given at its source ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([797f0bc](https://github.com/djodjonx/neosyringe/commit/797f0bcced6e2be7b3879f167e7e64448b58e050))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.4.0
    * @djodjonx/neosyringe-plugin bumped to 0.11.0
    * @djodjonx/neosyringe-ui bumped to 0.4.3

## [0.8.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.7.0...neosyringe-cli-v0.8.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* **generator:** [MG-53] call the function of a partial when a copy of it would lose a name
* **core:** [MG-55] refuse linked built declarations with no manifest in every tool
* **core:** [MG-56] a container reports the refused registrations of the partials it extends
* **core:** [MG-57] a generic class token stands for its default type arguments
* **core:** [MG-58] check a provider against a token held by a const or an object
* **core:** [MG-59] a class token is answered from the reads of its container
* **core:** [MG-60] a test override in either spelling of a class reaches every consumer

### Bug Fixes

* **cli:** print the Mermaid diagrams as Markdown blocks with service names ([941b4bd](https://github.com/djodjonx/neosyringe/commit/941b4bd31f88c882e917f2501ae3de0b776c6e02))
* **cli:** state that a minor version of the check can refuse more code ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-55] refuse linked built declarations with no manifest in every tool ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-56] a container reports the refused registrations of the partials it extends ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-57] a generic class token stands for its default type arguments ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-58] check a provider against a token held by a const or an object ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-59] a class token is answered from the reads of its container ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-60] a test override in either spelling of a class reaches every consumer ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** name the container of a missing resolve by its name or its variable, not by its key ([7cd9df8](https://github.com/djodjonx/neosyringe/commit/7cd9df84c03392bcb5ed4148e1ab2dc9bf4ef32a))
* **generator:** [MG-53] call the function of a partial when a copy of it would lose a name ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **generator:** name a file with its extension where tsc needs it ([e42e214](https://github.com/djodjonx/neosyringe/commit/e42e214139ed695acba98661b0f34917946b03fc))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.3.0
    * @djodjonx/neosyringe-plugin bumped to 0.10.0
    * @djodjonx/neosyringe-ui bumped to 0.4.2

## [0.7.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.6.0...neosyringe-cli-v0.7.0) (2026-12-25)


### Features

* **types:** accept an abstract class where a token is read ([97c22d4](https://github.com/djodjonx/neosyringe/commit/97c22d4cc06582ab8920844ac55af4f71a2ef5e0))


### Bug Fixes

* **lint:** run the type-aware rules the configuration lists ([2e2d4aa](https://github.com/djodjonx/neosyringe/commit/2e2d4aa7f670f6ae919fc50a9d43b653676fd7d4))
* **packaging:** true CLI samples, README links that open and Node 22.12 as the one minimum ([cc59045](https://github.com/djodjonx/neosyringe/commit/cc5904594482ee2458e12660c9779b0729f5b007))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.2.0
    * @djodjonx/neosyringe-plugin bumped to 0.9.0
    * @djodjonx/neosyringe-ui bumped to 0.4.1

## [0.6.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.5.0...neosyringe-cli-v0.6.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* **core:** analysis errors carry plain origin, line and character
* **core:** the generator reads plain data and imports no compiler
* **core:** the analysis takes its root and validation from an AnalysisContext

### Features

* **binding:** pick the compiler binding by TypeScript version, 7.1 is native and supported ([34acbf8](https://github.com/djodjonx/neosyringe/commit/34acbf880825b5e49df910cc8060981fd6227c65))
* **cli:** neosyringe-check build compiles a tsc-only project on TypeScript 7.1.2 ([614a89f](https://github.com/djodjonx/neosyringe/commit/614a89f5d27553d454510dc06ca3d664f58a5dde))
* **core:** read a project of a deno.json, imports resolved as Deno resolves them ([#418](https://github.com/djodjonx/neosyringe/issues/418)) ([7a22554](https://github.com/djodjonx/neosyringe/commit/7a225540e4b1206aef82f8ebd831c5bf6497bb90))
* **core:** read configs, modules and files through the compiler binding ([8f0f74e](https://github.com/djodjonx/neosyringe/commit/8f0f74e3befdc4fbebb2e15af2c27bfd9190f436))


### Bug Fixes

* **cli:** name the binding in doctor and read the tsconfig and the manifest on TypeScript 7.1 ([c5813b0](https://github.com/djodjonx/neosyringe/commit/c5813b01f6c46a1cdeab7ecbaaaae669407f0807))
* **cli:** read the tokens manifest with the binding in use ([313c80e](https://github.com/djodjonx/neosyringe/commit/313c80e0d790a1e639177e1b2888e1c2023e8909))
* **cli:** wait for the compiler processes to exit before a command returns ([#394](https://github.com/djodjonx/neosyringe/issues/394)) ([6e5cec0](https://github.com/djodjonx/neosyringe/commit/6e5cec04b3d5bbb4bbdbe1bd2a6caf0184c0c730))
* **core:** a watch build recovers from a dead compiler process ([#387](https://github.com/djodjonx/neosyringe/issues/387)) ([705490e](https://github.com/djodjonx/neosyringe/commit/705490ec6c5a6ef755a0bee9957560a400c0d591))
* **core:** build library-typed tokens and computed markers on TypeScript 7.1 ([#386](https://github.com/djodjonx/neosyringe/issues/386)) ([9765999](https://github.com/djodjonx/neosyringe/commit/9765999ee0f2ac1734f8cc5ad564239916fd9c61))
* **core:** name a supported TypeScript version on Bun and Deno ([#416](https://github.com/djodjonx/neosyringe/issues/416)) ([16d46be](https://github.com/djodjonx/neosyringe/commit/16d46be5ba23f0cd743ef9726684763e1b513749))
* **core:** refuse a TypeScript 7 the native binding cannot read, with a clear message ([49c57fe](https://github.com/djodjonx/neosyringe/commit/49c57fe8bd6163eb297edcce633519d91ff3e1b3))
* **examples:** the tsc example builds with its TypeScript and installs on 7.1 ([#391](https://github.com/djodjonx/neosyringe/issues/391)) ([ce129b4](https://github.com/djodjonx/neosyringe/commit/ce129b4a5dc3846360bba1476d303f9d866dd4c9))
* **neosyringe:** name every route in the missing-plugin error, state adopter facts ([#392](https://github.com/djodjonx/neosyringe/issues/392)) ([c7c9994](https://github.com/djodjonx/neosyringe/commit/c7c9994fb7a4cd41cd34c3e6ceb53e649705327c))
* **unplugin:** the replacement of a dead session reads the roots of the project again ([#387](https://github.com/djodjonx/neosyringe/issues/387)) ([909d221](https://github.com/djodjonx/neosyringe/commit/909d221bcda28c6e60fc6f42cbf0c64686692dee))


### Code Refactoring

* **core:** analysis errors carry plain origin, line and character ([2c1e110](https://github.com/djodjonx/neosyringe/commit/2c1e1100f6c2b34e146c617f3e17a3e911302085))
* **core:** the analysis takes its root and validation from an AnalysisContext ([7eb844b](https://github.com/djodjonx/neosyringe/commit/7eb844b5afdecb107fb205a864319ca0f4ea87d9))
* **core:** the generator reads plain data and imports no compiler ([efc3338](https://github.com/djodjonx/neosyringe/commit/efc333810dd20ad88721507bebc740a2887e92b2))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.1.0
    * @djodjonx/neosyringe-plugin bumped to 0.8.0
    * @djodjonx/neosyringe-ui bumped to 0.4.0

## [0.5.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.4.1...neosyringe-cli-v0.5.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* **ci:** [MG-31] drop Node 20, test Node 22, 24 and 26, require node >=22
* **ui:** [MG-28] ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150))
* **core:** [MG-27] refuse an abstract class the container would instantiate ([#148](https://github.com/djodjonx/neosyringe/issues/148))
* **core:** [MG-26] refuse a token type declared by two versions of one package ([#143](https://github.com/djodjonx/neosyringe/issues/143))
* **core:** [MG-25] report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130))
* **cli:** [MG-24] fail graph exports on an invalid graph and keep stdout clean ([#129](https://github.com/djodjonx/neosyringe/issues/129))
* **cli:** [MG-23] reject unknown arguments and flags without a value ([#127](https://github.com/djodjonx/neosyringe/issues/127))
* **core:** [MG-16] stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117))
* **core:** [MG-15] report a container that is not assigned to a variable in the CLI and the editor ([#116](https://github.com/djodjonx/neosyringe/issues/116))
* **cli:** [MG-14] fail the check when no file or container was analysed ([#115](https://github.com/djodjonx/neosyringe/issues/115))
* **cli:** [MG-01] the text report prints one block for each error, with its code and its fix ([#64](https://github.com/djodjonx/neosyringe/issues/64))

### Features

* **ci:** drop Node 20, test Node 22, 24 and 26, require node &gt;=22 ([5021650](https://github.com/djodjonx/neosyringe/commit/50216503bad398754ef28dd9d6ced1fcbef28e3e))
* **core:** stable diagnostics, retention report and explain command (T19) ([#50](https://github.com/djodjonx/neosyringe/issues/50)) ([fc0bbb9](https://github.com/djodjonx/neosyringe/commit/fc0bbb9a87bed0ec123aa9630f992a4cc78a49bc))
* support TypeScript 6 in the plugin, the CLI and the editor ([#133](https://github.com/djodjonx/neosyringe/issues/133)) ([32dd7ce](https://github.com/djodjonx/neosyringe/commit/32dd7ce945a064ca9565eb267a40c6304d697d6a))


### Bug Fixes

* **ci:** raise the coverage thresholds of the seven packages to their measured floor ([d7eddf5](https://github.com/djodjonx/neosyringe/commit/d7eddf5d3da7ddcdc88a0058409d150a77da5ea3))
* **ci:** repair Windows paths, checkout and archive validation ([#63](https://github.com/djodjonx/neosyringe/issues/63)) ([d8dfed3](https://github.com/djodjonx/neosyringe/commit/d8dfed3b98a585999d596aed45e40ef9dd94372d))
* **cli:** fail graph exports on an invalid graph and keep stdout clean ([#129](https://github.com/djodjonx/neosyringe/issues/129)) ([601b73e](https://github.com/djodjonx/neosyringe/commit/601b73edbdeee63a2abda7405376042f7a812a12))
* **cli:** fail the check when no file or container was analysed ([#115](https://github.com/djodjonx/neosyringe/issues/115)) ([e9cf2b2](https://github.com/djodjonx/neosyringe/commit/e9cf2b2ca3ae87e4e19cf6178b43ee2dc558c49a))
* **cli:** reject unknown arguments and flags without a value ([#127](https://github.com/djodjonx/neosyringe/issues/127)) ([a6c058f](https://github.com/djodjonx/neosyringe/commit/a6c058fdbb1a8595f9d6c605202f8e7fd43bcafe))
* **cli:** write complete output when stdout is a pipe ([#128](https://github.com/djodjonx/neosyringe/issues/128)) ([ddb9d94](https://github.com/djodjonx/neosyringe/commit/ddb9d941c57ac0db65d4c76c30d2848ed41502fa))
* **core:** qualify package distribution and publish token manifests between packages (T15) ([#45](https://github.com/djodjonx/neosyringe/issues/45)) ([a324a56](https://github.com/djodjonx/neosyringe/commit/a324a56215277d3a6a2c913f3eb104d11f5d46c9))
* **core:** refuse a token type declared by two versions of one package ([#143](https://github.com/djodjonx/neosyringe/issues/143)) ([33f7f18](https://github.com/djodjonx/neosyringe/commit/33f7f18eaae423b8652f9812ff85a943dbe88861))
* **core:** refuse an abstract class the container would instantiate ([#148](https://github.com/djodjonx/neosyringe/issues/148)) ([47de1ee](https://github.com/djodjonx/neosyringe/commit/47de1eeb7c4ba93b15fa3e3207126a8aa5fcbec2))
* **core:** report a container that is not assigned to a variable in the CLI and the editor ([#116](https://github.com/djodjonx/neosyringe/issues/116)) ([f307c2a](https://github.com/djodjonx/neosyringe/commit/f307c2adcaeeb3f0559eb6a8639a5cbc05d3af66))
* **core:** report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130)) ([b0a331a](https://github.com/djodjonx/neosyringe/commit/b0a331acddc3c138155942e5f978ee9fb5e668ea))
* **core:** stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117)) ([a06beb6](https://github.com/djodjonx/neosyringe/commit/a06beb6e453052a69dee2e026eff37c2664563bd))
* preserve generated token types and qualify exact release archives ([#65](https://github.com/djodjonx/neosyringe/issues/65)) ([5ba3347](https://github.com/djodjonx/neosyringe/commit/5ba3347a74a9cc6b49780dc436949d76093e232a))
* **release:** publish npm packages with a valid provenance statement ([#111](https://github.com/djodjonx/neosyringe/issues/111)) ([3a81fd6](https://github.com/djodjonx/neosyringe/commit/3a81fd6adc4ae874f503340731b43c77009fa55d))
* **ui:** ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150)) ([76f787c](https://github.com/djodjonx/neosyringe/commit/76f787cf2bc2c953d788241d8455929cc35d9803))
* **unplugin:** one compilation session for plugin, transformer and CLI (T11) ([#40](https://github.com/djodjonx/neosyringe/issues/40)) ([d02a5da](https://github.com/djodjonx/neosyringe/commit/d02a5da1498a7fa4d6bffba773eff9f5584021d0))
* **unplugin:** recognise NeoSyringe markers by symbol provenance (T01) ([#35](https://github.com/djodjonx/neosyringe/issues/35)) ([f997f0f](https://github.com/djodjonx/neosyringe/commit/f997f0f253d7ba703ce8982fe57f48d5b3932282))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.0.0
    * @djodjonx/neosyringe-ui bumped to 0.3.0

## [0.4.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.4.0...neosyringe-cli-v0.4.1) (2026-09-12)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-ui bumped to 0.2.1

## [0.4.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.3.0...neosyringe-cli-v0.4.0) (2026-09-12)


### Features

* **cli:** add --graph and --mermaid export flags ([5554129](https://github.com/djodjonx/neosyringe/commit/5554129bd466ab29666ed423448410c6399cfe8e))
* graph visualization (UI package, CLI export, Vite devtools, VSCode extension) ([0d1ea7d](https://github.com/djodjonx/neosyringe/commit/0d1ea7db51680777fc3ab63742ead9c70d3a90d4))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-ui bumped to 0.2.0

## [0.3.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.2.5...neosyringe-cli-v0.3.0) (2026-09-12)


### Features

* **cli:** add --json output for CI integration ([562995e](https://github.com/djodjonx/neosyringe/commit/562995e66a5835a6d976e44775d38e0d901f3f81))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.2.0

## [0.2.5](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.2.4...neosyringe-cli-v0.2.5) (2026-09-11)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.2

## [0.2.4](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.2.3...neosyringe-cli-v0.2.4) (2026-09-11)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.1

## [0.2.3](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.2.2...neosyringe-cli-v0.2.3) (2026-06-15)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.0

## [0.2.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.2.1...neosyringe-cli-v0.2.2) (2026-06-12)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.0.1

## [0.2.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.2.0...neosyringe-cli-v0.2.1) (2026-06-11)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.0.0

## [0.2.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.1.2...neosyringe-cli-v0.2.0) (2026-06-11)


### Features

* **cli:** init @djodjonx/neosyringe-cli ([dae65c3](https://github.com/djodjonx/neosyringe/commit/dae65c3f37948148aa04ef7dfbee91dd1a77a396))
* **lsp:** detect multiple errors simultaneously ([a54f7ad](https://github.com/djodjonx/neosyringe/commit/a54f7adb21b9f6802145a49b00ebd2a563506405))


### Bug Fixes

* address all 15 code review issues ([d66a26a](https://github.com/djodjonx/neosyringe/commit/d66a26af5be3de7e5e4ce521eb689a9fcdf155c7))
* **cli,unplugin,core:** remove deprecated GraphValidator.validate() and report all errors ([e29df2c](https://github.com/djodjonx/neosyringe/commit/e29df2c271df8e39faa84c4166b0ea51d8499151))
* **errors:** normalize missing-injection message and add error reference doc ([c79e2d4](https://github.com/djodjonx/neosyringe/commit/c79e2d40997ae4bf8ec79c6991912cd645de58ee))
* **tests:** use source imports instead of published packages ([0f92646](https://github.com/djodjonx/neosyringe/commit/0f926468cc75aaa03eb53242c2eaa187aa9ce269))

## [0.1.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.1.1...neosyringe-cli-v0.1.2) (2026-06-11)


### Dependencies

* bump @djodjonx/neosyringe-core to 2.2.2

## [0.1.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.1.0...neosyringe-cli-v0.1.1) (2026-05-06)


### Bug Fixes

* address all 15 code review issues ([d66a26a](https://github.com/djodjonx/neosyringe/commit/d66a26af5be3de7e5e4ce521eb689a9fcdf155c7))

## [0.1.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.0.7...neosyringe-cli-v0.1.0) (2026-04-21)


### Features

* **cli:** init @djodjonx/neosyringe-cli ([dae65c3](https://github.com/djodjonx/neosyringe/commit/dae65c3f37948148aa04ef7dfbee91dd1a77a396))
* **lsp:** detect multiple errors simultaneously ([a54f7ad](https://github.com/djodjonx/neosyringe/commit/a54f7adb21b9f6802145a49b00ebd2a563506405))


### Bug Fixes

* **cli,unplugin,core:** remove deprecated GraphValidator.validate() and report all errors ([30b7c4d](https://github.com/djodjonx/neosyringe/commit/30b7c4dead1fb92d192f29ec60b652819514e0a6))
* **errors:** normalize missing-injection message and add error reference doc ([82c0606](https://github.com/djodjonx/neosyringe/commit/82c060606347c42321df32b41a5eb3b37061a4c8))
* **tests:** use source imports instead of published packages ([0f92646](https://github.com/djodjonx/neosyringe/commit/0f926468cc75aaa03eb53242c2eaa187aa9ce269))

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
