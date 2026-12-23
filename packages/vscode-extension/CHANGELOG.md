# Changelog

## [0.4.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-vscode-v0.3.0...neosyringe-vscode-v0.4.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* **core:** the analysis takes its root and validation from an AnalysisContext

### Features

* **core:** read configs, modules and files through the compiler binding ([8f0f74e](https://github.com/djodjonx/neosyringe/commit/8f0f74e3befdc4fbebb2e15af2c27bfd9190f436))
* **vscode:** analyse with the workspace TypeScript and publish diagnostics ([ded44c6](https://github.com/djodjonx/neosyringe/commit/ded44c64bd6fab3bc705efb67ca8d746840e7e86))


### Bug Fixes

* **ci:** upgrade vsce to 4.1.1 and ignore the vite dev server advisory ([834601e](https://github.com/djodjonx/neosyringe/commit/834601ee52738ab1c8350b78cb0531ff1293df90))
* **core:** the ratchet sees run-time loads and destructured reads of the compiler ([#401](https://github.com/djodjonx/neosyringe/issues/401)) ([9454abb](https://github.com/djodjonx/neosyringe/commit/9454abb2ad8cd490e9bf45a6d977a6b11f158aff))


### Code Refactoring

* **core:** the analysis takes its root and validation from an AnalysisContext ([7eb844b](https://github.com/djodjonx/neosyringe/commit/7eb844b5afdecb107fb205a864319ca0f4ea87d9))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.1.0
    * @djodjonx/neosyringe-ui bumped to 0.4.0

## [0.3.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-vscode-v0.2.0...neosyringe-vscode-v0.3.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* **ui:** [MG-28] ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150))

### Features

* **vscode:** codelens opens graph on correct container via postMessage ([91e267b](https://github.com/djodjonx/neosyringe/commit/91e267bc6f78cce3a75095c16741ee41300bc88a))


### Bug Fixes

* **ci:** raise the coverage thresholds of the seven packages to their measured floor ([d7eddf5](https://github.com/djodjonx/neosyringe/commit/d7eddf5d3da7ddcdc88a0058409d150a77da5ea3))
* **ui:** ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150)) ([76f787c](https://github.com/djodjonx/neosyringe/commit/76f787cf2bc2c953d788241d8455929cc35d9803))
* **vscode:** add onLanguage:typescript activationEvent for CodeLens ([65fb7c0](https://github.com/djodjonx/neosyringe/commit/65fb7c0bc98f969c78142d4619139fd834fe7425))
* **vscode:** fix CSP blocking, event delegation, refresh, layout improvements ([97545a3](https://github.com/djodjonx/neosyringe/commit/97545a3f3dbf4c232eb58ddeb779312cd064e8a2))
* **vscode:** harden the graph webview ([#132](https://github.com/djodjonx/neosyringe/issues/132)) ([3dc9a0a](https://github.com/djodjonx/neosyringe/commit/3dc9a0a0793099b8bdcfc5353f68c2ecb9c5f305))
* **vscode:** refresh the graph in a worker after TypeScript saves only ([8e5a696](https://github.com/djodjonx/neosyringe/commit/8e5a696b7117e08ccd092262365b7fdf091779ba))


### Performance Improvements

* **vscode:** slim the extension bundle and its activation ([#151](https://github.com/djodjonx/neosyringe/issues/151)) ([0aa37cb](https://github.com/djodjonx/neosyringe/commit/0aa37cb7722d24a5ac8251a36068dc81e69ae218))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.0.0
    * @djodjonx/neosyringe-ui bumped to 0.3.0

## [0.2.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-vscode-v0.1.1...neosyringe-vscode-v0.2.0) (2026-09-12)


### Features

* graph visualization (UI package, CLI export, Vite devtools, VSCode extension) ([0d1ea7d](https://github.com/djodjonx/neosyringe/commit/0d1ea7db51680777fc3ab63742ead9c70d3a90d4))
* **vscode:** add logo, README and icon to extension package ([afe75e8](https://github.com/djodjonx/neosyringe/commit/afe75e8625b66c800b06393d697799a5d8b08855))
* **vscode:** add VSCode extension with graph WebView ([75a0508](https://github.com/djodjonx/neosyringe/commit/75a050869c9b0aeac3a31e8597f4a885e1a7a39a))
* **vscode:** fix extension name, add VSIX package ([98c09c9](https://github.com/djodjonx/neosyringe/commit/98c09c9d8a75cea2fda1c48ea5970dbfcafc8c15))


### Bug Fixes

* **vscode:** remove committed VSIX, add to gitignore, bump to 0.1.1 ([b0fd1d9](https://github.com/djodjonx/neosyringe/commit/b0fd1d9490819168e3df2e450bbe5879e43db87d))
