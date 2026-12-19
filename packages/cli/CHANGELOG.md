# @djodjonx/neosyringe-cli

## [0.6.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.5.0...neosyringe-cli-v0.6.0) (2026-12-19)


### ⚠ BREAKING CHANGES

* **core:** analysis errors carry plain origin, line and character
* **core:** the generator reads plain data and imports no compiler
* **core:** the analysis takes its root and validation from an AnalysisContext

### Features

* **core:** read configs, modules and files through the compiler binding ([8f0f74e](https://github.com/djodjonx/neosyringe/commit/8f0f74e3befdc4fbebb2e15af2c27bfd9190f436))


### Code Refactoring

* **core:** analysis errors carry plain origin, line and character ([2c1e110](https://github.com/djodjonx/neosyringe/commit/2c1e1100f6c2b34e146c617f3e17a3e911302085))
* **core:** the analysis takes its root and validation from an AnalysisContext ([7eb844b](https://github.com/djodjonx/neosyringe/commit/7eb844b5afdecb107fb205a864319ca0f4ea87d9))
* **core:** the generator reads plain data and imports no compiler ([efc3338](https://github.com/djodjonx/neosyringe/commit/efc333810dd20ad88721507bebc740a2887e92b2))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 5.0.0
    * @djodjonx/neosyringe-ui bumped to 0.4.0

## [0.5.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-cli-v0.4.1...neosyringe-cli-v0.5.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* **ci:** drop Node 20, test Node 22, 24 and 26, require node >=22
* **ui:** ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150))
* **core:** refuse an abstract class the container would instantiate ([#148](https://github.com/djodjonx/neosyringe/issues/148))
* **core:** refuse a token type declared by two versions of one package ([#143](https://github.com/djodjonx/neosyringe/issues/143))
* **core:** report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130))
* **cli:** fail graph exports on an invalid graph and keep stdout clean ([#129](https://github.com/djodjonx/neosyringe/issues/129))
* **cli:** reject unknown arguments and flags without a value ([#127](https://github.com/djodjonx/neosyringe/issues/127))
* **core:** stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117))
* **core:** report a container that is not assigned to a variable in the CLI and the editor ([#116](https://github.com/djodjonx/neosyringe/issues/116))
* **cli:** fail the check when no file or container was analysed ([#115](https://github.com/djodjonx/neosyringe/issues/115))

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
