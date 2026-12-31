# @djodjonx/neosyringe

## [0.9.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.8.0...neosyringe-v0.9.0) (2026-12-31)


### Features

* **core:** a partial accepts extends in its type ([#638](https://github.com/djodjonx/neosyringe/issues/638)) ([fadb580](https://github.com/djodjonx/neosyringe/commit/fadb58064fc2b1548218ad07a12be06ec4b690f1))

## [0.8.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.7.0...neosyringe-v0.8.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* **core:** [MG-61] refuse resolveAll of a token registered without multi

### Bug Fixes

* **core:** [MG-61] refuse resolveAll of a token registered without multi ([2d7e690](https://github.com/djodjonx/neosyringe/commit/2d7e690143f4f0474fc9d479778d38333878c2be))
* **core:** the fix of a useValue list read says to register a factory ([#577](https://github.com/djodjonx/neosyringe/issues/577)) ([42e0dda](https://github.com/djodjonx/neosyringe/commit/42e0dda3ae1fb6b5c5686d287c8f026059a3744d))

## [0.7.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.6.0...neosyringe-v0.7.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* **core:** [MG-60] a test override in either spelling of a class reaches every consumer
* **core:** [MG-59] a class token is answered from the reads of its container

### Features

* **core:** accept useValue on a property token ([dadf1be](https://github.com/djodjonx/neosyringe/commit/dadf1be70c6a808da835376a56318f7157ce9791))


### Bug Fixes

* **core:** [MG-59] a class token is answered from the reads of its container ([976be9e](https://github.com/djodjonx/neosyringe/commit/976be9e247352310799fe6f24e49f757a931585c))
* **core:** [MG-60] a test override in either spelling of a class reaches every consumer ([35f7aac](https://github.com/djodjonx/neosyringe/commit/35f7aac91d48a5a9a8ac7f7f27fdcc37c79d3e92))
* **core:** answer a class token in both spellings in the built program ([2515d11](https://github.com/djodjonx/neosyringe/commit/2515d11e872b2b1af99aa0bbede2b02733d2946d))
* **core:** answer both spellings of a class with default type arguments ([2fee827](https://github.com/djodjonx/neosyringe/commit/2fee827b48a7abd005e8e543b0319cdd76e50f9f))

## [0.6.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.5.0...neosyringe-v0.6.0) (2026-12-25)


### ⚠ BREAKING CHANGES

* **core:** a constructor parameter, a factory dependency or a useExisting alias that takes an entry which is no importable class now fails the build.

### Features

* **core:** [MG-50] hand the old container a declared class itself ([84ee85f](https://github.com/djodjonx/neosyringe/commit/84ee85f78f7d743f5a75ee35f36ca30db30cd01c))
* **types:** accept an abstract class where a token is read ([97c22d4](https://github.com/djodjonx/neosyringe/commit/97c22d4cc06582ab8920844ac55af4f71a2ef5e0))


### Bug Fixes

* **packaging:** true CLI samples, README links that open and Node 22.12 as the one minimum ([cc59045](https://github.com/djodjonx/neosyringe/commit/cc5904594482ee2458e12660c9779b0729f5b007))

## [0.5.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.4.0...neosyringe-v0.5.0) (2026-12-23)


### Features

* **binding:** pick the compiler binding by TypeScript version, 7.1 is native and supported ([34acbf8](https://github.com/djodjonx/neosyringe/commit/34acbf880825b5e49df910cc8060981fd6227c65))


### Bug Fixes

* **examples:** the tsc example builds with its TypeScript and installs on 7.1 ([#391](https://github.com/djodjonx/neosyringe/issues/391)) ([ce129b4](https://github.com/djodjonx/neosyringe/commit/ce129b4a5dc3846360bba1476d303f9d866dd4c9))
* **neosyringe:** name every route in the missing-plugin error, state adopter facts ([#392](https://github.com/djodjonx/neosyringe/issues/392)) ([c7c9994](https://github.com/djodjonx/neosyringe/commit/c7c9994fb7a4cd41cd34c3e6ceb53e649705327c))

## [0.4.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.3.0...neosyringe-v0.4.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* **multi:** [MG-40] refuse a required constructor parameter of a multi-only token
* **generator:** [MG-32] a sync factory that answers a Promise throws NEO_FACTORY_RETURNED_PROMISE, any other value is returned as is.
* **ci:** [MG-31] drop Node 20, test Node 22, 24 and 26, require node >=22
* [MG-29] give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152))
* **neosyringe:** [MG-03] injections are checked with a mapped type, `Constructor<T>` is `new (...args: never[]) => T`, and `Token`, `Injection` and `PropertyToken` default to `unknown` ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **neosyringe:** [MG-06] `resolveMany` is a required member of `CoreContainer` and of `FactoryContext`: a hand-built object typed as one of them stops compiling ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **neosyringe:** [MG-07] `[Symbol.asyncDispose]` is a required member of the container types when the lib declares the symbol: a hand-built object without it stops compiling ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **neosyringe:** [MG-10] `signal` is a required member of `FactoryContext`: a hand-built object typed as one stops compiling ([#64](https://github.com/djodjonx/neosyringe/issues/64))

### Features

* **ci:** drop Node 20, test Node 22, 24 and 26, require node &gt;=22 ([5021650](https://github.com/djodjonx/neosyringe/commit/50216503bad398754ef28dd9d6ced1fcbef28e3e))
* **multi:** refuse a required constructor parameter of a multi-only token ([d772289](https://github.com/djodjonx/neosyringe/commit/d772289a1e6eebd73814d100269fa6dd09cd3f79))


### Bug Fixes

* **ci:** raise the coverage thresholds of the seven packages to their measured floor ([d7eddf5](https://github.com/djodjonx/neosyringe/commit/d7eddf5d3da7ddcdc88a0058409d150a77da5ea3))
* **core:** own, dispose and scope resources explicitly with terminal destroy and createScope (T09) ([#46](https://github.com/djodjonx/neosyringe/issues/46)) ([06cec7a](https://github.com/djodjonx/neosyringe/commit/06cec7afa89fd8722ef7e31f469264de52e73af9))
* **core:** qualify package distribution and publish token manifests between packages (T15) ([#45](https://github.com/djodjonx/neosyringe/issues/45)) ([a324a56](https://github.com/djodjonx/neosyringe/commit/a324a56215277d3a6a2c913f3eb104d11f5d46c9))
* **generator:** refuse a promise from a sync factory and keep a thenable service ([dbdcc5a](https://github.com/djodjonx/neosyringe/commit/dbdcc5a4b91a6cd61d4d553d8d74c7ea352cc8fc))
* give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152)) ([ed04d33](https://github.com/djodjonx/neosyringe/commit/ed04d336e38af2d51198e0a96e2af853ce4b4376))
* **neosyringe:** align public container types with generated capabilities (T03) ([#34](https://github.com/djodjonx/neosyringe/issues/34)) ([c2bb025](https://github.com/djodjonx/neosyringe/commit/c2bb025261e92d0d93285ce84fe707fae45edc03))
* **release:** publish npm packages with a valid provenance statement ([#111](https://github.com/djodjonx/neosyringe/issues/111)) ([3a81fd6](https://github.com/djodjonx/neosyringe/commit/3a81fd6adc4ae874f503340731b43c77009fa55d))
* **types:** a rejected defineBuilderConfig call types as Container, no follow-on TS2339 ([7066851](https://github.com/djodjonx/neosyringe/commit/70668518d596a618733c04ad6e9bd10fb0208f06))
* **types:** put the never overload of defineBuilderConfig last and check distinct classes in CI ([84090c0](https://github.com/djodjonx/neosyringe/commit/84090c003a05a4040b9ce7e4f6f8e5924cb6497a))

## [0.3.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.2.2...neosyringe-v0.3.0) (2026-06-15)


### Features

* add expects field to PartialConfig interface ([a63376a](https://github.com/djodjonx/neosyringe/commit/a63376a1305d7afef3f45a98e68c57448881c793))


### Bug Fixes

* address review feedback on expects feature ([11ff467](https://github.com/djodjonx/neosyringe/commit/11ff4673f2ec9d1e96599159fe5402c95d2ca3c7))

## [0.2.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.2.1...neosyringe-v0.2.2) (2026-06-10)


### Bug Fixes

* default export class name in generated code ([28396b3](https://github.com/djodjonx/neosyringe/commit/28396b3a28cd9221bbd02ee387d6b2265afe6846))
* useProperty single type argument ([35ec096](https://github.com/djodjonx/neosyringe/commit/35ec0962ac6b51e6f7e6a2563b9dc5345f224f52))

## [0.2.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.2.0...neosyringe-v0.2.1) (2026-05-06)


### Bug Fixes

* address all remaining code review issues ([2ce9310](https://github.com/djodjonx/neosyringe/commit/2ce9310ce3da4bb49d6ab9b540d7eee9a06aae94))
* address code review feedback ([75fe611](https://github.com/djodjonx/neosyringe/commit/75fe611c933e5ddce015a9c59296af85ea95a9ea))
* address PR review feedback (C2, C4, C5, C6, C7) ([05bd819](https://github.com/djodjonx/neosyringe/commit/05bd8193ebf825e9acbba9f3c41afd8a3a53d085))
* **neosyringe:** narrow BuilderConfig.useContainer from any to Container | AsyncContainer ([4533bf5](https://github.com/djodjonx/neosyringe/commit/4533bf5ad31462002ee128d7d192df2cd56f9228))

## [0.2.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-v0.1.2...neosyringe-v0.2.0) (2026-04-21)


### Features

* **runtime:** init @djodjonx/neosyringe package ([a7d18a9](https://github.com/djodjonx/neosyringe/commit/a7d18a9eb36fa6029e2deebffef6ddab93bb5000))
* **types:** add 'value' registration type and useValue to Injection ([5deb413](https://github.com/djodjonx/neosyringe/commit/5deb4139351dbdef0ff12f438e046a36e5ee9d60))
* **types:** add AsyncContainer interface and isAsync to ServiceDefinition ([fa78155](https://github.com/djodjonx/neosyringe/commit/fa78155b8138f6b3371157c7d1eff50bf77a60ed))
* **types:** add IDisposable, IAsyncDisposable and destroy() to Container ([6b72204](https://github.com/djodjonx/neosyringe/commit/6b72204c59716faab47f81287c54400bb417e738))
* **types:** add multi registration support to Injection and Container ([4b21bbc](https://github.com/djodjonx/neosyringe/commit/4b21bbc6936cf03a409e174cae4c8b29b4b84984))

## 0.1.2

### Patch Changes

- afbcc52: fix dependencies versions in all packages published

## 0.1.1

### Patch Changes

- Add MIT license to all packages and fix test imports to use source code instead of published packages. This ensures tests run against the actual source code in CI environments.

## 0.1.0

### Minor Changes

- # Initial Release & Internal Refactoring

  - **Encapsulated Factories:** Refactored the container generator to produce private factory methods inside the `NeoContainer` class instead of global functions.
  - **API Cleanup:** Removed the unused `createChildContainer` method from the `Container` interface and generated code.
  - **Branding:** Standardized the brand name to **NeoSyringe** across all packages and documentation.
  - **Internal:** Standardized package imports and fixed internal resolution issues.
