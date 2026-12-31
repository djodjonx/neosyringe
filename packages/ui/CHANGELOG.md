# Changelog

## [0.4.5](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.4.4...neosyringe-ui-v0.4.5) (2026-12-31)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.6.0

## [0.4.4](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.4.3...neosyringe-ui-v0.4.4) (2026-12-31)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.5.0

## [0.4.3](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.4.2...neosyringe-ui-v0.4.3) (2026-12-29)


### Bug Fixes

* **core:** a union and a generic alias take no label of another token ([#586](https://github.com/djodjonx/neosyringe/issues/586)) ([b0d8d36](https://github.com/djodjonx/neosyringe/commit/b0d8d3688cfcca9e9c8acfb90dea4a9ce1131c16))
* **plugin:** the Vite graph page follows the source ([#591](https://github.com/djodjonx/neosyringe/issues/591)) ([ce57c6b](https://github.com/djodjonx/neosyringe/commit/ce57c6b6db7e005d43bb2a06384a505585f56bc5))
* **ui:** draw each multi registration in the graph page and in Mermaid ([#586](https://github.com/djodjonx/neosyringe/issues/586)) ([cf08231](https://github.com/djodjonx/neosyringe/commit/cf08231bf534410241b66c0090bd449e8da7f503))
* **ui:** two generic interfaces have two labels on the pages and in Mermaid ([#586](https://github.com/djodjonx/neosyringe/issues/586)) ([c3ef0ed](https://github.com/djodjonx/neosyringe/commit/c3ef0edbdf8318228a754dfe3e0e1b2fe4dfc5fa))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.4.0

## [0.4.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.4.1...neosyringe-ui-v0.4.2) (2026-12-28)


### Bug Fixes

* **cli:** print the Mermaid diagrams as Markdown blocks with service names ([941b4bd](https://github.com/djodjonx/neosyringe/commit/941b4bd31f88c882e917f2501ae3de0b776c6e02))
* **ui:** derive the nonce of a standalone graph page from its data ([a29ef26](https://github.com/djodjonx/neosyringe/commit/a29ef2671b5da16e11daad4e72c3da8f70fdb9ad))
* **ui:** print the source path as text in a browser and drop the clock digits ([2c8642a](https://github.com/djodjonx/neosyringe/commit/2c8642a5a640f0a15f36d93d402bcf326c1758ac))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.3.0

## [0.4.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.4.0...neosyringe-ui-v0.4.1) (2026-12-25)


### Bug Fixes

* **packaging:** true CLI samples, README links that open and Node 22.12 as the one minimum ([cc59045](https://github.com/djodjonx/neosyringe/commit/cc5904594482ee2458e12660c9779b0729f5b007))
* **ui:** a dependency nobody provides is shown as not registered, not as a parent's ([fb751ed](https://github.com/djodjonx/neosyringe/commit/fb751ed8d547c1c5563930c51b7d4c535c362e3d))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.2.0

## [0.4.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.3.0...neosyringe-ui-v0.4.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* **core:** the generator reads plain data and imports no compiler
* **core:** the analysis takes its root and validation from an AnalysisContext

### Code Refactoring

* **core:** the analysis takes its root and validation from an AnalysisContext ([7eb844b](https://github.com/djodjonx/neosyringe/commit/7eb844b5afdecb107fb205a864319ca0f4ea87d9))
* **core:** the generator reads plain data and imports no compiler ([efc3338](https://github.com/djodjonx/neosyringe/commit/efc333810dd20ad88721507bebc740a2887e92b2))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.1.0

## [0.3.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.2.1...neosyringe-ui-v0.3.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* **packaging:** [MG-39] typesVersions for node10, runtime peer of the plugin, attw in distribution
* **ci:** [MG-31] drop Node 20, test Node 22, 24 and 26, require node >=22
* [MG-29] give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152))
* **ui:** [MG-28] ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150))

### Features

* **ci:** drop Node 20, test Node 22, 24 and 26, require node &gt;=22 ([5021650](https://github.com/djodjonx/neosyringe/commit/50216503bad398754ef28dd9d6ced1fcbef28e3e))
* **core:** stable diagnostics, retention report and explain command (T19) ([#50](https://github.com/djodjonx/neosyringe/issues/50)) ([fc0bbb9](https://github.com/djodjonx/neosyringe/commit/fc0bbb9a87bed0ec123aa9630f992a4cc78a49bc))
* **packaging:** typesVersions for node10, runtime peer of the plugin, attw in distribution ([d7ac55d](https://github.com/djodjonx/neosyringe/commit/d7ac55d1428f132ff38453c75985c9c74c06af7a))
* **vscode:** codelens opens graph on correct container via postMessage ([91e267b](https://github.com/djodjonx/neosyringe/commit/91e267bc6f78cce3a75095c16741ee41300bc88a))
* **ui:** add the light `@djodjonx/neosyringe-ui/serialize` entry ([#64](https://github.com/djodjonx/neosyringe/issues/64))


### Bug Fixes

* **ci:** raise the coverage thresholds of the seven packages to their measured floor ([d7eddf5](https://github.com/djodjonx/neosyringe/commit/d7eddf5d3da7ddcdc88a0058409d150a77da5ea3))
* **ci:** repair Windows paths, checkout and archive validation ([#63](https://github.com/djodjonx/neosyringe/issues/63)) ([d8dfed3](https://github.com/djodjonx/neosyringe/commit/d8dfed3b98a585999d596aed45e40ef9dd94372d))
* give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152)) ([ed04d33](https://github.com/djodjonx/neosyringe/commit/ed04d336e38af2d51198e0a96e2af853ce4b4376))
* **release:** publish npm packages with a valid provenance statement ([#111](https://github.com/djodjonx/neosyringe/issues/111)) ([3a81fd6](https://github.com/djodjonx/neosyringe/commit/3a81fd6adc4ae874f503340731b43c77009fa55d))
* **ui:** declare DATA before running the inline standalone script ([cae054e](https://github.com/djodjonx/neosyringe/commit/cae054ecd8703913da3cb71ef1b9d9affef3ca43))
* **ui:** rename 'Value' to 'useValue' in legend/stats, move detail panel below graph ([cbbbe5f](https://github.com/djodjonx/neosyringe/commit/cbbbe5f8e4a152dea7c75a57a5eec717b5280ed6))
* **ui:** reset edge styles before highlighting new node selection ([b2d0033](https://github.com/djodjonx/neosyringe/commit/b2d0033ca3ff139fd50f1c74160d7de2939f64a2))
* **ui:** ship the graph page without CDN scripts or absolute paths ([#150](https://github.com/djodjonx/neosyringe/issues/150)) ([76f787c](https://github.com/djodjonx/neosyringe/commit/76f787cf2bc2c953d788241d8455929cc35d9803))
* **unplugin:** devtools registry per container and file, serve-only, full serialization (T12) ([#41](https://github.com/djodjonx/neosyringe/issues/41)) ([86cba45](https://github.com/djodjonx/neosyringe/commit/86cba45822111f2614360b511bf2f5a05cf03721))
* **vscode:** fix CSP blocking, event delegation, refresh, layout improvements ([97545a3](https://github.com/djodjonx/neosyringe/commit/97545a3f3dbf4c232eb58ddeb779312cd064e8a2))
* **vscode:** harden the graph webview ([#132](https://github.com/djodjonx/neosyringe/issues/132)) ([3dc9a0a](https://github.com/djodjonx/neosyringe/commit/3dc9a0a0793099b8bdcfc5353f68c2ecb9c5f305))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @djodjonx/neosyringe-core bumped to 4.0.0

## [0.2.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.2.0...neosyringe-ui-v0.2.1) (2026-09-12)


### Bug Fixes

* **ui:** add CSP meta tag to allow Mermaid CDN in VSCode WebViews ([e0bee51](https://github.com/djodjonx/neosyringe/commit/e0bee51273af01ef665baab8e2843ec3758fc1e1))

## [0.2.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-ui-v0.1.0...neosyringe-ui-v0.2.0) (2026-09-12)


### Features

* graph visualization (UI package, CLI export, Vite devtools, VSCode extension) ([0d1ea7d](https://github.com/djodjonx/neosyringe/commit/0d1ea7db51680777fc3ab63742ead9c70d3a90d4))
* **ui:** implement serializeGraph, graphToMermaid, buildStandaloneHtml ([8c2813c](https://github.com/djodjonx/neosyringe/commit/8c2813cfc34315858ea5c5951bf43d52125c6255))
* **ui:** scaffold neosyringe-ui package ([e433e60](https://github.com/djodjonx/neosyringe/commit/e433e6044d9bc21025119e22bf67eca8984b0798))
