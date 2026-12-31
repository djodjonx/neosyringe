# @djodjonx/neosyringe-core

## [4.6.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v4.5.0...neosyringe-core-v4.6.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **core:** [MG-72] a parent's nested registration comes before the grandparent's
* **core:** [MG-71] find partials and parents by identity in the capture check

### Bug Fixes

* **core:** [MG-71] find partials and parents by identity in the capture check ([647684c](https://github.com/djodjonx/neosyringe/commit/647684cb57290bfe9c440e8aad2765d011bb24f3))
* **core:** [MG-72] a parent's nested registration comes before the grandparent's ([924f009](https://github.com/djodjonx/neosyringe/commit/924f0095ea0f0d1bcb8330e21ae3f81546fb88bb))

## [4.5.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v4.4.0...neosyringe-core-v4.5.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **core:** [MG-70] judge the captor a renamed listed partial puts in place of a listed one
* **core:** [MG-70] do not judge a registration the container or a parent replaces
* **core:** [MG-69] judge a token a parent gives from any depth of its partials
* **core:** [MG-69] judge a token the registry lacks only when a parent gives it too
* **core:** [MG-69] judge a token the container registers when the registry lacks it
* **core:** [MG-69] judge a transient of a parent on what that parent is given
* **core:** [MG-68] refuse a disposable transient captured through a nested partial
* **core:** [MG-67] refuse a provider or resolve argument with no value at run time

### Bug Fixes

* **core:** [MG-67] refuse a provider or resolve argument with no value at run time ([3c19420](https://github.com/djodjonx/neosyringe/commit/3c19420a9f79d33d2b953e6ceffa893fb6a0bf88))
* **core:** [MG-68] refuse a disposable transient captured through a nested partial ([12b1abd](https://github.com/djodjonx/neosyringe/commit/12b1abdfec9813120aeb3d6963732680bbe4770f))
* **core:** [MG-69] judge a token a parent gives from any depth of its partials ([0a53785](https://github.com/djodjonx/neosyringe/commit/0a537853ced0395679cd2c3a823081c95c868635))
* **core:** [MG-69] judge a token the container registers when the registry lacks it ([e311e98](https://github.com/djodjonx/neosyringe/commit/e311e98b4ad3faea85c807792d54c7c3dcea954a))
* **core:** [MG-69] judge a token the registry lacks only when a parent gives it too ([432cb95](https://github.com/djodjonx/neosyringe/commit/432cb95da2c3cc53ef292e551b3c8769aab9a288))
* **core:** [MG-69] judge a transient of a parent on what that parent is given ([e6de125](https://github.com/djodjonx/neosyringe/commit/e6de1255bcaf418e875fb6ae2817c6375d1b7ff4))
* **core:** [MG-70] do not judge a registration the container or a parent replaces ([c573349](https://github.com/djodjonx/neosyringe/commit/c573349f88f150c008493e18e444f1b2bbd3cc5a))
* **core:** [MG-70] judge the captor a renamed listed partial puts in place of a listed one ([aed65f6](https://github.com/djodjonx/neosyringe/commit/aed65f6947d175f66442932e4d1d6b9e67b0fee5))
* **core:** a listed captor finds the nested transient its parent keeps ([#638](https://github.com/djodjonx/neosyringe/issues/638)) ([2c1f27a](https://github.com/djodjonx/neosyringe/commit/2c1f27a815879bcb3e1e64e7dad5e5f0b789c49a))
* **core:** keep the seen set of destroy() a plain Set ([#636](https://github.com/djodjonx/neosyringe/issues/636)) ([d68c141](https://github.com/djodjonx/neosyringe/commit/d68c14194389e41917386980e7020e62e0c64b42))
* **core:** let a class of a built package be a provider ([#639](https://github.com/djodjonx/neosyringe/issues/639)) ([5d82afe](https://github.com/djodjonx/neosyringe/commit/5d82afe2899c9490bec4af03a439e26f5d4ffabb))
* **core:** name the registered class in the refusal of a package constructor ([#639](https://github.com/djodjonx/neosyringe/issues/639)) ([2220544](https://github.com/djodjonx/neosyringe/commit/22205446aa0f1534989688695efcb394da62fa82))
* **core:** name type-only arguments, accept shorthand members ([#637](https://github.com/djodjonx/neosyringe/issues/637)) ([095fc6a](https://github.com/djodjonx/neosyringe/commit/095fc6abf88d072ed48905b520332ba95564092e))
* **core:** read the cache once for a built instance in destroy() ([#636](https://github.com/djodjonx/neosyringe/issues/636)) ([834462e](https://github.com/djodjonx/neosyringe/commit/834462e9729294ee0882cc57bdb72b685b1b53b3))
* **core:** walk a parent transient of a nested partial on that parent ([#638](https://github.com/djodjonx/neosyringe/issues/638)) ([8de0d43](https://github.com/djodjonx/neosyringe/commit/8de0d4343cfd04afb346e974e8f01ac52af4c6b1))
* **lsp:** draw a captured transient on the extends element that brings the singleton ([#655](https://github.com/djodjonx/neosyringe/issues/655)) ([c875ece](https://github.com/djodjonx/neosyringe/commit/c875ecec8ba2ca0b5d634ef903827c315c5b1497))
* name a missing generic with its argument, and the file of a build error in its header ([#641](https://github.com/djodjonx/neosyringe/issues/641)) ([66f9d0e](https://github.com/djodjonx/neosyringe/commit/66f9d0e12e9e66e5c46b7eedd115210984534e07))


### Performance Improvements

* **core:** an analysis with no session does not compute the view revision ([#636](https://github.com/djodjonx/neosyringe/issues/636)) ([c167be1](https://github.com/djodjonx/neosyringe/commit/c167be10e08f4d6215a492c515b969e85b9f64e4))
* **core:** destroy of 16 slots or more calls ?.dispose() and asks the seen set once ([#636](https://github.com/djodjonx/neosyringe/issues/636)) ([467b770](https://github.com/djodjonx/neosyringe/commit/467b770b52c5541b957f7009750de2bdbc25fa12))

## [4.4.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v4.3.0...neosyringe-core-v4.4.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* **core:** [MG-66] read the partials of a container at every depth (#629, #628)
* **core:** [MG-65] refuse a property token that does not fit its constructor parameter
* **plugin:** [MG-64] a wrong scope value stops a tsc build and neosyringe-check build ([#579](https://github.com/djodjonx/neosyringe/issues/579))
* **core:** [MG-63] resolve through the factory context, list the token in dependencies and, when another container registers it, make that container the parent with useContainer.
* **core:** [MG-62] import the class as a value, and export it as a value when a module gives it as a type only.
* **core:** [MG-61] refuse resolveAll of a token registered without multi

### Bug Fixes

* **cli:** ask the deno of the PATH and read deno.lock in doctor ([#594](https://github.com/djodjonx/neosyringe/issues/594)) ([4b1adf2](https://github.com/djodjonx/neosyringe/commit/4b1adf2b43078447a0b1f3947706830aafc13da0))
* **core:** [MG-61] refuse resolveAll of a token registered without multi ([2d7e690](https://github.com/djodjonx/neosyringe/commit/2d7e690143f4f0474fc9d479778d38333878c2be))
* **core:** [MG-62] refuse a class imported as a type only at its registration ([866800a](https://github.com/djodjonx/neosyringe/commit/866800aadedff56b1dfa5fe9c817e0724e1e3446))
* **core:** [MG-63] refuse resolve on an imported container in a factory ([0b4df49](https://github.com/djodjonx/neosyringe/commit/0b4df49dd2502031df5c6b11ca54ebc4af6fd5c3))
* **core:** [MG-65] refuse a property token that does not fit its constructor parameter ([783f780](https://github.com/djodjonx/neosyringe/commit/783f780802e981a251220a154301baf7f517f56b))
* **core:** [MG-66] read the partials of a container at every depth ([#629](https://github.com/djodjonx/neosyringe/issues/629), [#628](https://github.com/djodjonx/neosyringe/issues/628)) ([5fdc081](https://github.com/djodjonx/neosyringe/commit/5fdc0812173bf17d90d11d2ba15660d0b8a52d29))
* **core:** a build reads the token calls only when an import can be refused ([#583](https://github.com/djodjonx/neosyringe/issues/583)) ([19f6bd2](https://github.com/djodjonx/neosyringe/commit/19f6bd200cdf719a2a6b397fb8583f13ec56ccd9))
* **core:** a generic class is a provider of a generic interface ([#589](https://github.com/djodjonx/neosyringe/issues/589)) ([523dd5e](https://github.com/djodjonx/neosyringe/commit/523dd5ee381f5a1c7ddb67ec248494e20d7f9a46))
* **core:** a mixed multi duplicate says to add multi in both orders ([#577](https://github.com/djodjonx/neosyringe/issues/577)) ([f3e9b73](https://github.com/djodjonx/neosyringe/commit/f3e9b73d5b809dd7be1812163bee56d212c029b1))
* **core:** a mixed multi error of the build says its fix ([#577](https://github.com/djodjonx/neosyringe/issues/577)) ([9fc2f02](https://github.com/djodjonx/neosyringe/commit/9fc2f02c1b39a62b4050a1bbc41df67e934a1eff))
* **core:** a mock set or cleared on a parent reaches its children ([74e5f34](https://github.com/djodjonx/neosyringe/commit/74e5f342a2d878aec141537f2dd823f5e9633766))
* **core:** a project file under a monorepo root is not of another package ([41573b7](https://github.com/djodjonx/neosyringe/commit/41573b707980e99e7cccd09c826930c44568197a))
* **core:** a token call over a broken import is refused at the import ([#583](https://github.com/djodjonx/neosyringe/issues/583)) ([efd3b55](https://github.com/djodjonx/neosyringe/commit/efd3b5598b4dce32df882e41f9e19073d9e86398))
* **core:** a type-only link in the middle of a const chain is refused too ([c000ed9](https://github.com/djodjonx/neosyringe/commit/c000ed9abaf79ecac398b245b2d52007c1d6cdb9))
* **core:** a union and a generic alias take no label of another token ([#586](https://github.com/djodjonx/neosyringe/issues/586)) ([b0d8d36](https://github.com/djodjonx/neosyringe/commit/b0d8d3688cfcca9e9c8acfb90dea4a9ce1131c16))
* **core:** carry the marks of generated text beside the edits of a plan ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([2db43b7](https://github.com/djodjonx/neosyringe/commit/2db43b790ad99ebf5ecefab7e258defe7d399ccf))
* **core:** fitting messages for built packages, and their token constants register ([9c793b5](https://github.com/djodjonx/neosyringe/commit/9c793b52cd017bd2aa11dc088cc33dea846768c2))
* **core:** leave listed partials and spelling rules as before ([#629](https://github.com/djodjonx/neosyringe/issues/629), [#628](https://github.com/djodjonx/neosyringe/issues/628)) ([f6b859a](https://github.com/djodjonx/neosyringe/commit/f6b859addee4c9dd08bfb2fa54c45f2f478bca46))
* **core:** read a generic provider behind a type alias or keyof ([#589](https://github.com/djodjonx/neosyringe/issues/589)) ([c011000](https://github.com/djodjonx/neosyringe/commit/c011000a47fced4498efb85bd323d01793db5c70))
* **core:** read a template held by a type parameter or an interface ([#579](https://github.com/djodjonx/neosyringe/issues/579)) ([9b5a12b](https://github.com/djodjonx/neosyringe/commit/9b5a12bd1eb7143030805f1824a0a47a89e22a7c))
* **core:** read a type parameter inside an inferred shape ([#580](https://github.com/djodjonx/neosyringe/issues/580)) ([bdfef84](https://github.com/djodjonx/neosyringe/commit/bdfef84ed264641b0bfbcb2343338ade53d2dc1f))
* **core:** report a break behind a .mts, .cts or installed declaration import ([#597](https://github.com/djodjonx/neosyringe/issues/597)) ([f074b6c](https://github.com/djodjonx/neosyringe/commit/f074b6c14ddada200387ed4e6d258fc87964f879))
* **core:** the check reports the duplicates between partials that the build refuses ([5c92377](https://github.com/djodjonx/neosyringe/commit/5c92377da4903fb20ab15b1ca2094576f19edb0e))
* **core:** the debug getters of a tsc build need no Node types ([#593](https://github.com/djodjonx/neosyringe/issues/593)) ([a634029](https://github.com/djodjonx/neosyringe/commit/a6340297172459419eb8d24d582f3ac2120f92d3))
* **core:** the fix of a useValue list read says to register a factory ([#577](https://github.com/djodjonx/neosyringe/issues/577)) ([42e0dda](https://github.com/djodjonx/neosyringe/commit/42e0dda3ae1fb6b5c5686d287c8f026059a3744d))
* **core:** the type-only read goes as far as the chain of consts does ([290dddf](https://github.com/djodjonx/neosyringe/commit/290dddf50819554775241b653a0ee1ba53017716))
* **errors:** a name declared as a type only is not called undeclared ([#588](https://github.com/djodjonx/neosyringe/issues/588)) ([8677092](https://github.com/djodjonx/neosyringe/commit/86770929ee114beff45626364a14e5d1e0024997))
* **errors:** six messages give the right fix, and the errors page says them ([#588](https://github.com/djodjonx/neosyringe/issues/588)) ([3233b6d](https://github.com/djodjonx/neosyringe/commit/3233b6de1a478247da3d6375bb9735cc7cb3aead))
* **plugin:** [MG-64] a wrong scope value stops a tsc build and neosyringe-check build ([#579](https://github.com/djodjonx/neosyringe/issues/579)) ([a128c72](https://github.com/djodjonx/neosyringe/commit/a128c721ba4c0f2a94f93c37f51ed07114440792))
* **ui:** two generic interfaces have two labels on the pages and in Mermaid ([#586](https://github.com/djodjonx/neosyringe/issues/586)) ([c3ef0ed](https://github.com/djodjonx/neosyringe/commit/c3ef0edbdf8318228a754dfe3e0e1b2fe4dfc5fa))
* **unplugin:** a type error of a rewritten file is given at its source ([#592](https://github.com/djodjonx/neosyringe/issues/592)) ([797f0bc](https://github.com/djodjonx/neosyringe/commit/797f0bcced6e2be7b3879f167e7e64448b58e050))


### Performance Improvements

* **core:** a dev rebuild asks the token imports of what an edit reaches, not of every module ([#597](https://github.com/djodjonx/neosyringe/issues/597)) ([50c82e1](https://github.com/djodjonx/neosyringe/commit/50c82e10e8a9b8a3d40a5ac685c67582bb773493))

## [4.3.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v4.2.0...neosyringe-core-v4.3.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* **core:** [MG-60] a test override in either spelling of a class reaches every consumer
* **core:** [MG-59] a class token is answered from the reads of its container
* **core:** [MG-58] check a provider against a token held by a const or an object
* **core:** [MG-57] a generic class token stands for its default type arguments
* **core:** [MG-55] refuse linked built declarations with no manifest in every tool
* **core:** [MG-56] a container reports the refused registrations of the partials it extends
* **generator:** [MG-53] call the function of a partial when a copy of it would lose a name

### Features

* **core:** accept useValue on a property token ([dadf1be](https://github.com/djodjonx/neosyringe/commit/dadf1be70c6a808da835376a56318f7157ce9791))


### Bug Fixes

* **core:** [MG-59] a class token is answered from the reads of its container ([976be9e](https://github.com/djodjonx/neosyringe/commit/976be9e247352310799fe6f24e49f757a931585c))
* **core:** [MG-56] a container reports the refused registrations of the partials it extends ([855ec56](https://github.com/djodjonx/neosyringe/commit/855ec56f7457b161e6ef9137f669ab0c28b8da9e))
* **core:** [MG-57] a generic class token stands for its default type arguments ([3b802f2](https://github.com/djodjonx/neosyringe/commit/3b802f2785f97b1301da3190e2f809af8c3670f1))
* **core:** [MG-60] a test override in either spelling of a class reaches every consumer ([35f7aac](https://github.com/djodjonx/neosyringe/commit/35f7aac91d48a5a9a8ac7f7f27fdcc37c79d3e92))
* **core:** analyse the source of a project whose TypeScript is patched, not its transformed code ([62de7cc](https://github.com/djodjonx/neosyringe/commit/62de7cc890c80b78e3d8fb5dd9b31acc5b9f7f23))
* **core:** answer a class token in both spellings in the built program ([2515d11](https://github.com/djodjonx/neosyringe/commit/2515d11e872b2b1af99aa0bbede2b02733d2946d))
* **core:** answer both spellings of a class with default type arguments ([2fee827](https://github.com/djodjonx/neosyringe/commit/2fee827b48a7abd005e8e543b0319cdd76e50f9f))
* **core:** answer the class key for aliased exports, detached resolves and late classes ([b0715ca](https://github.com/djodjonx/neosyringe/commit/b0715cafba0f928212cb196a27bd1f6a3c1db194))
* **core:** ask the other spellings only what a token of the graph can use ([307d2a1](https://github.com/djodjonx/neosyringe/commit/307d2a1ae3f016b1936807a65806a3024803b6a6))
* **core:** [MG-58] check a provider against a token held by a const or an object ([b4fc4f1](https://github.com/djodjonx/neosyringe/commit/b4fc4f1a06850e979cae3a20151e042c750379db))
* **core:** keep the class keys out of the public TokenResolverService ([3cac687](https://github.com/djodjonx/neosyringe/commit/3cac6872844184253f8a9593840e3f2524e830f0))
* **core:** keep the spelling check inside the ratchet and give its fix line ([6b1c49f](https://github.com/djodjonx/neosyringe/commit/6b1c49f1ecc2123df168682011df2fdf2df30302))
* **core:** name the container of a missing resolve by its name or its variable, not by its key ([7cd9df8](https://github.com/djodjonx/neosyringe/commit/7cd9df84c03392bcb5ed4148e1ab2dc9bf4ef32a))
* **core:** name the type and the fix when no declaration names a token type ([7791da1](https://github.com/djodjonx/neosyringe/commit/7791da1b3f86a9224d9ca8bfefadb1d2b71e89d1))
* **core:** name the type arguments a dependency list takes, with no new public member or cast ([fefb6a3](https://github.com/djodjonx/neosyringe/commit/fefb6a35ec14dfceda7c286a2cf7882b91138bc8))
* **core:** one spelling for a generic class token, registered and called in a factory ([3d904ed](https://github.com/djodjonx/neosyringe/commit/3d904eddff0560170f0c64eedb5265d5a6443d60))
* **core:** read a late class safely on a miss ([c382bd3](https://github.com/djodjonx/neosyringe/commit/c382bd3ce849d482965ba6579db00b5e44d3783d))
* **core:** read a real path with the spelling of the disk, as the compiler does ([5d7b388](https://github.com/djodjonx/neosyringe/commit/5d7b388aef14c2fa38a84b5f071f2362f26b5c36))
* **core:** refuse a generic class token written in a spelling no registration has ([60d0edc](https://github.com/djodjonx/neosyringe/commit/60d0edc4086d358c57be3a75a18750a59a35d5e8))
* **core:** [MG-55] refuse linked built declarations with no manifest in every tool ([4d42a55](https://github.com/djodjonx/neosyringe/commit/4d42a55c624a83ef0426ad0b90549803e59894dc))
* **core:** resolveAll by the class reads a parent list, and the refusal says why ([61cb0de](https://github.com/djodjonx/neosyringe/commit/61cb0def2ab1f834bbeae91b83ce655124c2c779))
* **core:** the TypeScript source of a linked workspace package has one identity ([06d8fca](https://github.com/djodjonx/neosyringe/commit/06d8fcac5654bccdbf6838daabe5580f1c1e5d26))
* **core:** two spellings of one token are refused wherever no duplicate says it ([bd6cdce](https://github.com/djodjonx/neosyringe/commit/bd6cdcec4f1fbab558585dfd40776de5c493b7ad))
* **generator:** a declareContainerTokens parent has the type of its container under tsc ([499ada6](https://github.com/djodjonx/neosyringe/commit/499ada60cd3a0c6400f10e3660b76675a659fee6))
* **generator:** [MG-53] call the function of a partial when a copy of it would lose a name ([d94239d](https://github.com/djodjonx/neosyringe/commit/d94239d91328d60d4dae145b3c0a2645321c9834))
* **generator:** keep the getter type of a class the file of the container declares ([af169d9](https://github.com/djodjonx/neosyringe/commit/af169d9a3863ee2b25fef997dad816640fa72724))
* **generator:** name a file with its extension where tsc needs it ([e42e214](https://github.com/djodjonx/neosyringe/commit/e42e214139ed695acba98661b0f34917946b03fc))
* **generator:** write what a container reads of a partial as text that tsc accepts ([1d28878](https://github.com/djodjonx/neosyringe/commit/1d28878bbcbe9cfb447c29b53e9e9adb0fd9a41d))
* **plugin:** import linked source by its link when the bundler keeps the links ([7a8f252](https://github.com/djodjonx/neosyringe/commit/7a8f2521b95385ce431e96d2070099240649e9e0))

## [4.2.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v4.1.0...neosyringe-core-v4.2.0) (2026-12-25)


### ⚠ BREAKING CHANGES

* **core:** check the shape of an abstract class token
* **core:** a registration whose provider class is an import that names no module passed the build, and is now refused.
* **core:** a constructor parameter, a factory dependency or a useExisting alias that takes an entry which is no importable class now fails the build.

### Features

* **core:** [MG-50] hand the old container a declared class itself ([84ee85f](https://github.com/djodjonx/neosyringe/commit/84ee85f78f7d743f5a75ee35f36ca30db30cd01c))
* **types:** accept an abstract class where a token is read ([97c22d4](https://github.com/djodjonx/neosyringe/commit/97c22d4cc06582ab8920844ac55af4f71a2ef5e0))


### Bug Fixes

* **core:** [MG-51] name the unresolved import a registration needs in a tsconfig project ([e6e9606](https://github.com/djodjonx/neosyringe/commit/e6e9606f3c3dca415dfce4106386f8a10121449f))
* **core:** bound each deno command of the deno.json read to 60 seconds ([61e3f42](https://github.com/djodjonx/neosyringe/commit/61e3f42367b32ab3af332d8c571b701609e6baa1))
* **core:** check a class expression provider of an abstract token ([b9811ff](https://github.com/djodjonx/neosyringe/commit/b9811ff10139a63e8eadb40026db04d55f6612d7))
* **core:** check the shape of an abstract class token ([3153965](https://github.com/djodjonx/neosyringe/commit/31539652a70e79f089b1a2b7baced92f57c410c2))
* **core:** keep default export names in every message and escape &lt;T&gt; on the errors page ([647668c](https://github.com/djodjonx/neosyringe/commit/647668c40d29b0abdc5696a309efa64af875ca89))
* **core:** name the missing or refused parameter and give a fix that works ([301449b](https://github.com/djodjonx/neosyringe/commit/301449b95be14295216300d5c94878c25f488101))
* **core:** parse a JavaScript file on TypeScript 7.1 ([91a46c2](https://github.com/djodjonx/neosyringe/commit/91a46c29adf413b64921349532adeb672389869f))
* **core:** refuse a class behind a type-only star or a multi token, and join a relative d.ts path ([39231af](https://github.com/djodjonx/neosyringe/commit/39231af5748dd4c1048c0bcb04de6688c871c55e))
* **core:** refuse an optional parameter of a declared token that only has multi registrations ([edef965](https://github.com/djodjonx/neosyringe/commit/edef965d53e80c92df26ad7a7d95c2acfeb96ee0))
* **core:** replace the error of an alias token by the unresolved import that causes it ([012156a](https://github.com/djodjonx/neosyringe/commit/012156aff3a519cbac50657d46e8f22bb408df1e))
* **core:** resolve the imports of a JavaScript file on TypeScript 7.1 ([6660436](https://github.com/djodjonx/neosyringe/commit/6660436713a75e451e7b649c98f65c3a7541be08))
* **core:** spare factories and other errors from a broken import, and read const classes ([216e09b](https://github.com/djodjonx/neosyringe/commit/216e09bb61e8fa877b7ed49db9ecd802bf28112d))
* **docs:** install the VS Code extension from its file in VS Code ([33c2d99](https://github.com/djodjonx/neosyringe/commit/33c2d991c0399848fabde966d2b64f641749e504))
* **lint:** run the type-aware rules the configuration lists ([2e2d4aa](https://github.com/djodjonx/neosyringe/commit/2e2d4aa7f670f6ae919fc50a9d43b653676fd7d4))
* **packaging:** true CLI samples, README links that open and Node 22.12 as the one minimum ([cc59045](https://github.com/djodjonx/neosyringe/commit/cc5904594482ee2458e12660c9779b0729f5b007))


### Performance Improvements

* **plugin:** keep module resolutions and facts between builds, and read no source to resolve ([5aa3510](https://github.com/djodjonx/neosyringe/commit/5aa35104c725d2eab6271000081f3b9b302d94a1))

## [4.1.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v4.0.0...neosyringe-core-v4.1.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* **core:** analysis errors carry plain origin, line and character
* **core:** pass one options object to the generator
* **core:** the generator reads plain data and imports no compiler
* **core:** the analysis takes its root and validation from an AnalysisContext
* **core:** import from @djodjonx/neosyringe-core/analyzer, /generator and /context only the names listed in scripts/ci/lib/core-exports.json. The six names ConfigCollector, HashUtils, NormalizedDiagnostic, analysisCounters, memberKindOf and normalizeDiagnostic come from @djodjonx/neosyringe-core/testing.

### Features

* **binding:** pick the compiler binding by TypeScript version, 7.1 is native and supported ([34acbf8](https://github.com/djodjonx/neosyringe/commit/34acbf880825b5e49df910cc8060981fd6227c65))
* **ci:** the architecture ratchet records source files above 900 lines ([#403](https://github.com/djodjonx/neosyringe/issues/403)) ([c3e9bea](https://github.com/djodjonx/neosyringe/commit/c3e9beade911a165d1d15e392dac5d8f5e4e7142))
* **cli:** neosyringe-check build compiles a tsc-only project on TypeScript 7.1.2 ([614a89f](https://github.com/djodjonx/neosyringe/commit/614a89f5d27553d454510dc06ca3d664f58a5dde))
* **core:** add the compiler port with a classic and a native binding ([7b63b22](https://github.com/djodjonx/neosyringe/commit/7b63b2212cdf60478b8c035a2895c93a2ac4fbe4))
* **core:** add typed reads of Syntax for the analyzer ([8a49f2a](https://github.com/djodjonx/neosyringe/commit/8a49f2a85daa4104be4eb46758f4f53e71950cc2))
* **core:** make TSContext.syntax follow the module set and report decorators ([f52eefd](https://github.com/djodjonx/neosyringe/commit/f52eefd210362ed6df8fb0cbb64f2b817737c37a))
* **core:** open a project through CompilerSession and key the plugin caches on its revision ([a02748b](https://github.com/djodjonx/neosyringe/commit/a02748b111531ed4b284279785ccc36e67c3bc6a))
* **core:** read a project of a deno.json, imports resolved as Deno resolves them ([#418](https://github.com/djodjonx/neosyringe/issues/418)) ([7a22554](https://github.com/djodjonx/neosyringe/commit/7a225540e4b1206aef82f8ebd831c5bf6497bb90))
* **core:** read configs, modules and files through the compiler binding ([8f0f74e](https://github.com/djodjonx/neosyringe/commit/8f0f74e3befdc4fbebb2e15af2c27bfd9190f436))
* **core:** record the plain facts of each class, origin and error in the graph model ([0d07cfb](https://github.com/djodjonx/neosyringe/commit/0d07cfbb7cc29a86d78c726d1a209d1ca18d031e))
* **core:** the native binding opens a session on its own compiler process ([3706dbc](https://github.com/djodjonx/neosyringe/commit/3706dbc8e11d56afcd1c64d151d5fd95a3db93b1))
* **core:** the port reads symbols and types by list and the analysis asks once per file ([2160b5b](https://github.com/djodjonx/neosyringe/commit/2160b5bed4c6141fcd38529cb5241b9e015d5d13))


### Bug Fixes

* **ci:** a breaking marker needs a user row, and core is versioned by minors ([#409](https://github.com/djodjonx/neosyringe/issues/409)) ([28c7731](https://github.com/djodjonx/neosyringe/commit/28c7731af131f56803c457d89b252f6a3cfb74a8))
* **cli:** name the binding in doctor and read the tsconfig and the manifest on TypeScript 7.1 ([c5813b0](https://github.com/djodjonx/neosyringe/commit/c5813b01f6c46a1cdeab7ecbaaaae669407f0807))
* **cli:** read the tokens manifest with the binding in use ([313c80e](https://github.com/djodjonx/neosyringe/commit/313c80e0d790a1e639177e1b2888e1c2023e8909))
* **cli:** wait for the compiler processes to exit before a command returns ([#394](https://github.com/djodjonx/neosyringe/issues/394)) ([6e5cec0](https://github.com/djodjonx/neosyringe/commit/6e5cec04b3d5bbb4bbdbe1bd2a6caf0184c0c730))
* **core:** a watch build recovers from a dead compiler process ([#387](https://github.com/djodjonx/neosyringe/issues/387)) ([705490e](https://github.com/djodjonx/neosyringe/commit/705490ec6c5a6ef755a0bee9957560a400c0d591))
* **core:** build library-typed tokens and computed markers on TypeScript 7.1 ([#386](https://github.com/djodjonx/neosyringe/issues/386)) ([9765999](https://github.com/djodjonx/neosyringe/commit/9765999ee0f2ac1734f8cc5ad564239916fd9c61))
* **core:** compare the Map and Set fields of the golden graphs ([5f34b3e](https://github.com/djodjonx/neosyringe/commit/5f34b3eea5f6ee33483244eaf5a7e671cf7dbe3f))
* **core:** leave the use-site edits on their own syntax, out of the line scope ([f7933d0](https://github.com/djodjonx/neosyringe/commit/f7933d051568b91ec7d6b5024722c29804fc67d8))
* **core:** name a supported TypeScript version on Bun and Deno ([#416](https://github.com/djodjonx/neosyringe/issues/416)) ([16d46be](https://github.com/djodjonx/neosyringe/commit/16d46be5ba23f0cd743ef9726684763e1b513749))
* **core:** read native nodes through their view and name a dead compiler process ([cc73901](https://github.com/djodjonx/neosyringe/commit/cc739018940af5a5ec7b396edb103bafb9668776))
* **core:** read the emit folders where the ratchet counts them ([#404](https://github.com/djodjonx/neosyringe/issues/404)) ([6687bec](https://github.com/djodjonx/neosyringe/commit/6687bec8ecd0159cf64b5dd6d617993ab50c7106))
* **core:** refuse a TypeScript 7 the native binding cannot read, with a clear message ([49c57fe](https://github.com/djodjonx/neosyringe/commit/49c57fe8bd6163eb297edcce633519d91ff3e1b3))
* **core:** resolveNeoMarker refuses a value without getSymbolAtLocation again ([3fe98cb](https://github.com/djodjonx/neosyringe/commit/3fe98cb06cb9b1f951c02d9d5787413db2d89ff4))
* **core:** still read a dispose member that every type inherits ([#398](https://github.com/djodjonx/neosyringe/issues/398)) ([421a8ac](https://github.com/djodjonx/neosyringe/commit/421a8acf23c1409120c1966487fc7d8c446f5a13))
* **core:** the import written for a JSR file is its jsr.io URL ([#418](https://github.com/djodjonx/neosyringe/issues/418)) ([0bb7c91](https://github.com/djodjonx/neosyringe/commit/0bb7c91918729fa3a07d931ffe97641593446756))
* **core:** the native binding answers nameOfDeclaration and substitutionBaseOf like the classic one ([37e84fe](https://github.com/djodjonx/neosyringe/commit/37e84fe0a6e54c9d89a0a1fa7b120aa9fd3b0b31))
* **core:** the native session closes a client it cannot name and reads its pid live ([7226783](https://github.com/djodjonx/neosyringe/commit/72267833b57305c7772f2eb03da2b7b9d892e318))
* **core:** the native session lists token manifests and names unresolved marker imports ([57acc6a](https://github.com/djodjonx/neosyringe/commit/57acc6a40a05c21d8ff555cd72bbcf5f285bb081))
* **core:** the plan reads a file named with backslashes by its name with slashes ([377bb1d](https://github.com/djodjonx/neosyringe/commit/377bb1d6ebe82d1f46b14852911ba1ff66aeb51b))
* **core:** the ratchet sees run-time loads and destructured reads of the compiler ([#401](https://github.com/djodjonx/neosyringe/issues/401)) ([9454abb](https://github.com/djodjonx/neosyringe/commit/9454abb2ad8cd490e9bf45a6d977a6b11f158aff))
* **generator:** a class built in place reads the cache once, an empty listener set is not iterated ([fd5123a](https://github.com/djodjonx/neosyringe/commit/fd5123a8e9f9c6ff972e2a64af04b2bce2e1cba4))
* **generator:** a numbered row reads a lazy cache over instances, budget to 305.79 ([a100e21](https://github.com/djodjonx/neosyringe/commit/a100e212f2d5d6b8ea9127e7b67970fd1f5f51ed))
* **generator:** a sync class singleton above 128 rows is a numbered slot, budget to 363.33 ([bdf72aa](https://github.com/djodjonx/neosyringe/commit/bdf72aad7d252e1b15ccbc197c6bf15f394a3ff7))
* **generator:** fill bodies read the prototype once, size budget to 385.15 and 390.15 ([f6886be](https://github.com/djodjonx/neosyringe/commit/f6886be9ecf6db7a713adba81c857b03012882d8))
* **generator:** fill tables and root sets by statements, split the destroy of more than 128 slots ([e59fac9](https://github.com/djodjonx/neosyringe/commit/e59fac94da721831ab75fe512c5e0182e227ee95))
* **generator:** fill tables and root sets in members of 128 statements, count disposal members ([8f7d98f](https://github.com/djodjonx/neosyringe/commit/8f7d98ffe4d0d84462ac4666c9e0ab9d6a6477a3))
* **generator:** minimal builds a sync class in its _direct_, no create_, size budget to 366.15 ([b08caa2](https://github.com/djodjonx/neosyringe/commit/b08caa2d084d15bb7b44f4577c865fe39b86c620))
* **generator:** short per-service member names with the debug flag off ([87e11fc](https://github.com/djodjonx/neosyringe/commit/87e11fc5b339123083822e5bacf5f9613448bd4c))
* **plugin:** read the project, the use sites and the usage check through the compiler binding ([79ecb9f](https://github.com/djodjonx/neosyringe/commit/79ecb9f1ac1f1bd0ad9e52da23ccbba8f8f1c43f))
* **unplugin:** the replacement of a dead session reads the roots of the project again ([#387](https://github.com/djodjonx/neosyringe/issues/387)) ([909d221](https://github.com/djodjonx/neosyringe/commit/909d221bcda28c6e60fc6f42cbf0c64686692dee))


### Performance Improvements

* **core:** bring the bundler build back to the time of plugin 0.7.0 ([#398](https://github.com/djodjonx/neosyringe/issues/398)) ([1ca4abb](https://github.com/djodjonx/neosyringe/commit/1ca4abb8395e18ab9027d65c14648631b72f734b))
* **core:** native view keeps the answer of four single checker reads ([e41c841](https://github.com/djodjonx/neosyringe/commit/e41c8413e2e8f4148dc160d7d40c32fcef4ceaf5))
* **core:** native view keeps the answer of six more single checker reads ([f662a2a](https://github.com/djodjonx/neosyringe/commit/f662a2a8c7688942ca6a91c6377082b4f1374a50))


### Code Refactoring

* **core:** analysis errors carry plain origin, line and character ([2c1e110](https://github.com/djodjonx/neosyringe/commit/2c1e1100f6c2b34e146c617f3e17a3e911302085))
* **core:** export an explicit list of names ([97a85f7](https://github.com/djodjonx/neosyringe/commit/97a85f7d2a64321f861446a427288352dd2832ca))
* **core:** pass one options object to the generator ([d19b70c](https://github.com/djodjonx/neosyringe/commit/d19b70c8bd4fac2305b9862e086a3ad91af3efd1))
* **core:** the analysis takes its root and validation from an AnalysisContext ([7eb844b](https://github.com/djodjonx/neosyringe/commit/7eb844b5afdecb107fb205a864319ca0f4ea87d9))
* **core:** the generator reads plain data and imports no compiler ([efc3338](https://github.com/djodjonx/neosyringe/commit/efc333810dd20ad88721507bebc740a2887e92b2))

## [4.0.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v3.2.0...neosyringe-core-v4.0.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* **analyzer:** [MG-44] refuse an unknown registration key at the key
* **config:** [MG-43] follow an as const token object to its useInterface calls, refuse the rest
* **config:** [MG-42] read a const class expression provider, refuse any other unreadable one
* **config:** [MG-41] refuse a provider that names no implementation symbol
* **multi:** [MG-40] refuse a required constructor parameter of a multi-only token
* **packaging:** [MG-39] typesVersions for node10, runtime peer of the plugin, attw in distribution
* **core:** [MG-34] refuse a literal resolve outside dependencies in a strict factory build
* **core:** [MG-33] refuse a definePartialConfig call written inside extends
* **generator:** [MG-32] a sync factory that answers a Promise throws NEO_FACTORY_RETURNED_PROMISE, any other value is returned as is.
* **ci:** [MG-31] drop Node 20, test Node 22, 24 and 26, require node >=22
* [MG-29] give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152))
* **core:** [MG-27] refuse an abstract class the container would instantiate ([#148](https://github.com/djodjonx/neosyringe/issues/148))
* **core:** [MG-26] refuse a token type declared by two versions of one package ([#143](https://github.com/djodjonx/neosyringe/issues/143))
* **core:** [MG-25] report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130))
* **unplugin:** [MG-22] report transformer errors as TypeScript diagnostics ([#124](https://github.com/djodjonx/neosyringe/issues/124))
* **unplugin:** [MG-20] [MG-21] resolve the tsconfig from the bundler root and refuse a references-only tsconfig ([#123](https://github.com/djodjonx/neosyringe/issues/123))
* **unplugin:** [MG-19] fail the build when a container call is left untransformed ([#122](https://github.com/djodjonx/neosyringe/issues/122))
* **core:** [MG-18] record an eager start failure on synchronous containers ([#121](https://github.com/djodjonx/neosyringe/issues/121))
* **core:** [MG-17] wait for a factory-built resource before disposing its dependencies ([#119](https://github.com/djodjonx/neosyringe/issues/119))
* **core:** [MG-16] stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117))
* **core:** [MG-15] report a container that is not assigned to a variable in the CLI and the editor ([#116](https://github.com/djodjonx/neosyringe/issues/116))
* **cli:** [MG-14] fail the check when no file or container was analysed ([#115](https://github.com/djodjonx/neosyringe/issues/115))
* **core:** [MG-13] refuse configuration shapes the build cannot read ([#112](https://github.com/djodjonx/neosyringe/issues/112))
* **core:** [MG-04] a disposed value is released through `dispose`, else `Symbol.asyncDispose`, else `Symbol.dispose`, and a symbol member that is neither a function, `null` nor `undefined` throws a `TypeError` ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **core:** [MG-05] a sync factory that calls `initialize()` while its container is initializing gets `NEO_CONTAINER_BUSY` ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **core:** [MG-08] the `destroy()` of a synchronous graph of `dispose()` classes is `async`, and `override()` or `clearOverrides()` called while it settles gets `NEO_CONTAINER_BUSY` ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **core:** [MG-09] a strict build refuses a transient with only a symbol disposer captured by a singleton, with `NEO_DISPOSABLE_TRANSIENT_CAPTURED` ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **core:** [MG-11] `signal` of the factory context is an accessor: `{ ...ctx }` does not copy it and `Object.keys(ctx)` lists one more member ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **core:** [MG-12] the generated `override`, `overrideMany` and `resolveMany` check a factory against its token and no longer take a bare `string` ([#64](https://github.com/djodjonx/neosyringe/issues/64))
* **core:** [MG-35] a `typeof` receiver that asks for a token its container lacks fails with `NEO_MISSING_PROVIDER`, with `validation: 'compatible'` too ([cececf7](https://github.com/djodjonx/neosyringe/commit/cececf75c0342de37d55b83e9b8cb6ae01ae58e2))

### Features

* **ci:** drop Node 20, test Node 22, 24 and 26, require node &gt;=22 ([5021650](https://github.com/djodjonx/neosyringe/commit/50216503bad398754ef28dd9d6ced1fcbef28e3e))
* **config:** read a const class expression provider, refuse any other unreadable one ([925de40](https://github.com/djodjonx/neosyringe/commit/925de40c9bf2ac96ce9c6b2cdea886eacd58b6fd))
* **config:** refuse a provider that names no implementation symbol ([2c52a46](https://github.com/djodjonx/neosyringe/commit/2c52a4619876d720ce9353b98d27fa9224d0ebf8))
* **core:** direct per-registration access and explicit full and minimal profiles (T17) ([#49](https://github.com/djodjonx/neosyringe/issues/49)) ([2ddfadb](https://github.com/djodjonx/neosyringe/commit/2ddfadb5273ce0a2b3ecec18e68dc66240a28f64))
* **core:** stable diagnostics, retention report and explain command (T19) ([#50](https://github.com/djodjonx/neosyringe/issues/50)) ([fc0bbb9](https://github.com/djodjonx/neosyringe/commit/fc0bbb9a87bed0ec123aa9630f992a4cc78a49bc))
* **multi:** refuse a required constructor parameter of a multi-only token ([d772289](https://github.com/djodjonx/neosyringe/commit/d772289a1e6eebd73814d100269fa6dd09cd3f79))
* **packaging:** typesVersions for node10, runtime peer of the plugin, attw in distribution ([d7ac55d](https://github.com/djodjonx/neosyringe/commit/d7ac55d1428f132ff38453c75985c9c74c06af7a))
* support TypeScript 6 in the plugin, the CLI and the editor ([#133](https://github.com/djodjonx/neosyringe/issues/133)) ([32dd7ce](https://github.com/djodjonx/neosyringe/commit/32dd7ce945a064ca9565eb267a40c6304d697d6a))


### Bug Fixes

* **analyzer:** refuse an unknown registration key at the key ([12c4a01](https://github.com/djodjonx/neosyringe/commit/12c4a01f7aa2e0bfbd68748f27b09fab56147a72))
* **ci:** raise the coverage thresholds of the seven packages to their measured floor ([d7eddf5](https://github.com/djodjonx/neosyringe/commit/d7eddf5d3da7ddcdc88a0058409d150a77da5ea3))
* **ci:** repair Windows paths, checkout and archive validation ([#63](https://github.com/djodjonx/neosyringe/issues/63)) ([d8dfed3](https://github.com/djodjonx/neosyringe/commit/d8dfed3b98a585999d596aed45e40ef9dd94372d))
* **ci:** validate release workflow contexts before merge ([#66](https://github.com/djodjonx/neosyringe/issues/66)) ([d29a1a0](https://github.com/djodjonx/neosyringe/commit/d29a1a08de6d3ae5fe47209fd4f78e5940fe9b6e))
* **cli:** fail the check when no file or container was analysed ([#115](https://github.com/djodjonx/neosyringe/issues/115)) ([e9cf2b2](https://github.com/djodjonx/neosyringe/commit/e9cf2b2ca3ae87e4e19cf6178b43ee2dc558c49a))
* **config:** a later spread refuses an as const member, a cast is not refused ([7e8d99d](https://github.com/djodjonx/neosyringe/commit/7e8d99d7819c9ec8fe40d5896543128f76183b49))
* **config:** a named class expression provider has no property token to read ([dfdf785](https://github.com/djodjonx/neosyringe/commit/dfdf7854b45befff03d2d2bae9c5607ad8b58c2f))
* **config:** follow an as const token object to its useInterface calls, refuse the rest ([588415f](https://github.com/djodjonx/neosyringe/commit/588415fe28406ec6b040e50e383142ebb7e665d7))
* **core:** canonical token identity without silent collision (T02) ([#37](https://github.com/djodjonx/neosyringe/issues/37)) ([c8be9d5](https://github.com/djodjonx/neosyringe/commit/c8be9d5e65f8fd170ba7bfd65e8aff3b9047913b))
* **core:** closed optimization mode with roots, eager and safe graph pruning (T16) ([#48](https://github.com/djodjonx/neosyringe/issues/48)) ([f20cab3](https://github.com/djodjonx/neosyringe/commit/f20cab3c3bc90fb521d292f8faaa75cdb1d7da31))
* **core:** dispose dependents before the services they depend on ([#118](https://github.com/djodjonx/neosyringe/issues/118)) ([96c1a9a](https://github.com/djodjonx/neosyringe/commit/96c1a9afe7b7bf3e5d3719279a38bd63f38083ef))
* **core:** emit generated code that typechecks under strict compiler flags ([#138](https://github.com/djodjonx/neosyringe/issues/138)) ([a66f324](https://github.com/djodjonx/neosyringe/commit/a66f324a7fb182754558993a9bf4ea2cc154dd10))
* **core:** follow a typeof annotation to its container when a receiver is classified ([cececf7](https://github.com/djodjonx/neosyringe/commit/cececf75c0342de37d55b83e9b8cb6ae01ae58e2))
* **core:** follow the result of createScope() to its container in strict usage checks ([#57](https://github.com/djodjonx/neosyringe/issues/57)) ([84ceafd](https://github.com/djodjonx/neosyringe/commit/84ceafd8865171a54383dd4003be559ce7783a68))
* **core:** give each multi contribution its own state, cache key and disposal (T08) ([#44](https://github.com/djodjonx/neosyringe/issues/44)) ([79e5409](https://github.com/djodjonx/neosyringe/commit/79e540904b849bc9885f54cb3fd0b056870e96d7))
* **core:** ignore an abort that arrives after initialization completed ([#140](https://github.com/djodjonx/neosyringe/issues/140)) ([1da5f26](https://github.com/djodjonx/neosyringe/commit/1da5f26ef6ca2541207b7cc743c5f0717ac86fa0))
* **core:** keep the disposal key and failed keys in locals, destroy writes no property ([5402630](https://github.com/djodjonx/neosyringe/commit/54026307b0233779b520d8c81de282383cd4b9a8))
* **core:** keep the process alive when a disposer rejects during destroy ([#114](https://github.com/djodjonx/neosyringe/issues/114)) ([a54b4e7](https://github.com/djodjonx/neosyringe/commit/a54b4e7ceb4163d297bbfca18f5deee8a3a5b7ca))
* **core:** key parent-provided factory dependencies by their token id ([#125](https://github.com/djodjonx/neosyringe/issues/125)) ([4901794](https://github.com/djodjonx/neosyringe/commit/49017944026ba15d8af625be73c67808c9f2cdab))
* **core:** name the token in runtime lifecycle errors ([#141](https://github.com/djodjonx/neosyringe/issues/141)) ([d4494ce](https://github.com/djodjonx/neosyringe/commit/d4494ce2fa838691858cc7a21be7b5c4c4e15592))
* **core:** one constructor signature and registration graph for both analysis paths (T04) ([#38](https://github.com/djodjonx/neosyringe/issues/38)) ([a6f51ed](https://github.com/djodjonx/neosyringe/commit/a6f51edc48113263bd10c056008e8b29727834ec))
* **core:** origin memo tests name the file as TypeScript does and parse the lib once ([84591a5](https://github.com/djodjonx/neosyringe/commit/84591a52c90e0332a7e7b19d2c9181b9c825558f))
* **core:** own, dispose and scope resources explicitly with terminal destroy and createScope (T09) ([#46](https://github.com/djodjonx/neosyringe/issues/46)) ([06cec7a](https://github.com/djodjonx/neosyringe/commit/06cec7afa89fd8722ef7e31f469264de52e73af9))
* **core:** qualify package distribution and publish token manifests between packages (T15) ([#45](https://github.com/djodjonx/neosyringe/issues/45)) ([a324a56](https://github.com/djodjonx/neosyringe/commit/a324a56215277d3a6a2c913f3eb104d11f5d46c9))
* **core:** record an eager start failure on synchronous containers ([#121](https://github.com/djodjonx/neosyringe/issues/121)) ([94cd019](https://github.com/djodjonx/neosyringe/commit/94cd019590d5269219b2567fc8bb60de65fa8b7e))
* **core:** refuse a definePartialConfig call written inside extends ([50718ea](https://github.com/djodjonx/neosyringe/commit/50718eaaaa99c6fa69c665e437b5d00533d9eebd))
* **core:** refuse a disposable transient captured by a singleton ([#56](https://github.com/djodjonx/neosyringe/issues/56)) ([9694a46](https://github.com/djodjonx/neosyringe/commit/9694a46a23a191aa88b2431402fcb6dae0ae9f0f))
* **core:** refuse a literal resolve outside dependencies in a strict factory build ([a56445e](https://github.com/djodjonx/neosyringe/commit/a56445e7bc7c4e7bdb0b5935f625fd08df312624))
* **core:** refuse a token type declared by two versions of one package ([#143](https://github.com/djodjonx/neosyringe/issues/143)) ([33f7f18](https://github.com/djodjonx/neosyringe/commit/33f7f18eaae423b8652f9812ff85a943dbe88861))
* **core:** refuse an abstract class the container would instantiate ([#148](https://github.com/djodjonx/neosyringe/issues/148)) ([47de1ee](https://github.com/djodjonx/neosyringe/commit/47de1eeb7c4ba93b15fa3e3207126a8aa5fcbec2))
* **core:** refuse configuration shapes the build cannot read ([#112](https://github.com/djodjonx/neosyringe/issues/112)) ([6f71699](https://github.com/djodjonx/neosyringe/commit/6f71699fcff2a64a153547f54f8d759fbbd0d9ef))
* **core:** report a container that is not assigned to a variable in the CLI and the editor ([#116](https://github.com/djodjonx/neosyringe/issues/116)) ([f307c2a](https://github.com/djodjonx/neosyringe/commit/f307c2adcaeeb3f0559eb6a8639a5cbc05d3af66))
* **core:** report unreadable tokens at their registration and show analysis failures ([#130](https://github.com/djodjonx/neosyringe/issues/130)) ([b0a331a](https://github.com/djodjonx/neosyringe/commit/b0a331acddc3c138155942e5f978ee9fb5e668ea))
* **core:** reset caches on override and clearOverrides, build-time testOverrides (T10) ([#47](https://github.com/djodjonx/neosyringe/issues/47)) ([4ac260c](https://github.com/djodjonx/neosyringe/commit/4ac260c6fe20c59edb95a233e364b2cb2b2113e8))
* **core:** resolve { all } of an open parent multi token in child factories ([#54](https://github.com/djodjonx/neosyringe/issues/54)) ([65f3521](https://github.com/djodjonx/neosyringe/commit/65f3521ef28c6c64c4817ba16247b7b636bb60c6))
* **core:** shared async initialization with an explicit container state machine (T07) ([#43](https://github.com/djodjonx/neosyringe/issues/43)) ([d4c149a](https://github.com/djodjonx/neosyringe/commit/d4c149a1bbf0cb90382275b3bb5f6ee57de01fbd))
* **core:** stop child containers from retaining parent transients ([#120](https://github.com/djodjonx/neosyringe/issues/120)) ([bcc5dfb](https://github.com/djodjonx/neosyringe/commit/bcc5dfbc9d3c3e48c35051f8104bcc5e5a35d324))
* **core:** stop every build tool on a TypeScript outside the supported range ([#117](https://github.com/djodjonx/neosyringe/issues/117)) ([a06beb6](https://github.com/djodjonx/neosyringe/commit/a06beb6e453052a69dee2e026eff37c2664563bd))
* **core:** validate factory dependencies in the graph and limit the factory context (T05) ([#39](https://github.com/djodjonx/neosyringe/issues/39)) ([3ad0be1](https://github.com/djodjonx/neosyringe/commit/3ad0be187bb61e5dc6bb7f858f355b4e41b1a105))
* **core:** validate resolve and resolveAll against the container each call targets (T06) ([#42](https://github.com/djodjonx/neosyringe/issues/42)) ([cfc9347](https://github.com/djodjonx/neosyringe/commit/cfc9347e996cfefba63a874fe9c5c79a27801d83))
* **core:** wait for a factory-built resource before disposing its dependencies ([#119](https://github.com/djodjonx/neosyringe/issues/119)) ([35caad3](https://github.com/djodjonx/neosyringe/commit/35caad33e122271e279a364009a6c6821f8fb91c))
* **generator:** a container reads the globals of the realm, never a binding of its file ([f35b781](https://github.com/djodjonx/neosyringe/commit/f35b781622e0fcf04074468e1ed458799c36c159))
* **generator:** a name of the user is not captured by a generated local ([18131d9](https://github.com/djodjonx/neosyringe/commit/18131d9b94f13e242621b6f3b25c90f5bba90179))
* **generator:** create _borrowed on the first borrow, a seedless container and scope hold undefined ([cd93c49](https://github.com/djodjonx/neosyringe/commit/cd93c49d772d4bf898e36cb49b5909134cda3c35))
* **generator:** refuse a promise from a sync factory and keep a thenable service ([dbdcc5a](https://github.com/djodjonx/neosyringe/commit/dbdcc5a4b91a6cd61d4d553d8d74c7ea352cc8fc))
* **generator:** the life-hoisted minimal constructor assigns name only, the states are class fields ([f2d7d48](https://github.com/djodjonx/neosyringe/commit/f2d7d4895254a1ea38e5ccb331aff7f254fd6a6e))
* give CommonJS consumers their own declarations under node16 ([#152](https://github.com/djodjonx/neosyringe/issues/152)) ([ed04d33](https://github.com/djodjonx/neosyringe/commit/ed04d336e38af2d51198e0a96e2af853ce4b4376))
* **multi:** align both paths on the consumer name, partial consumers and parent multi ([1bb2c47](https://github.com/djodjonx/neosyringe/commit/1bb2c478ad7c33706f3ec0c188c81331fae2acc7))
* **neosyringe:** align public container types with generated capabilities (T03) ([#34](https://github.com/djodjonx/neosyringe/issues/34)) ([c2bb025](https://github.com/djodjonx/neosyringe/commit/c2bb025261e92d0d93285ce84fe707fae45edc03))
* preserve generated token types and qualify exact release archives ([#65](https://github.com/djodjonx/neosyringe/issues/65)) ([5ba3347](https://github.com/djodjonx/neosyringe/commit/5ba3347a74a9cc6b49780dc436949d76093e232a))
* **release:** publish npm packages with a valid provenance statement ([#111](https://github.com/djodjonx/neosyringe/issues/111)) ([3a81fd6](https://github.com/djodjonx/neosyringe/commit/3a81fd6adc4ae874f503340731b43c77009fa55d))
* **unplugin:** annotate generated containers and definePartialConfig calls as PURE (T14) ([#36](https://github.com/djodjonx/neosyringe/issues/36)) ([33dc374](https://github.com/djodjonx/neosyringe/commit/33dc3741921fce3a464d6493b33f3d9072971286))
* **unplugin:** announce an invalid resolve call and name the receivers that work ([dddc677](https://github.com/djodjonx/neosyringe/commit/dddc6770df2952b1d02c2d2f9a23b9c2866786fd))
* **unplugin:** fail the build when a container call is left untransformed ([#122](https://github.com/djodjonx/neosyringe/issues/122)) ([5fb89f7](https://github.com/djodjonx/neosyringe/commit/5fb89f7c9342c44013816bf84730d5eedbeda935))
* **unplugin:** one compilation session for plugin, transformer and CLI (T11) ([#40](https://github.com/djodjonx/neosyringe/issues/40)) ([d02a5da](https://github.com/djodjonx/neosyringe/commit/d02a5da1498a7fa4d6bffba773eff9f5584021d0))
* **unplugin:** recognise NeoSyringe markers by symbol provenance (T01) ([#35](https://github.com/djodjonx/neosyringe/issues/35)) ([f997f0f](https://github.com/djodjonx/neosyringe/commit/f997f0f253d7ba703ce8982fe57f48d5b3932282))
* **unplugin:** report transformer errors as TypeScript diagnostics ([#124](https://github.com/djodjonx/neosyringe/issues/124)) ([73df310](https://github.com/djodjonx/neosyringe/commit/73df310a113a4cd1d8aff29c5ff015c960f7b4f3))
* **unplugin:** resolve the tsconfig from the bundler root and refuse a references-only tsconfig ([#123](https://github.com/djodjonx/neosyringe/issues/123)) ([f657262](https://github.com/djodjonx/neosyringe/commit/f65726278a37cb43ed111fb0980dfb7e405385ac))


### Performance Improvements

* **core:** an Analyzer call answers each origin path once ([885e8d3](https://github.com/djodjonx/neosyringe/commit/885e8d3acfedf4e016d7f1ab3c0cd72977920015))
* **core:** an early disposal slot calls _neoPend only for a truthy result ([ed582d1](https://github.com/djodjonx/neosyringe/commit/ed582d1822776959d7b48189feda9d02e791677e))
* **lsp:** skip the project analysis for files without container calls ([#149](https://github.com/djodjonx/neosyringe/issues/149)) ([d1be754](https://github.com/djodjonx/neosyringe/commit/d1be7543af2ae2601d82ecd54bbfe43c3190e3cc))

## [3.2.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v3.1.2...neosyringe-core-v3.2.0) (2026-09-12)


### Features

* **core:** build-time debug option to strip _graph/_dependencyGraph data ([d381f06](https://github.com/djodjonx/neosyringe/commit/d381f06768143df7e559a9c1cf689a083287dc9a))
* **core:** container.on('resolve', listener) hook for cross-cutting concerns ([6bdeaeb](https://github.com/djodjonx/neosyringe/commit/6bdeaeb2a61ac3b05e8a966ebd67074a1bd1cc2d))
* **core:** resolve class tokens across useContainer, plus DX fixes ([c67b158](https://github.com/djodjonx/neosyringe/commit/c67b1589f10db17d14ce0ff964e00624da459160))


### Bug Fixes

* **core:** debug option is opt-in, not opt-out ([026af10](https://github.com/djodjonx/neosyringe/commit/026af1038a03268cec1669bb04ea4cfc6c7919e3))
* **core:** disable container.override() when NODE_ENV=production ([d85f619](https://github.com/djodjonx/neosyringe/commit/d85f619c61cf4877f144eebacde26efd69954ce0))

## [3.1.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v3.1.1...neosyringe-core-v3.1.2) (2026-09-11)


### Bug Fixes

* **core:** reject unsupported defineBuilderConfig() shapes at build time ([bf06faf](https://github.com/djodjonx/neosyringe/commit/bf06faf949cce70c9aa2873f940891806fe4d5f5))

## [3.1.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v3.1.0...neosyringe-core-v3.1.1) (2026-09-11)


### Bug Fixes

* **core:** fix useContainer parent/child wiring and same-file class collision ([9882d41](https://github.com/djodjonx/neosyringe/commit/9882d4155cf27fa26567eedaf67575a352365c5b))

## [3.1.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v3.0.1...neosyringe-core-v3.1.0) (2026-06-15)


### Features

* add expectedExternalTokens to ConfigGraph ([804b375](https://github.com/djodjonx/neosyringe/commit/804b3753c18abffee4d1e89b5d58d611f69f7cf6))
* extract expects tokens in ConfigCollector ([7b6b080](https://github.com/djodjonx/neosyringe/commit/7b6b08074ad84a5011760860485c2bda0b7d5721))
* suppress partial expects errors and validate builder assembly (Phase 1 + 2) ([ae325ad](https://github.com/djodjonx/neosyringe/commit/ae325adf20e2b8fcdf06e35e3a9c7d49abdc655d))


### Bug Fixes

* add cross-file comparison comment and inherited-token Phase 2 test ([d7f98d2](https://github.com/djodjonx/neosyringe/commit/d7f98d270402a1d5f43cdd57cac145eeb2310d33))
* address review feedback on expects feature ([11ff467](https://github.com/djodjonx/neosyringe/commit/11ff4673f2ec9d1e96599159fe5402c95d2ca3c7))
* handle non-callable and async providers in useProperty type check ([73d15df](https://github.com/djodjonx/neosyringe/commit/73d15df7ecc4986f65c999b3d3a981ed8a8bc19d))
* validate useProperty&lt;T&gt; provider return type against T ([f6754aa](https://github.com/djodjonx/neosyringe/commit/f6754aa95f11b6ad88b3a35135fb75b1f128dafb))

## [3.0.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v3.0.0...neosyringe-core-v3.0.1) (2026-06-12)


### Bug Fixes

* prefix inline namespace imports and strip TS extensions ([3bd1335](https://github.com/djodjonx/neosyringe/commit/3bd1335a103488b816fb99f89decfdb7e9d66da7))
* use namespace import for default exports to prevent bundler ReferenceError ([061dd2f](https://github.com/djodjonx/neosyringe/commit/061dd2f2090a51ff3e6745dcda9db9ce3187124d))

## [3.0.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v2.2.3...neosyringe-core-v3.0.0) (2026-06-11)


### ⚠ BREAKING CHANGES

* **core:** NeoContainer class is no longer exported automatically. Only the container instance variable respects the user's export choice.

### Features

* add type inference to container resolve method ([14cb50c](https://github.com/djodjonx/neosyringe/commit/14cb50c5a59dbcafef380c00d862c265f02825f9))
* **analyzer:** collect multi-registrations into multiNodes ([8b2c919](https://github.com/djodjonx/neosyringe/commit/8b2c919b7817a118e9b69ac42ea0ca0e12098c98))
* **analyzer:** detect async factories and reject async+transient combination ([de1687c](https://github.com/djodjonx/neosyringe/commit/de1687cd1dce7e4d85c52b7aa69e39b74bd93df0))
* **analyzer:** detect IDisposable and IAsyncDisposable on class registrations ([acefbdb](https://github.com/djodjonx/neosyringe/commit/acefbdbaaff473914da596aa307a827fc2a61796))
* **analyzer:** detect useValue registrations and reject primitive tokens ([c5921f1](https://github.com/djodjonx/neosyringe/commit/c5921f19e808154961b07c25ee8c78ddd06cf89f))
* **core:** add Analyzer.extractAll() ([dc44cad](https://github.com/djodjonx/neosyringe/commit/dc44cad451a17207cbba653636fc5cea12e8ff92))
* **core:** add ILogger abstraction to TokenResolverService ([aa38741](https://github.com/djodjonx/neosyringe/commit/aa38741025f414787169850637a2c1a4adef9930))
* **core:** add missing dependency validator ([027ae10](https://github.com/djodjonx/neosyringe/commit/027ae10ac41c47713573e95b48fc78e77331376a))
* **core:** add modular analyzer components ([ee07643](https://github.com/djodjonx/neosyringe/commit/ee07643bb4dd33c7ab28fafd8bb1e9fe6a1b5b2a))
* **core:** implement generator logic ([59d34c6](https://github.com/djodjonx/neosyringe/commit/59d34c6083621eb856f6b316821237f85fe855b4))
* **core:** init @djodjonx/neosyringe-core package (analyzer) ([1563a44](https://github.com/djodjonx/neosyringe/commit/1563a440d8358140addffea7ebe231d2992b72f9))
* **core:** refactor GraphValidator to collect all errors ([f84f414](https://github.com/djodjonx/neosyringe/commit/f84f4144c1f85616796108fb269bd5aed67eab80))
* **core:** respect user's export modifier for NeoContainer ([05efdf2](https://github.com/djodjonx/neosyringe/commit/05efdf272cb47e6471dcb0fcf22bd55203177983))
* **core:** support export default defineBuilderConfig() without variable ([0e098b4](https://github.com/djodjonx/neosyringe/commit/0e098b4da0db2195f680e0ab39b504b20ed2f606))
* **core:** support multiple containers per file ([3e17801](https://github.com/djodjonx/neosyringe/commit/3e1780191bb48fe37dba05f973c796350b64262d))
* **generator:** emit dispose() calls in destroy() for IDisposable services ([97301f4](https://github.com/djodjonx/neosyringe/commit/97301f4b52c55ee45df81ef61cae90e88d096144))
* **generator:** emit initialize() and _initialized guard for async factories ([7f4ed88](https://github.com/djodjonx/neosyringe/commit/7f4ed88a64e66a71157e53b7740066c58bc7698c))
* **generator:** emit value factory for type=value registrations ([22b8a26](https://github.com/djodjonx/neosyringe/commit/22b8a267671206685248f0a2f5503ce4eccb5b28))
* **generator:** generate indexed factories and resolveAll() for multi-tokens ([66cc910](https://github.com/djodjonx/neosyringe/commit/66cc910637510628cd7f9ea1e50a794052d9770b))
* **lsp:** detect multiple errors simultaneously ([a54f7ad](https://github.com/djodjonx/neosyringe/commit/a54f7adb21b9f6802145a49b00ebd2a563506405))
* **lsp:** display original code in duplicate error messages ([a8d4783](https://github.com/djodjonx/neosyringe/commit/a8d47839c0b1cb19374dfad70346acd1818849dc))
* **types:** add 'value' registration type and useValue to Injection ([a65d368](https://github.com/djodjonx/neosyringe/commit/a65d368a886c019d7bb15fea0fd74e90184d9699))
* **types:** add AsyncContainer interface and isAsync to ServiceDefinition ([3149ebb](https://github.com/djodjonx/neosyringe/commit/3149ebbb5ad1606c518e3bf5b0c6d899ed356605))
* **types:** add IDisposable, IAsyncDisposable and destroy() to Container ([f0eb00b](https://github.com/djodjonx/neosyringe/commit/f0eb00ba24fa6df1fe5b30a7b16c54125884a1a7))
* **types:** add multi registration support to Injection and Container ([060b89b](https://github.com/djodjonx/neosyringe/commit/060b89b8da4f0dab9df066abb651384118b7c230))


### Bug Fixes

* address all 15 code review issues ([d66a26a](https://github.com/djodjonx/neosyringe/commit/d66a26af5be3de7e5e4ce521eb689a9fcdf155c7))
* address all remaining code review issues ([2ce9310](https://github.com/djodjonx/neosyringe/commit/2ce9310ce3da4bb49d6ab9b540d7eee9a06aae94))
* address code review feedback ([75fe611](https://github.com/djodjonx/neosyringe/commit/75fe611c933e5ddce015a9c59296af85ea95a9ea))
* address PR review feedback (C2, C4, C5, C6, C7) ([05bd819](https://github.com/djodjonx/neosyringe/commit/05bd8193ebf825e9acbba9f3c41afd8a3a53d085))
* **analyzer,test:** alias resolution in ConfigCollector; add async-factory+disposable test ([82fe862](https://github.com/djodjonx/neosyringe/commit/82fe86234528dbae07a01efbf12aa8136be4c924))
* **analyzer:** add useValue support to LSP path and reject class token useValue ([9bfda9a](https://github.com/djodjonx/neosyringe/commit/9bfda9ae92faa903065b8cecefcdf04484625697))
* **analyzer:** fix useValue+multi routing and extract mixed-multi guard helper ([1962969](https://github.com/djodjonx/neosyringe/commit/19629699b64e44a0dc7c500235612eb23ef00045))
* capture default export references at module scope for rolldown compatibility ([19e910b](https://github.com/djodjonx/neosyringe/commit/19e910bf0a95926278064945f988476591586897))
* **ci:** build packages before running tests ([554f630](https://github.com/djodjonx/neosyringe/commit/554f630b1c85bc3facd3d5d865acb09f2e042a35))
* **cli,unplugin,core:** remove deprecated GraphValidator.validate() and report all errors ([e29df2c](https://github.com/djodjonx/neosyringe/commit/e29df2c271df8e39faa84c4166b0ea51d8499151))
* **core,lsp,unplugin:** fix type validation bugs and eliminate code duplication ([92fa8cd](https://github.com/djodjonx/neosyringe/commit/92fa8cd68debfcdcebb791e0e9c9165d628dba86))
* **core:** address code-review issues — guard duplication and struct mutation ([5a6e48d](https://github.com/djodjonx/neosyringe/commit/5a6e48dcb2afc4e73067d1ee49f035044cfac27b))
* **core:** address Copilot PR review comments ([0ff8292](https://github.com/djodjonx/neosyringe/commit/0ff8292b9b1e98bfe4b4bedd65c8381a104789c6))
* **core:** detect cycles involving multi-injection tokens in CycleValidator ([92e3c2a](https://github.com/djodjonx/neosyringe/commit/92e3c2a04923df996e7a5940493c9c4ddef96e06))
* **core:** emit one cycle error per multi-provider instead of only the first ([4e74a25](https://github.com/djodjonx/neosyringe/commit/4e74a2530c1d2569e653138b519e3a0e37bf770f))
* **core:** export generateTokenId from analyzer index ([a59a2cd](https://github.com/djodjonx/neosyringe/commit/a59a2cdd5549c5ad86c963fb903ed05615da5a33))
* **core:** include multi-registration tokens in missing-dep available set ([badacba](https://github.com/djodjonx/neosyringe/commit/badacba6c3aa4fc216fcdb68fdf0de2122479923))
* **core:** preserve first-match semantics in buildNameIndex ([7cf69ce](https://github.com/djodjonx/neosyringe/commit/7cf69ce05319ec24182b473001ba500121f557c5))
* **core:** resolve property tokens in DependencyAnalyzer to prevent false missing-dep errors ([250e5ae](https://github.com/djodjonx/neosyringe/commit/250e5ae4504aa4aed0a071f775b550e3c51930a5))
* **core:** unify getHashedTokenIdFromType with getTypeId to prevent type alias token mismatch ([ee580ef](https://github.com/djodjonx/neosyringe/commit/ee580ef03282b69cde18db28d5c8edf1f8f1179f))
* **core:** use per-node lifecycle in generateResolveAllMethod ([aae2864](https://github.com/djodjonx/neosyringe/commit/aae28641d1b3ca5e9f821d17957a123c02b586ad))
* **core:** use TSContext.projectRoot in HashUtils instead of process.cwd() ([f67fbce](https://github.com/djodjonx/neosyringe/commit/f67fbce1c14458979c887c2aa58ca85b581be591))
* default export class name in generated code ([28396b3](https://github.com/djodjonx/neosyringe/commit/28396b3a28cd9221bbd02ee387d6b2265afe6846))
* **errors:** normalize missing-injection message and add error reference doc ([c79e2d4](https://github.com/djodjonx/neosyringe/commit/c79e2d40997ae4bf8ec79c6991912cd645de58ee))
* **generator:** honour lifecycle for multi-nodes and fix namespace import in resolveAll ([f51bdbf](https://github.com/djodjonx/neosyringe/commit/f51bdbf742e6a0e1e8b6532383097fb490c2d970))
* lsp missing injection for imported classes ([b9bf8eb](https://github.com/djodjonx/neosyringe/commit/b9bf8ebe26fb0355b3a688fb1feaa314a862eadb))
* **lsp,validators:** extend validators to cover multiInjections and valueErrors ([6200608](https://github.com/djodjonx/neosyringe/commit/6200608824c834ace8e95be99153670cde7dd18f))
* normalize sourceFileName paths for Windows ([4f6cb2c](https://github.com/djodjonx/neosyringe/commit/4f6cb2cb7b47ad4336bf63242c614f74aa4acf0d))
* **tests:** update LegacyContainer test for JSON.stringify containerName and add feature plans ([4922387](https://github.com/djodjonx/neosyringe/commit/492238729f63ebf58f1298a9b6e6f3883fe202e5))
* **tests:** use source imports instead of published packages ([0f92646](https://github.com/djodjonx/neosyringe/commit/0f926468cc75aaa03eb53242c2eaa187aa9ce269))
* **test:** update error message to match normalized missing injection wording ([1439564](https://github.com/djodjonx/neosyringe/commit/143956419f696b562482d7c8373a01d1bc3927f6))
* use local import alias for default export class in generated code ([b84384e](https://github.com/djodjonx/neosyringe/commit/b84384ead4f59cacd72aaea222ac4a4012648e28))
* **validator:** skip type and dependency checks for value registrations ([a7754e5](https://github.com/djodjonx/neosyringe/commit/a7754e58ccf45da853a62c1f2fa13f083b371414))


### Performance Improvements

* **core:** cache per-file identifier index in ConfigCollector ([edc4036](https://github.com/djodjonx/neosyringe/commit/edc403620a02d38549bbc24fefe6e4f0a1e89984))
* **core:** replace O(n) findConfigByName with O(1) name index in TokenResolver ([a814759](https://github.com/djodjonx/neosyringe/commit/a814759762daa6c70aecf91292c1a588a450b64e))

## [2.2.3](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v2.2.2...neosyringe-core-v2.2.3) (2026-06-11)


### Bug Fixes

* capture default export references at module scope for rolldown compatibility ([19e910b](https://github.com/djodjonx/neosyringe/commit/19e910bf0a95926278064945f988476591586897))

## [2.2.2](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v2.2.1...neosyringe-core-v2.2.2) (2026-06-11)


### Bug Fixes

* use local import alias for default export class in generated code ([b84384e](https://github.com/djodjonx/neosyringe/commit/b84384ead4f59cacd72aaea222ac4a4012648e28))

## [2.2.1](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v2.2.0...neosyringe-core-v2.2.1) (2026-06-10)


### Bug Fixes

* default export class name in generated code ([28396b3](https://github.com/djodjonx/neosyringe/commit/28396b3a28cd9221bbd02ee387d6b2265afe6846))
* lsp missing injection for imported classes ([b9bf8eb](https://github.com/djodjonx/neosyringe/commit/b9bf8ebe26fb0355b3a688fb1feaa314a862eadb))

## [2.2.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v2.1.0...neosyringe-core-v2.2.0) (2026-06-10)


### Features

* **core:** add Analyzer.extractAll() ([dc44cad](https://github.com/djodjonx/neosyringe/commit/dc44cad451a17207cbba653636fc5cea12e8ff92))


### Bug Fixes

* **core:** include multi-registration tokens in missing-dep available set ([badacba](https://github.com/djodjonx/neosyringe/commit/badacba6c3aa4fc216fcdb68fdf0de2122479923))
* **core:** use per-node lifecycle in generateResolveAllMethod ([aae2864](https://github.com/djodjonx/neosyringe/commit/aae28641d1b3ca5e9f821d17957a123c02b586ad))
* normalize sourceFileName paths for Windows ([4f6cb2c](https://github.com/djodjonx/neosyringe/commit/4f6cb2cb7b47ad4336bf63242c614f74aa4acf0d))


### Performance Improvements

* **core:** cache per-file identifier index in ConfigCollector ([edc4036](https://github.com/djodjonx/neosyringe/commit/edc403620a02d38549bbc24fefe6e4f0a1e89984))

## [2.1.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v2.0.0...neosyringe-core-v2.1.0) (2026-05-06)


### Features

* **core:** add ILogger abstraction to TokenResolverService ([aa38741](https://github.com/djodjonx/neosyringe/commit/aa38741025f414787169850637a2c1a4adef9930))


### Bug Fixes

* address all 15 code review issues ([d66a26a](https://github.com/djodjonx/neosyringe/commit/d66a26af5be3de7e5e4ce521eb689a9fcdf155c7))
* address all remaining code review issues ([2ce9310](https://github.com/djodjonx/neosyringe/commit/2ce9310ce3da4bb49d6ab9b540d7eee9a06aae94))
* address code review feedback ([75fe611](https://github.com/djodjonx/neosyringe/commit/75fe611c933e5ddce015a9c59296af85ea95a9ea))
* address PR review feedback (C2, C4, C5, C6, C7) ([05bd819](https://github.com/djodjonx/neosyringe/commit/05bd8193ebf825e9acbba9f3c41afd8a3a53d085))
* **core:** address code-review issues — guard duplication and struct mutation ([5a6e48d](https://github.com/djodjonx/neosyringe/commit/5a6e48dcb2afc4e73067d1ee49f035044cfac27b))
* **core:** address Copilot PR review comments ([0ff8292](https://github.com/djodjonx/neosyringe/commit/0ff8292b9b1e98bfe4b4bedd65c8381a104789c6))
* **core:** detect cycles involving multi-injection tokens in CycleValidator ([92e3c2a](https://github.com/djodjonx/neosyringe/commit/92e3c2a04923df996e7a5940493c9c4ddef96e06))
* **core:** emit one cycle error per multi-provider instead of only the first ([4e74a25](https://github.com/djodjonx/neosyringe/commit/4e74a2530c1d2569e653138b519e3a0e37bf770f))
* **core:** preserve first-match semantics in buildNameIndex ([7cf69ce](https://github.com/djodjonx/neosyringe/commit/7cf69ce05319ec24182b473001ba500121f557c5))
* **core:** resolve property tokens in DependencyAnalyzer to prevent false missing-dep errors ([250e5ae](https://github.com/djodjonx/neosyringe/commit/250e5ae4504aa4aed0a071f775b550e3c51930a5))
* **core:** unify getHashedTokenIdFromType with getTypeId to prevent type alias token mismatch ([ee580ef](https://github.com/djodjonx/neosyringe/commit/ee580ef03282b69cde18db28d5c8edf1f8f1179f))
* **core:** use TSContext.projectRoot in HashUtils instead of process.cwd() ([f67fbce](https://github.com/djodjonx/neosyringe/commit/f67fbce1c14458979c887c2aa58ca85b581be591))


### Performance Improvements

* **core:** replace O(n) findConfigByName with O(1) name index in TokenResolver ([a814759](https://github.com/djodjonx/neosyringe/commit/a814759762daa6c70aecf91292c1a588a450b64e))

## [2.0.0](https://github.com/djodjonx/neosyringe/compare/neosyringe-core-v1.3.0...neosyringe-core-v2.0.0) (2026-04-21)


### ⚠ BREAKING CHANGES

* **core:** NeoContainer class is no longer exported automatically. Only the container instance variable respects the user's export choice.

### Features

* add type inference to container resolve method ([14cb50c](https://github.com/djodjonx/neosyringe/commit/14cb50c5a59dbcafef380c00d862c265f02825f9))
* **analyzer:** collect multi-registrations into multiNodes ([3209d3e](https://github.com/djodjonx/neosyringe/commit/3209d3ee11c1769d5d7e4637bda136b1406b793e))
* **analyzer:** detect async factories and reject async+transient combination ([139cdee](https://github.com/djodjonx/neosyringe/commit/139cdee8702ecbfe42c1f5cbd1f07c4926b17196))
* **analyzer:** detect IDisposable and IAsyncDisposable on class registrations ([7dfe5fc](https://github.com/djodjonx/neosyringe/commit/7dfe5fc79ba6960d0d524ff1f569a55a3390221f))
* **analyzer:** detect useValue registrations and reject primitive tokens ([b2e5136](https://github.com/djodjonx/neosyringe/commit/b2e51367577f9d89c98e6c4720155395c761ae0c))
* **core:** add missing dependency validator ([027ae10](https://github.com/djodjonx/neosyringe/commit/027ae10ac41c47713573e95b48fc78e77331376a))
* **core:** add modular analyzer components ([ee07643](https://github.com/djodjonx/neosyringe/commit/ee07643bb4dd33c7ab28fafd8bb1e9fe6a1b5b2a))
* **core:** implement generator logic ([59d34c6](https://github.com/djodjonx/neosyringe/commit/59d34c6083621eb856f6b316821237f85fe855b4))
* **core:** init @djodjonx/neosyringe-core package (analyzer) ([1563a44](https://github.com/djodjonx/neosyringe/commit/1563a440d8358140addffea7ebe231d2992b72f9))
* **core:** refactor GraphValidator to collect all errors ([f84f414](https://github.com/djodjonx/neosyringe/commit/f84f4144c1f85616796108fb269bd5aed67eab80))
* **core:** respect user's export modifier for NeoContainer ([05efdf2](https://github.com/djodjonx/neosyringe/commit/05efdf272cb47e6471dcb0fcf22bd55203177983))
* **core:** support export default defineBuilderConfig() without variable ([0e098b4](https://github.com/djodjonx/neosyringe/commit/0e098b4da0db2195f680e0ab39b504b20ed2f606))
* **core:** support multiple containers per file ([3e17801](https://github.com/djodjonx/neosyringe/commit/3e1780191bb48fe37dba05f973c796350b64262d))
* **generator:** emit dispose() calls in destroy() for IDisposable services ([c44636c](https://github.com/djodjonx/neosyringe/commit/c44636c0a07073708eb98d1e693e9763052e4cfd))
* **generator:** emit initialize() and _initialized guard for async factories ([ad42869](https://github.com/djodjonx/neosyringe/commit/ad4286900caa9fafb67bd10e67826b7d791405f5))
* **generator:** emit value factory for type=value registrations ([9b62f55](https://github.com/djodjonx/neosyringe/commit/9b62f5504d81abad7cadc6d340c8dc42c3657150))
* **generator:** generate indexed factories and resolveAll() for multi-tokens ([2dac5f8](https://github.com/djodjonx/neosyringe/commit/2dac5f82234d273393319936507b7403ccee20ca))
* **lsp:** detect multiple errors simultaneously ([a54f7ad](https://github.com/djodjonx/neosyringe/commit/a54f7adb21b9f6802145a49b00ebd2a563506405))
* **lsp:** display original code in duplicate error messages ([a8d4783](https://github.com/djodjonx/neosyringe/commit/a8d47839c0b1cb19374dfad70346acd1818849dc))
* **types:** add 'value' registration type and useValue to Injection ([5deb413](https://github.com/djodjonx/neosyringe/commit/5deb4139351dbdef0ff12f438e046a36e5ee9d60))
* **types:** add AsyncContainer interface and isAsync to ServiceDefinition ([fa78155](https://github.com/djodjonx/neosyringe/commit/fa78155b8138f6b3371157c7d1eff50bf77a60ed))
* **types:** add IDisposable, IAsyncDisposable and destroy() to Container ([6b72204](https://github.com/djodjonx/neosyringe/commit/6b72204c59716faab47f81287c54400bb417e738))
* **types:** add multi registration support to Injection and Container ([4b21bbc](https://github.com/djodjonx/neosyringe/commit/4b21bbc6936cf03a409e174cae4c8b29b4b84984))


### Bug Fixes

* **analyzer,test:** alias resolution in ConfigCollector; add async-factory+disposable test ([7f996bc](https://github.com/djodjonx/neosyringe/commit/7f996bc21df62c8e2feb3af78a5f08e728fa02d9))
* **analyzer:** add useValue support to LSP path and reject class token useValue ([ede9f3c](https://github.com/djodjonx/neosyringe/commit/ede9f3cf6e44fc7a367cfe4d29dc76df07fc140d))
* **analyzer:** fix useValue+multi routing and extract mixed-multi guard helper ([189f737](https://github.com/djodjonx/neosyringe/commit/189f737b9374a2c19382b1fa9e57fd788c94c215))
* **ci:** build packages before running tests ([554f630](https://github.com/djodjonx/neosyringe/commit/554f630b1c85bc3facd3d5d865acb09f2e042a35))
* **cli,unplugin,core:** remove deprecated GraphValidator.validate() and report all errors ([30b7c4d](https://github.com/djodjonx/neosyringe/commit/30b7c4dead1fb92d192f29ec60b652819514e0a6))
* **core,lsp,unplugin:** fix type validation bugs and eliminate code duplication ([92fa8cd](https://github.com/djodjonx/neosyringe/commit/92fa8cd68debfcdcebb791e0e9c9165d628dba86))
* **core:** export generateTokenId from analyzer index ([a59a2cd](https://github.com/djodjonx/neosyringe/commit/a59a2cdd5549c5ad86c963fb903ed05615da5a33))
* **errors:** normalize missing-injection message and add error reference doc ([82c0606](https://github.com/djodjonx/neosyringe/commit/82c060606347c42321df32b41a5eb3b37061a4c8))
* **generator:** honour lifecycle for multi-nodes and fix namespace import in resolveAll ([24b1fff](https://github.com/djodjonx/neosyringe/commit/24b1fffc49ff6229bf8f75ed01d1d415ede8ffcb))
* **lsp,validators:** extend validators to cover multiInjections and valueErrors ([bda8f23](https://github.com/djodjonx/neosyringe/commit/bda8f23d3f5a8a2b3e7ab306cf741e648539d472))
* **tests:** update LegacyContainer test for JSON.stringify containerName and add feature plans ([7fcd2f6](https://github.com/djodjonx/neosyringe/commit/7fcd2f608d8d16e7950604c546a23c8d5bf24752))
* **tests:** use source imports instead of published packages ([0f92646](https://github.com/djodjonx/neosyringe/commit/0f926468cc75aaa03eb53242c2eaa187aa9ce269))
* **test:** update error message to match normalized missing injection wording ([ef425b0](https://github.com/djodjonx/neosyringe/commit/ef425b0992ee045a84d0dbf297511e4e4193a77a))
* **validator:** skip type and dependency checks for value registrations ([94964ce](https://github.com/djodjonx/neosyringe/commit/94964ce059cd9f0d4a62d5d69b3fa075e86c4627))

## 1.3.0

### Minor Changes

- 14cb50c: Add full type inference to container resolve method

  The generated container now uses a generic typed signature `resolve<T>(token: any): T` instead of `resolve(token: any): any`, providing complete type safety and automatic type inference.

  **Benefits:**

  - ✨ Automatic type inference - no type assertions needed
  - 🛡️ Full compile-time type checking
  - 📝 Complete IDE auto-completion support
  - 🔄 100% backward compatible

  **Example:**

  ```typescript
  const userService = container.resolve(UserService);
  // Type: UserService ✅ (automatically inferred)

  const logger = container.resolve(useInterface<ILogger>());
  // Type: ILogger ✅
  ```

  **Documentation:**

  - Added comprehensive type safety examples across all guides
  - Added comparison with other DI libraries (tsyringe, InversifyJS, Awilix)
  - Updated API documentation with type inference details

## 1.2.0

### Minor Changes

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

## 1.1.0

### Minor Changes

- Add comprehensive missing dependency detection.
  The analyzer now detects when a service depends on tokens that are not registered in the container, considering the full container hierarchy (parent containers via useContainer and extended partials via extends).
  All missing dependencies are reported at once with clean error messages showing readable token names without internal hash IDs.
- Add comprehensive missing dependency detection with clean error messages.
- Support multiple defineBuilderConfig per file with unique container IDs.
  Each container can have a unique `name` field that becomes its container ID. If no name is provided, a stable hash is generated. The generator creates unique class names like `NeoContainer_UserModule` or `NeoContainer_a1b2c3d4`.
  Duplicate container names in the same file are detected and reported as errors during validation.
- Support multiple defineBuilderConfig per file with unique container IDs.

### Patch Changes

- Add modular validator architecture with ConfigCollector, ErrorFormatter, and TokenResolver for better code organization and maintainability.

## 1.0.0

### Major Changes

- "@djodjonx/neosyringe-core":

  - major: "BREAKING CHANGE: The `NeoContainer` class is no longer automatically exported in generated code. It now strictly respects the export modifier used on the configuration variable (e.g., `const container = ...`). If you need the class exported, you must export the variable."
  - minor: "Support `export default defineBuilderConfig(...)` syntax directly without requiring an intermediate variable."

  "@djodjonx/neosyringe-lsp":

  - minor: "Display original source code in duplicate registration error messages for better debugging."
  - minor: "Enhanced error reporting: Detects and displays multiple errors (duplicates, type mismatches) simultaneously."

## 0.1.2

### Patch Changes

- afbcc52: fix dependencies versions in all packages published
- Updated dependencies [afbcc52]
  - @djodjonx/neosyringe@0.1.2

## 0.1.1

### Patch Changes

- Add MIT license to all packages and fix test imports to use source code instead of published packages. This ensures tests run against the actual source code in CI environments.
- Updated dependencies
  - @djodjonx/neosyringe@0.1.1

## 0.1.0

### Minor Changes

- # Initial Release & Internal Refactoring

  - **Encapsulated Factories:** Refactored the container generator to produce private factory methods inside the `NeoContainer` class instead of global functions.
  - **API Cleanup:** Removed the unused `createChildContainer` method from the `Container` interface and generated code.
  - **Branding:** Standardized the brand name to **NeoSyringe** across all packages and documentation.
  - **Internal:** Standardized package imports and fixed internal resolution issues.

### Patch Changes

- Updated dependencies
  - @djodjonx/neosyringe@0.1.0
