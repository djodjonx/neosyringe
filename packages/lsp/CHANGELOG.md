# @djodjonx/neosyringe-lsp

## [0.10.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.10.0...neosyringe-lsp-v0.10.1) (2026-12-31)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.6.0

## [0.10.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.9.0...neosyringe-lsp-v0.10.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **core:** [MG-67] refuse a provider or resolve argument with no value at run time

### Bug Fixes

* **core:** [MG-67] refuse a provider or resolve argument with no value at run time ([3c19420](https://github.com/djodjonx/neosyringe/commit/3c19420a9f79d33d2b953e6ceffa893fb6a0bf88))
* **core:** name type-only arguments, accept shorthand members ([#637](https://github.com/djodjonx/neosyringe/issues/637)) ([095fc6a](https://github.com/djodjonx/neosyringe/commit/095fc6abf88d072ed48905b520332ba95564092e))
* **lsp:** draw a captured transient on the extends element that brings the singleton ([#655](https://github.com/djodjonx/neosyringe/issues/655)) ([c875ece](https://github.com/djodjonx/neosyringe/commit/c875ecec8ba2ca0b5d634ef903827c315c5b1497))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.5.0

## [0.9.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.8.0...neosyringe-lsp-v0.9.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* **core:** [MG-66] read the partials of a container at every depth (#629, #628)
* **core:** [MG-65] refuse a property token that does not fit its constructor parameter
* **plugin:** [MG-64] a wrong scope value stops a tsc build and neosyringe-check build ([#579](https://github.com/djodjonx/neosyringe/issues/579))
* **core:** [MG-63] resolve through the factory context, list the token in dependencies and, when another container registers it, make that container the parent with useContainer.
* **core:** [MG-62] import the class as a value, and export it as a value when a module gives it as a type only.
* **core:** [MG-61] refuse resolveAll of a token registered without multi

### Bug Fixes

* **core:** [MG-61] refuse resolveAll of a token registered without multi ([2d7e690](https://github.com/djodjonx/neosyringe/commit/2d7e690143f4f0474fc9d479778d38333878c2be))
* **core:** [MG-62] refuse a class imported as a type only at its registration ([866800a](https://github.com/djodjonx/neosyringe/commit/866800aadedff56b1dfa5fe9c817e0724e1e3446))
* **core:** [MG-63] refuse resolve on an imported container in a factory ([0b4df49](https://github.com/djodjonx/neosyringe/commit/0b4df49dd2502031df5c6b11ca54ebc4af6fd5c3))
* **core:** [MG-65] refuse a property token that does not fit its constructor parameter ([783f780](https://github.com/djodjonx/neosyringe/commit/783f780802e981a251220a154301baf7f517f56b))
* **core:** [MG-66] read the partials of a container at every depth ([#629](https://github.com/djodjonx/neosyringe/issues/629), [#628](https://github.com/djodjonx/neosyringe/issues/628)) ([5fdc081](https://github.com/djodjonx/neosyringe/commit/5fdc0812173bf17d90d11d2ba15660d0b8a52d29))
* **core:** a token call over a broken import is refused at the import ([#583](https://github.com/djodjonx/neosyringe/issues/583)) ([efd3b55](https://github.com/djodjonx/neosyringe/commit/efd3b5598b4dce32df882e41f9e19073d9e86398))
* **core:** the check reports the duplicates between partials that the build refuses ([5c92377](https://github.com/djodjonx/neosyringe/commit/5c92377da4903fb20ab15b1ca2094576f19edb0e))
* **core:** the fix of a useValue list read says to register a factory ([#577](https://github.com/djodjonx/neosyringe/issues/577)) ([42e0dda](https://github.com/djodjonx/neosyringe/commit/42e0dda3ae1fb6b5c5686d287c8f026059a3744d))
* **plugin:** [MG-64] a wrong scope value stops a tsc build and neosyringe-check build ([#579](https://github.com/djodjonx/neosyringe/issues/579)) ([a128c72](https://github.com/djodjonx/neosyringe/commit/a128c721ba4c0f2a94f93c37f51ed07114440792))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.4.0

## [0.8.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.7.0...neosyringe-lsp-v0.8.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* **generator:** [MG-53] call the function of a partial when a copy of it would lose a name
* **core:** [MG-55] refuse linked built declarations with no manifest in every tool
* **core:** [MG-56] a container reports the refused registrations of the partials it extends
* **core:** [MG-57] a generic class token stands for its default type arguments
* **core:** [MG-58] check a provider against a token held by a const or an object
* **core:** [MG-59] a class token is answered from the reads of its container
* **core:** [MG-60] a test override in either spelling of a class reaches every consumer

### Bug Fixes

* **cli:** state that a minor version of the check can refuse more code ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-55] refuse linked built declarations with no manifest in every tool ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-56] a container reports the refused registrations of the partials it extends ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-57] a generic class token stands for its default type arguments ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-58] check a provider against a token held by a const or an object ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-59] a class token is answered from the reads of its container ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **core:** [MG-60] a test override in either spelling of a class reaches every consumer ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))
* **generator:** [MG-53] call the function of a partial when a copy of it would lose a name ([0680f63](https://github.com/djodjonx/neosyringe/commit/0680f639834e49fcbf962afd09a6032a0249591e))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.3.0

## [0.7.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.6.0...neosyringe-lsp-v0.7.0) (2026-12-25)


### ⚠ BREAKING CHANGES

* **core:** a registration whose provider class is an import that names no module passed the build, and is now refused.

### Bug Fixes

* **core:** [MG-51] name the unresolved import a registration needs in a tsconfig project ([e6e9606](https://github.com/djodjonx/neosyringe/commit/e6e9606f3c3dca415dfce4106386f8a10121449f))
* **packaging:** true CLI samples, README links that open and Node 22.12 as the one minimum ([cc59045](https://github.com/djodjonx/neosyringe/commit/cc5904594482ee2458e12660c9779b0729f5b007))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.2.0

## [0.6.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.5.0...neosyringe-lsp-v0.6.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* **core:** analysis errors carry plain origin, line and character
* **core:** the analysis takes its root and validation from an AnalysisContext
* **core:** import from @djodjonx/neosyringe-core/analyzer, /generator and /context only the names listed in scripts/ci/lib/core-exports.json. The six names ConfigCollector, HashUtils, NormalizedDiagnostic, analysisCounters, memberKindOf and normalizeDiagnostic come from @djodjonx/neosyringe-core/testing.

### Features

* **binding:** pick the compiler binding by TypeScript version, 7.1 is native and supported ([34acbf8](https://github.com/djodjonx/neosyringe/commit/34acbf880825b5e49df910cc8060981fd6227c65))
* **core:** open a project through CompilerSession and key the plugin caches on its revision ([a02748b](https://github.com/djodjonx/neosyringe/commit/a02748b111531ed4b284279785ccc36e67c3bc6a))
* **core:** read configs, modules and files through the compiler binding ([8f0f74e](https://github.com/djodjonx/neosyringe/commit/8f0f74e3befdc4fbebb2e15af2c27bfd9190f436))


### Bug Fixes

* **core:** refuse a TypeScript 7 the native binding cannot read, with a clear message ([49c57fe](https://github.com/djodjonx/neosyringe/commit/49c57fe8bd6163eb297edcce633519d91ff3e1b3))


### Code Refactoring

* **core:** analysis errors carry plain origin, line and character ([2c1e110](https://github.com/djodjonx/neosyringe/commit/2c1e1100f6c2b34e146c617f3e17a3e911302085))
* **core:** export an explicit list of names ([97a85f7](https://github.com/djodjonx/neosyringe/commit/97a85f7d2a64321f861446a427288352dd2832ca))
* **core:** the analysis takes its root and validation from an AnalysisContext ([7eb844b](https://github.com/djodjonx/neosyringe/commit/7eb844b5afdecb107fb205a864319ca0f4ea87d9))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.1.0

## [0.5.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.4.6...neosyringe-lsp-v0.5.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* **ci:** [MG-31] drop Node 20, test Node 22, 24 and 26, require node >=22
* [MG-29] give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152))
* **core:** [MG-25] report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130))
* **unplugin:** [MG-22] report transformer errors as TypeScript diagnostics ([#124](https://github.com/djodjonx/neosyringe/issues/124))
* **core:** [MG-16] stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117))
* **core:** [MG-15] report a container that is not assigned to a variable in the CLI and the editor ([#116](https://github.com/djodjonx/neosyringe/issues/116))

### Features

* **ci:** drop Node 20, test Node 22, 24 and 26, require node &gt;=22 ([5021650](https://github.com/djodjonx/neosyringe/commit/50216503bad398754ef28dd9d6ced1fcbef28e3e))
* **core:** stable diagnostics, retention report and explain command (T19) ([#50](https://github.com/djodjonx/neosyringe/issues/50)) ([fc0bbb9](https://github.com/djodjonx/neosyringe/commit/fc0bbb9a87bed0ec123aa9630f992a4cc78a49bc))
* support TypeScript 6 in the plugin, the CLI and the editor ([#133](https://github.com/djodjonx/neosyringe/issues/133)) ([32dd7ce](https://github.com/djodjonx/neosyringe/commit/32dd7ce945a064ca9565eb267a40c6304d697d6a))
* **lsp:** give each diagnostic its dependency chain and its fix as related information ([#64](https://github.com/djodjonx/neosyringe/issues/64))


### Bug Fixes

* **ci:** raise the coverage thresholds of the seven packages to their measured floor ([d7eddf5](https://github.com/djodjonx/neosyringe/commit/d7eddf5d3da7ddcdc88a0058409d150a77da5ea3))
* **ci:** repair Windows paths, checkout and archive validation ([#63](https://github.com/djodjonx/neosyringe/issues/63)) ([d8dfed3](https://github.com/djodjonx/neosyringe/commit/d8dfed3b98a585999d596aed45e40ef9dd94372d))
* **core:** canonical token identity without silent collision (T02) ([#37](https://github.com/djodjonx/neosyringe/issues/37)) ([c8be9d5](https://github.com/djodjonx/neosyringe/commit/c8be9d5e65f8fd170ba7bfd65e8aff3b9047913b))
* **core:** one constructor signature and registration graph for both analysis paths (T04) ([#38](https://github.com/djodjonx/neosyringe/issues/38)) ([a6f51ed](https://github.com/djodjonx/neosyringe/commit/a6f51edc48113263bd10c056008e8b29727834ec))
* **core:** report a container that is not assigned to a variable in the CLI and the editor ([#116](https://github.com/djodjonx/neosyringe/issues/116)) ([f307c2a](https://github.com/djodjonx/neosyringe/commit/f307c2adcaeeb3f0559eb6a8639a5cbc05d3af66))
* **core:** report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130)) ([b0a331a](https://github.com/djodjonx/neosyringe/commit/b0a331acddc3c138155942e5f978ee9fb5e668ea))
* **core:** stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117)) ([a06beb6](https://github.com/djodjonx/neosyringe/commit/a06beb6e453052a69dee2e026eff37c2664563bd))
* **core:** validate factory dependencies in the graph and limit the factory context (T05) ([#39](https://github.com/djodjonx/neosyringe/issues/39)) ([3ad0be1](https://github.com/djodjonx/neosyringe/commit/3ad0be187bb61e5dc6bb7f858f355b4e41b1a105))
* **core:** validate resolve and resolveAll against the container each call targets (T06) ([#42](https://github.com/djodjonx/neosyringe/issues/42)) ([cfc9347](https://github.com/djodjonx/neosyringe/commit/cfc9347e996cfefba63a874fe9c5c79a27801d83))
* give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152)) ([ed04d33](https://github.com/djodjonx/neosyringe/commit/ed04d336e38af2d51198e0a96e2af853ce4b4376))
* **release:** publish npm packages with a valid provenance statement ([#111](https://github.com/djodjonx/neosyringe/issues/111)) ([3a81fd6](https://github.com/djodjonx/neosyringe/commit/3a81fd6adc4ae874f503340731b43c77009fa55d))
* **unplugin:** report transformer errors as TypeScript diagnostics ([#124](https://github.com/djodjonx/neosyringe/issues/124)) ([73df310](https://github.com/djodjonx/neosyringe/commit/73df310a113a4cd1d8aff29c5ff015c960f7b4f3))


### Performance Improvements

* **lsp:** skip the project analysis for files without container calls ([#149](https://github.com/djodjonx/neosyringe/issues/149)) ([d1be754](https://github.com/djodjonx/neosyringe/commit/d1be7543af2ae2601d82ecd54bbfe43c3190e3cc))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.0.0

## [0.4.6](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.4.5...neosyringe-lsp-v0.4.6) (2026-09-12)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.2.0

## [0.4.5](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.4.4...neosyringe-lsp-v0.4.5) (2026-09-11)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.2

## [0.4.4](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.4.3...neosyringe-lsp-v0.4.4) (2026-09-11)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.1

## [0.4.3](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.4.2...neosyringe-lsp-v0.4.3) (2026-06-15)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.1.0

## [0.4.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.4.1...neosyringe-lsp-v0.4.2) (2026-06-12)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.0.1

## [0.4.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.4.0...neosyringe-lsp-v0.4.1) (2026-06-11)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 3.0.0

## [0.4.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.3.4...neosyringe-lsp-v0.4.0) (2026-06-11)


### Features

* **lsp:** add LSPLogger class with performance optimizations ([27f3397](https://github.com/djodjonx/neosyringe/commit/27f3397f225d4a19ff70b6c02fe7d4c8f1aaa753))
* **lsp:** detect multiple errors simultaneously ([a54f7ad](https://github.com/djodjonx/neosyringe/commit/a54f7adb21b9f6802145a49b00ebd2a563506405))
* **lsp:** init @djodjonx/neosyringe-lsp ([01f8e0b](https://github.com/djodjonx/neosyringe/commit/01f8e0b4e0df85340ad541ae29b26436f4fbfd8f))
* **lsp:** integrate new validators for comprehensive error reporting ([1564bd9](https://github.com/djodjonx/neosyringe/commit/1564bd984706f142ee7ba22831e1c15748fea615))


### Bug Fixes

* address all 15 code review issues ([d66a26a](https://github.com/djodjonx/neosyringe/commit/d66a26af5be3de7e5e4ce521eb689a9fcdf155c7))
* address all remaining code review issues ([2ce9310](https://github.com/djodjonx/neosyringe/commit/2ce9310ce3da4bb49d6ab9b540d7eee9a06aae94))
* address code review feedback ([75fe611](https://github.com/djodjonx/neosyringe/commit/75fe611c933e5ddce015a9c59296af85ea95a9ea))
* address PR review feedback (C2, C4, C5, C6, C7) ([05bd819](https://github.com/djodjonx/neosyringe/commit/05bd8193ebf825e9acbba9f3c41afd8a3a53d085))
* **core,lsp,unplugin:** fix type validation bugs and eliminate code duplication ([92fa8cd](https://github.com/djodjonx/neosyringe/commit/92fa8cd68debfcdcebb791e0e9c9165d628dba86))
* **lsp,validators:** extend validators to cover multiInjections and valueErrors ([6200608](https://github.com/djodjonx/neosyringe/commit/6200608824c834ace8e95be99153670cde7dd18f))
* **lsp:** add IntelliJ IDEA compatibility ([4ca95c1](https://github.com/djodjonx/neosyringe/commit/4ca95c192c8caca893967365f17015c8ae9932d7))
* **lsp:** report missing dependency errors in IDE diagnostics ([8f7165e](https://github.com/djodjonx/neosyringe/commit/8f7165e7329b95eb87b544edfb96ecbbb4a4263f))
* **lsp:** update verbose tests to set NEO_SYRINGE_LSP_VERBOSE env var ([8bd723b](https://github.com/djodjonx/neosyringe/commit/8bd723bd817b00dadf0f7c90909dd0b7911fc37c))

## [0.3.4](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.3.3...neosyringe-lsp-v0.3.4) (2026-06-11)


### Dependencies

* bump @djodjonx/neosyringe-core to 2.2.2

## [0.3.3](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.3.2...neosyringe-lsp-v0.3.3) (2026-06-10)


### Bug Fixes

* **lsp:** update verbose tests to set NEO_SYRINGE_LSP_VERBOSE env var ([8bd723b](https://github.com/djodjonx/neosyringe/commit/8bd723bd817b00dadf0f7c90909dd0b7911fc37c))

## [0.3.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.3.1...neosyringe-lsp-v0.3.2) (2026-05-06)


### Bug Fixes

* address all 15 code review issues ([d66a26a](https://github.com/djodjonx/neosyringe/commit/d66a26af5be3de7e5e4ce521eb689a9fcdf155c7))
* address all remaining code review issues ([2ce9310](https://github.com/djodjonx/neosyringe/commit/2ce9310ce3da4bb49d6ab9b540d7eee9a06aae94))
* address code review feedback ([75fe611](https://github.com/djodjonx/neosyringe/commit/75fe611c933e5ddce015a9c59296af85ea95a9ea))
* address PR review feedback (C2, C4, C5, C6, C7) ([05bd819](https://github.com/djodjonx/neosyringe/commit/05bd8193ebf825e9acbba9f3c41afd8a3a53d085))

## [0.3.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.3.0...neosyringe-lsp-v0.3.1) (2026-04-22)


### Bug Fixes

* **lsp:** report missing dependency errors in IDE diagnostics ([8f7165e](https://github.com/djodjonx/neosyringe/commit/8f7165e7329b95eb87b544edfb96ecbbb4a4263f))

## [0.3.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-lsp-v0.2.2...neosyringe-lsp-v0.3.0) (2026-04-21)


### Features

* **lsp:** add LSPLogger class with performance optimizations ([27f3397](https://github.com/djodjonx/neosyringe/commit/27f3397f225d4a19ff70b6c02fe7d4c8f1aaa753))
* **lsp:** detect multiple errors simultaneously ([a54f7ad](https://github.com/djodjonx/neosyringe/commit/a54f7adb21b9f6802145a49b00ebd2a563506405))
* **lsp:** init @djodjonx/neosyringe-lsp ([01f8e0b](https://github.com/djodjonx/neosyringe/commit/01f8e0b4e0df85340ad541ae29b26436f4fbfd8f))
* **lsp:** integrate new validators for comprehensive error reporting ([1564bd9](https://github.com/djodjonx/neosyringe/commit/1564bd984706f142ee7ba22831e1c15748fea615))


### Bug Fixes

* **core,lsp,unplugin:** fix type validation bugs and eliminate code duplication ([92fa8cd](https://github.com/djodjonx/neosyringe/commit/92fa8cd68debfcdcebb791e0e9c9165d628dba86))
* **lsp,validators:** extend validators to cover multiInjections and valueErrors ([bda8f23](https://github.com/djodjonx/neosyringe/commit/bda8f23d3f5a8a2b3e7ab306cf741e648539d472))
* **lsp:** add IntelliJ IDEA compatibility ([4ca95c1](https://github.com/djodjonx/neosyringe/commit/4ca95c192c8caca893967365f17015c8ae9932d7))

## 0.2.2

### Patch Changes

- Updated dependencies [14cb50c]
  - @djodjonx/neosyringe-core@1.3.0

## 0.2.1

### Patch Changes

- **Core: Major internal refactoring and improvements**

  - Refactor Analyzer: reduce codebase from 1070 to 447 lines (-58%)
  - Add specialized services for better code organization:
    - HashUtils: centralized hashing utilities
    - TokenResolverService: token resolution logic
    - ConfigParser: config parsing and validation
    - DependencyResolver: constructor dependency analysis
    - ParentContainerResolver: parent container logic
    - CallExpressionUtils: call expression identification
    - ASTVisitor: generic AST visitor (for future use)
  - Add 46 new unit tests for the new services
  - Improve code documentation with comprehensive JSDoc
  - Eliminate ~200 lines of duplicated code
  - Simplify MissingDependencyValidator logic
  - Update core README documentation

  **LSP: Build improvements**

  - Add `type: "module"` to package.json to eliminate build warnings

- Updated dependencies
  - @djodjonx/neosyringe-core@1.2.0

## 0.2.0

### Minor Changes

- Add structured logging with LSPLogger class and performance optimizations.
- Add comprehensive missing dependency detection.
  The analyzer now detects when a service depends on tokens that are not registered in the container, considering the full container hierarchy (parent containers via useContainer and extended partials via extends).
  All missing dependencies are reported at once with clean error messages showing readable token names without internal hash IDs.
- Add comprehensive missing dependency detection with clean error messages.

### Patch Changes

- Fix IntelliJ IDEA and WebStorm compatibility with runtime capability detection.
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @djodjonx/neosyringe-core@1.1.0

## 0.1.0

### Minor Changes

- "@djodjonx/neosyringe-core":

  - major: "BREAKING CHANGE: The `NeoContainer` class is no longer automatically exported in generated code. It now strictly respects the export modifier used on the configuration variable (e.g., `const container = ...`). If you need the class exported, you must export the variable."
  - minor: "Support `export default defineBuilderConfig(...)` syntax directly without requiring an intermediate variable."

  "@djodjonx/neosyringe-lsp":

  - minor: "Display original source code in duplicate registration error messages for better debugging."
  - minor: "Enhanced error reporting: Detects and displays multiple errors (duplicates, type mismatches) simultaneously."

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
