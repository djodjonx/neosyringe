# Guide de Publication (Release)

Le dépôt publie avec release-please. Personne ne lance `npm publish` à la main. Le flux a quatre temps :

1. chaque pull request porte un titre conventionnel ;
2. release-please ouvre et tient à jour une pull request de release ;
3. un mainteneur fusionne cette pull request ;
4. le workflow `Release` qualifie les archives et les publie.

## 1. Titres conventionnels

release-please lit les sujets des commits de `main` pour calculer les versions et écrire les notes.

Règle à suivre : fusionnez avec « Squash and merge », et le sujet du squash doit être le titre de la pull request. Le dépôt ne l'impose pas : il accepte aussi le merge commit et le rebase. Pour une pull request d'un seul commit, GitHub propose le sujet de ce commit, pas le titre. Donnez le sujet vous-même :

```bash
gh pr merge <n> --squash --subject "<titre de la pull request>"
```

- La règle est celle de `@commitlint/config-conventional` (`commitlint.config.cjs:2`). `@commitlint/cli` est une dépendance de développement de la racine (`package.json:38`).
- En local, le hook `.husky/commit-msg` lance commitlint sur chaque message de commit (`.husky/commit-msg:1`). Il ne voit pas le titre de squash.
- En CI, le job requis `pr-title` de `.github/workflows/ci.yml` lance `scripts/ci/pr-title.mjs`. Sur une pull request, il vérifie le titre, et l'id des ruptures du titre et des commits (section 2). Il tourne de nouveau quand le titre est modifié : l'événement `pull_request` inclut le type `edited`.
- Sur un push vers `main`, le même job ne vérifie le format que du sujet du dernier commit (`git log -1`). Il cherche le marqueur `!` sur tous les sujets du push, et vérifie l'id des ruptures de tous les commits poussés. Il tourne après la fusion : il signale, il ne bloque pas. Avec un merge commit ou un rebase, le format des autres sujets n'est pas contrôlé avant leur arrivée sur `main`, et release-please les lit.

Format : `type(scope): description`, par exemple `fix(core): ...` ou `feat(cli): ...`. Un `fix` donne un patch, un `feat` une version mineure, un `!` une rupture (section 3). Pour `packages/core`, les trois donnent une version mineure (section 3).

## 2. Marqueur de rupture

Le marqueur `!` veut dire : un développeur d'application doit agir. Un changement est une rupture quand un projet qui n'importe que les paquets documentés doit changer son code, sa configuration ou sa CI.

`contributing/release/breaking-changes.md` a deux sortes de lignes :

- La ligne utilisateur `MG-nn` : ce projet doit agir. Une ligne qui porte un id `(MG-nn)` décrit une rupture (`contributing/release/breaking-changes.md:33`).
- La ligne interne `IN-nn` : le changement casse seulement l'intérieur du dépôt. Elle va dans la section « Internal rows », à la fin du fichier. Le titre n'a pas de `!`.

Le titre d'une rupture porte son id : `feat(core)!: [MG-nn] ...`. release-please copie le sujet dans les notes. Le job `pr-title` refuse une rupture sans cet id au début du texte, ou avec un id sans ligne dans le tableau : le titre, chaque commit de la pull request, les blocs `BEGIN_NESTED_COMMIT`, les lignes `BREAKING CHANGE:` et un sujet marqué dans les lignes de pied qui terminent un corps (release-please le lit comme un commit).

Règles vérifiées :

- Une pull request qui ajoute une ligne `MG-nn` à `contributing/release/breaking-changes.md` doit avoir un titre `type(scope)!: ...`. Sans le `!`, le job `pr-title` refuse la pull request.
- Un titre avec `!` sans nouvelle ligne `MG-nn` est refusé aussi. Sur un push, un `!` sur l'un des sujets demande de même une nouvelle ligne `MG-nn`.
- La même pull request ajoute l'entrée `**Breaking** [MG-nn]` de même id dans `contributing/release/candidate-changelog.md` (`contributing/release/candidate-changelog.md:5`). `tests/ci/changelog-migration.test.ts` vérifie les deux sens.

## 3. La pull request de release

Le workflow `Release` démarre quand le workflow `CI` se termine sur `main` (`.github/workflows/release.yml:4-7`). On peut aussi le lancer à la main, avec les entrées `sha` et `target` (`.github/workflows/release.yml:8-18`). Le job `release-please` tourne dans les deux cas. Sur un CI, il exige un succès sur un push (`.github/workflows/release.yml:24`).

`target` dit ce qu'un lancement manuel publie depuis `sha` : `npm`, la valeur par défaut, pour les paquets npm, ou `vscode` pour l'extension VS Code (section 4).

Sur un CI, `release-please` vérifie d'abord que le commit testé est encore le HEAD de `main` (`.github/workflows/release.yml:35-51`). Si `main` a bougé, le job réussit avec une `::notice::` et ne publie rien : le CI du commit plus récent lance l'exécution suivante. Si le HEAD de `main` est illisible, le job échoue.

L'action `googleapis/release-please-action@v4` ne part que sur `workflow_run`, quand `main` n'a pas bougé (`.github/workflows/release.yml:53-60`). Un lancement manuel laisse donc ses sorties vides.

Tant que la pull request de release n'est pas fusionnée, release-please ouvre une seule pull request de release, puis la met à jour à chaque push sur `main`. Elle écrit :

- le fichier CHANGELOG.md de chacun des sept paquets, par exemple `packages/core/CHANGELOG.md` (`.release-please-manifest.json:2-8`) ;
- leurs nouvelles versions, dans les `package.json` et dans `.release-please-manifest.json` (`.release-please-manifest.json:1-9`). Le plugin `node-workspace` met aussi à jour les dépendances entre paquets du workspace (plugin déclaré dans `release-please-config.json`).

release-please écrit aussi les versions des exemples dans la pull request de release, par les `extra-files` de `release-please-config.json`. Personne ne les modifie à la main. Un nouvel exemple demande ses entrées `extra-files` : `tests/ci/example-pins.test.ts` nomme celle qui manque.

Une release qui monte la version mineure du runtime (`@djodjonx/neosyringe`) demande sa section `## X.Y → X.Y` sur la page `docs/guide/upgrading.md`. Son texte s'écrit sur `main`, sous `## Unreleased`, avec chaque rupture. Sur la pull request de release, juste avant la fusion, seul ce titre est renommé.

`packages/core` porte `"versioning": "always-bump-minor"` dans `release-please-config.json` : un `!` ou un `feat` donne une version mineure, et un `fix` donne aussi une version mineure (`5.0.0` -> `5.1.0`). Core ne promet aucune compatibilité entre deux versions : les paquets qui l'utilisent épinglent une version exacte (`workspace:*`, vérifié par `scripts/ci/core-pin.mjs`).

Règle de version des six autres paquets, avec `"bump-minor-pre-major": true` à la racine de `release-please-config.json` :

| Version actuelle | Commit avec `!` | Exemple |
|---|---|---|
| `0.x` | version mineure | `0.3.0` -> `0.4.0` |
| `>= 1.0` | version majeure | `3.2.0` -> `4.0.0` |

Aujourd'hui `packages/core` est au-dessus de `1.0` et les six autres paquets sont en `0.x` (`.release-please-manifest.json:2-8`). Une plage `^0.3.0` n'accepte pas `0.4.0` : un consommateur ne reçoit pas une rupture sans le demander.

### Version de CLI et LSP sur une rupture

Sur une rupture de l'analyse, CLI et LSP prennent une version mineure (majeure à partir de `1.0`). Avec un correctif, une plage caret reçoit le nouveau refus sans le demander.

- Le commit de rupture change un fichier des deux paquets.
- Sinon, un commit qui change un fichier des deux paquets porte, dans son corps, un bloc par rupture, de `BEGIN_NESTED_COMMIT` à `END_NESTED_COMMIT`. Chaque bloc contient le sujet avec son `!`.

`tests/ci/release-level.test.ts` refuse un correctif de CLI ou de LSP quand la release de core qu'ils prennent contient une rupture. `release-as` n'est pas le moyen : il fixe la version à la main, et il est refusé dès qu'elle est publiée (voir « Les `release-as` »).

### Les `release-as`

Les six `release-as` de `release-please-config.json` appartenaient à la release du 2026-12-17. Cette release a publié leurs versions, puis les `release-as` ont été retirés. Laissés en place, ils font reproposer la version déjà publiée.

`packages/vscode-extension` n'a jamais eu de `release-as`. `"bump-minor-pre-major": true` reste.

Règle : un `release-as` est absent, ou strictement supérieur à la version du même paquet dans `.release-please-manifest.json`. La comparaison est numérique, sur la version majeure, la mineure et le correctif. Un `release-as` égal ou inférieur est refusé, comme tout `release-as` qui n'est pas de la forme `X.Y.Z`. `tests/ci/workflows.test.ts` applique cette règle aux deux fichiers.

Après chaque release, le mainteneur retire les `release-as` devenus égaux à la version publiée. La documentation de release-please le dit : « once the release PR is merged you should either remove this or update it to a higher version ».

Les pages de référence de `docs/api/` datent leurs API avec une ligne `**Since:**`. Une entrée de référence qui décrit une API ajoutée après une release porte la ligne `- **Since:** unreleased`. Les pages de guide ne portent aucun marqueur de version. Dans la pull request de release, le mainteneur remplace chaque `unreleased` par ``- **Since:** `@djodjonx/<paquet>` X.Y.Z``, à la main, comme une étape de la liste de contrôle. Le paquet est celui qui publie l'API, et `X.Y.Z` est la version de cette release. `tests/ci/docs-since.test.ts` refuse toute autre forme, un paquet inconnu, une version au-dessus de celle du paquet et une ligne hors de `docs/api/`.

Ne modifiez jamais les versions à la main dans la pull request de release. release-please réécrit sa branche à chaque push sur `main` et efface la modification. Corrigez la source : le titre du commit (section 6) ou la configuration.

Étapes sur la pull request de release, dans cet ordre :

1. Ne fusionnez plus rien sur `main`.
2. Attendez que release-please ait mis la pull request à jour.
3. Récupérez sa branche : `gh pr checkout <n> --force`.
4. Corrigez les notes (section 6) : ici, seulement les lignes `gh pr view` et `node scripts/ci/changelog-ids.mjs` de son bloc.
5. Si le runtime monte sa version mineure, renommez `## Unreleased` en `## X.Y → X.Y` sur `docs/guide/upgrading.md`.
6. Remplacez chaque `Since: unreleased` (règle des pages de référence, ci-dessus).
7. Committez et poussez : `git commit -am "chore: prepare the release"`, puis `git push`.
8. Mettez à jour le corps de la pull request : `gh pr edit <n> --body-file /tmp/release-body.md`.
9. Attendez les checks requis.
10. Lancez `pnpm release:gate` sur cette révision et postez son rapport en commentaire (ci-dessous).
11. Relisez les versions et les fichiers CHANGELOG.md (ci-dessous).
12. Fusionnez.

Un push sur `main` avant la fusion efface le travail des étapes 3 et suivantes : refaites-les, après l'étape 2.

Avant de fusionner, le mainteneur lance la barrière de performance à la main, sur la dernière révision de la pull request de release et sur une machine sans autre charge : `pnpm release:gate`. La commande refuse un arbre modifié, puis écrit `release-gate-report.md` et `release-gate-report.json` dans le dossier de `--out`. Le dernier mot qu'elle affiche est le chemin du rapport. Le rapport doit dire `verdict pass`. Postez son contenu en commentaire de la pull request de release : `gh pr comment <n> --body-file <rapport>`. L'arbre du rapport doit être celui de la révision publiée (`git rev-parse <sha publié>^{tree}`). Un autre arbre, ou un autre verdict, bloque la release. Le workflow `Release gate` reste, à titre d'information : il ne décide rien.

Pour la métrique `build`, la barrière fait 14 compilations par groupe au lieu de 7, avec un `gc()` avant chacune. La durée suivante est calculée, pas mesurée : les compilations d'une étape prennent 216 s (79 s avant), soit 9 min de plus en tout. Comptez environ 45 min sans re-mesure, et 70 min avec autant de re-mesures que la dernière fois.

Fusionner la pull request de release est une action de mainteneur.

Dans la relecture de l'étape 11, chaque ligne de rupture des fichiers CHANGELOG.md doit porter son id `[MG-nn]`. S'il manque, corrigez-le selon la section 6 : pour des commits fusionnés un par un, la commande `scripts/ci/changelog-ids.mjs` l'écrit dans les notes.

### Peer du plugin sur le runtime

Le plugin déclare le runtime en pair : `peerDependencies` de `packages/unplugin/package.json` porte `@djodjonx/neosyringe` à la valeur `workspace:^`.

`pnpm pack` écrit ce pair comme la plage caret de la version du runtime de la même release : `^0.4.0` si le runtime sort en `0.4.0`. L'archive ne contient jamais `workspace:` (`scripts/ci/lib/tarball-proof.mjs`).

Personne ne modifie cette plage à la main, ni dans la source, ni dans la pull request de release : elle suit la version du runtime sans action.

Sur une version `0.x`, une minor du runtime est une nouvelle ligne de pair : `^0.4.0` n'accepte pas `0.5.0`. Le plugin sort alors dans la même release que le runtime.

Un `npm install` du plugin à côté d'un runtime hors de la plage échoue avec `ERESOLVE` : toute installation du plugin dans `scripts/ci` ou `tests/ci` installe aussi l'archive du runtime du même pack, parce que `^0.4.0` n'est pas sur le registre avant la publication.

## 4. Ce que déclenche la fusion

La fusion pousse un commit sur `main`. `CI` tourne, puis `Release`. Cette fois release-please crée les tags et les releases GitHub, avec le nom du composant dans le tag (`.github/workflows/release.yml:60`). Sa sortie `releases_created` vaut `true` (`.github/workflows/release.yml:29`) et les jobs suivants tournent.

Ces jobs prennent le commit publié, pas celui du CI qui a lancé l'exécution : la sortie `release_sha` de `release-please` (`.github/workflows/release.yml:30`) sert au checkout (`.github/workflows/release.yml:96`), à `SOURCE_SHA` et au nom des artefacts. Sur un lancement manuel, c'est l'entrée `sha`. Sans commit publié, `verify` échoue avant le checkout (`.github/workflows/release.yml:72-79`).

Le commit publié peut être plus ancien que celui du CI : après un push sur `main` avant la fin du CI de la fusion, c'est l'exécution de ce push qui publie la release. `verify` exige alors, avant le checkout, un succès de `ci.yml` sur un push du commit publié (`.github/workflows/release.yml:82-92`). Sans ce succès, ou si `gh` échoue, il échoue (voir « Échec de publication »).

| Job | Quand | Ce qu'il fait |
|---|---|---|
| `verify` | une release est créée, ou le workflow est lancé à la main (`.github/workflows/release.yml:66-67`) | Sur le commit publié, ou sur l'entrée `sha` (`.github/workflows/release.yml:96`) : build, contrôle des entrées `dist`, README du paquet, un seul pack, qualification `--profile release`, contrôle du bundle de publication sans publier. Il téléverse le résultat sous `qualified-release-<sha>`, gardé 30 jours (`.github/workflows/release.yml:132-138`). |
| `publish` | après `verify`, quand une release est créée ou sur un lancement manuel avec `target: npm` (`.github/workflows/release.yml:151-152`) | Télécharge le bundle qualifié, le vérifie et publie les mêmes archives sur npm avec `--provenance --tag next` et le secret `NPM_TOKEN` (`.github/workflows/release.yml:165-179`). |
| `publish-vscode` | après `verify`, si l'extension a une release, ou sur un lancement manuel avec `target: vscode` (`.github/workflows/release.yml:184-185`) | Build et VSIX de l'extension, envoi du VSIX sur la release GitHub `neosyringe-vscode-v<version>`, publication sur Open VSX, puis sur le VS Code Marketplace uniquement si `VSCE_TOKEN` est défini (`.github/workflows/release.yml:193-251`). La version du tag et du VSIX vient de `packages/vscode-extension/package.json` du commit. Sur une exécution automatique, une version différente de celle de release-please arrête le job avant tout envoi. Sans ce secret, l'étape Marketplace affiche une notice et se termine : Open VSX est pour l'instant le seul store. L'étape Marketplace a `continue-on-error` : son échec n'annule pas Open VSX (`.github/workflows/release.yml:240`). |

Les exemples ne sont pas publiés sur npm. Le pack contient les six paquets publics (`contributing/release/exact-archives.md:3`).

Secrets utilisés : `RELEASE_PLEASE_TOKEN` (`.github/workflows/release.yml:57`), `NPM_TOKEN` (`.github/workflows/release.yml:179`), `OVSX_TOKEN` (`.github/workflows/release.yml:232`), `VSCE_TOKEN` (`.github/workflows/release.yml:242`).

## Staging et promotion

`publish` pose la nouvelle version sur le dist-tag `next` (`.github/workflows/release.yml:176`). `latest` ne bouge pas.

Avant de promouvoir :

```bash
npm view @djodjonx/neosyringe dist-tags --json
```

`next` doit être la nouvelle version. `latest` reste la précédente.

Dans un projet vide, installez le staging puis suivez Installation (`docs/guide/installation.md:7`, `docs/guide/installation.md:43`) et le build de Quick start (`docs/guide/quick-start.md:12-14`) :

```bash
npm install @djodjonx/neosyringe@next
```

Un `npm install` sans tag installe encore la version précédente, tant que `latest` n'a pas bougé.

Avant l'étape Promote, pour chacun des six paquets, vérifiez qu'une entrée d'attestation est présente :

```bash
npm view @djodjonx/neosyringe@<version> dist --json
npm view @djodjonx/neosyringe-core@<version> dist --json
npm view @djodjonx/neosyringe-plugin@<version> dist --json
npm view @djodjonx/neosyringe-cli@<version> dist --json
npm view @djodjonx/neosyringe-lsp@<version> dist --json
npm view @djodjonx/neosyringe-ui@<version> dist --json
```

Quand le staging convient, lancez `Promote` depuis `main` (`.github/workflows/promote.yml:3-8`) avec le sha publié. Le job `promote` lit les six versions et exécute `npm dist-tag add <nom>@<version> latest` (`.github/workflows/promote.yml:31-34`). S'il réussit, `Promote` déploie le site de documentation du ref promu (`.github/workflows/promote.yml:37-46`).

Un push sur `main` ne déploie pas le site. Pour corriger la documentation seule entre deux releases, lancez à la main `.github/workflows/docs.yml` sur `main`, avec le ref à publier dans l'entrée `ref` (`.github/workflows/docs.yml:10-15`).

## Échec de publication

Tant que l'artefact `qualified-release-<sha>` existe (30 jours, `.github/workflows/release.yml:135`, `.github/workflows/release.yml:138`), relancez les jobs en échec sur la même exécution. `publish` reprend le même bundle.

Si `verify` échoue parce que le commit publié n'a pas encore de CI en succès, attendez que son CI soit vert (relancez-le s'il a échoué), puis relancez les jobs en échec de la même exécution `Release`.

Après ces 30 jours, relancez `Release` en choisissant, dans « Use workflow from », un tag de cette release. N'importe lequel convient : chaque tag de la release pointe sur le commit publié. Passez ce même commit dans l'entrée `sha` et gardez `target: npm` (`.github/workflows/release.yml:8-18`). `verify` reconstruit et requalifie ce commit. `publish` republie. Sinon, l'attestation nomme le HEAD de `main`.

Pour publier l'extension VS Code à la main, lancez `Release` depuis `main`, avec `target: vscode` et le commit publié dans `sha`. Un tag plus ancien que l'entrée `target` porte un `release.yml` qui ne la propose pas.

Une version déjà sur npm avec la même intégrité est sautée (`scripts/ci/lib/release-bundle.mjs:112-114`). Des octets différents arrêtent tout, avant la première publication, avec `npm already has different bytes` (`scripts/ci/lib/release-bundle.mjs:113`).

## 5. Archives exactes

Le job `publish` publie les octets que `verify` a qualifiés. Il ne rebuild pas et ne repack pas. Un nouvel essai saute une version déjà sur npm seulement si son intégrité égale celle de l'archive qualifiée. Sinon, tout s'arrête avant la première publication (`contributing/release/exact-archives.md:3`).

Les niveaux de vérification et la préparation d'un candidat en local : [Qualify and publish the same archives](contributing/release/exact-archives.md).

## 6. Corriger les notes d'une pull request déjà fusionnée

Ne réécrivez jamais `main`. Le moyen dépend de la façon dont la pull request est arrivée sur `main`.

### La pull request est arrivée en un seul commit (squash)

Comportement de release-please : dans le corps d'une pull request fusionnée en squash, il lit un bloc entre `BEGIN_COMMIT_OVERRIDE` et `END_COMMIT_OVERRIDE`. Il utilise ce bloc à la place du message du commit. Une ligne par message conventionnel. Cela ne marche pas avec un merge simple.

```text
BEGIN_COMMIT_OVERRIDE
feat(core)!: [MG-nn] <ce qui change pour le consommateur>
fix(cli): <la correction>
END_COMMIT_OVERRIDE
```

Éditez le corps de la pull request fusionnée. Au prochain passage de release-please, la pull request de release reprend ces messages.

### Les commits sont arrivés un par un (rebase ou merge)

N'utilisez pas le bloc : sur une pull request fusionnée en rebase, il remplace le message de chacun de ses commits. La ligne se répète et les autres notes sont perdues.

1. Ajoutez la correction à `contributing/release/changelog-corrections.json`, par une pull request. `old` est le texte de la ligne après `**scope:** `, sans le lien du commit. `new` commence par `[MG-nn]`.
2. En dernier, juste avant la fusion, corrigez la pull request de release. release-please réécrit sa branche à chaque push sur `main` et efface la correction : dans ce cas, recommencez.

```bash
gh pr checkout <n> --force
gh pr view <n> --json body --jq .body > /tmp/release-body.md
node scripts/ci/changelog-ids.mjs --body /tmp/release-body.md
git commit -am "chore: name the migration ids in the release notes"
git push
gh pr edit <n> --body-file /tmp/release-body.md
```

La commande corrige la section la plus récente de chaque `CHANGELOG.md` et le corps, d'où release-please tire les releases GitHub. Si elle sort en erreur, elle nomme les lignes encore sans id : ne poussez rien, ajoutez-les à la liste.

## Annuler une publication

Si vous avez publié par erreur :

```bash
npm unpublish @djodjonx/package-name@version
```

**Attention** : Vous avez seulement 72h pour unpublish un package.

## Distribution npm et manifeste de tokens (T15)

### Matrice de support

Vérifié sur ce dépôt :

- Le lockfile ne contient que `typescript@5.9.3` (`pnpm-lock.yaml:4259`, importeur `packages/core` `pnpm-lock.yaml:86`). `scripts/ci/consumer-dist.mjs` lit cette version et typecheck avec le `tsc` du consommateur.
- esbuild 0.27.2 et rollup 4.55.2 viennent de l'importeur `packages/unplugin` (`pnpm-lock.yaml:151-155`). Le script les installe depuis le registre et les charge depuis le `node_modules` du consommateur.
- Le job CI `test` déclare Node 22, Node 24 et Node 26 (`.github/workflows/ci.yml:15`).
- Les jobs `e2e`, `consumer-types` et `distribution` déclarent Node 22 seulement (`.github/workflows/ci.yml:74`, `.github/workflows/ci.yml:90`, `.github/workflows/ci.yml:179`).
- `@djodjonx/neosyringe` a `"sideEffects": false` (`packages/neosyringe/package.json:6`). L'audit des fichiers publiés (`tests/ci/side-effects-audit.test.ts:74-87`) parcourt `dist` en entier. Il refuse un énoncé exécutable au sommet d'un `.mjs` et d'un `.cjs`. Un `require(...)`, un `exports.x =` et un `Object.defineProperty(exports, ...)` sont le patron CJS, pas un effet. Le bundle consommateur (esbuild, et rollup via `sideEffects` lu dans `scripts/ci/consumer-dist.mjs:435-442`) laisse tomber un import inutilisé, garde un fichier listé, et laisse tomber un fichier à effet non listé.
- `@djodjonx/neosyringe-plugin` n'a pas de champ `sideEffects`. `createUnplugin` s'exécute à l'import (`packages/unplugin/src/index.ts:57`). L'audit refuse `sideEffects: false` sur ce paquet.
- `@djodjonx/neosyringe-ui` n'a pas de champ `sideEffects` (`packages/ui/package.json:1-14`).
- `@djodjonx/neosyringe-lsp` n'annonce que `require` (`packages/lsp/package.json:9-13`). Il n'y a pas de condition `import`.
- Bundle runtime mesuré le 2026-11-01 : esbuild 232 octets, rollup 1374 octets. Le plafond est 3072 (`scripts/ci/consumer-dist.mjs:36-38`). On ne le relève pas. Le bundle ne contient pas `typescript`, `ts.createProgram`, `ScriptTarget`, `@djodjonx/neosyringe-ui` ni `buildStandaloneHtml`.

Déclaré seulement, non vérifié sur d'autres versions :

- Le pair `typescript` est `~5.9.3 || ~6.0.3 || ~7.1.2` (`peerDependencies` des `package.json` de `packages/core`, `packages/unplugin`, `packages/cli` et `packages/lsp`).
- Chaque paquet publié déclare `engines.node` `>=22.12.0`, le minimum que `unplugin` 3 exige du plugin (`packages/cli/package.json:43`, `packages/unplugin/package.json:120`). L'extension VS Code déclare `engines.vscode` (`packages/vscode-extension/package.json:11-13`).
- Cette machine a exécuté le contrôle avec Node v24.7.0. La CI déclare 22, 24 et 26. Node 24 n'est pas une promesse de support.

### Protocole du manifeste, version 1

Le manifeste est généré. On ne l'édite pas à la main (`packages/core/src/analyzer/shared/tokensManifest.ts:7`).

Le `package.json` du producteur pointe le fichier avec `neosyringe.tokensManifest` (`packages/core/src/analyzer/shared/tokensManifest.ts:215-218`).

Champs du fichier : `schemaVersion` (nombre, la valeur du protocole est 1), `packageName`, `contractVersion`, `tokens` (`packages/core/src/analyzer/shared/tokensManifest.ts:23-28`).

Chaque token : `exportPath`, `exportName`, `runtimeKey`, `descriptor`, et `typeExport` optionnel `{exportPath, exportName}` (`packages/core/src/analyzer/shared/tokensManifest.ts:15-21`).

`contractVersion` est une valeur explicite. Ce n'est pas la version du `package.json` (`packages/core/src/generator/tokensManifest.ts:19-20`, `packages/core/src/generator/tokensManifest.ts:258`). Le CLI la demande avec `--contract-version` (`packages/cli/src/report.ts:42-43`, `packages/cli/src/tokensManifest.ts:34-36`).

`exportPath` est le chemin du `.d.ts` émis : `declarationDir` s'il existe, sinon `outDir`, à partir de `rootDir` (`packages/core/src/generator/tokensManifest.ts:31-47`). Le descripteur et la `runtimeKey` utilisent le dossier du tsconfig, le même que le build (`packages/cli/src/tokensManifest.ts:47`, `packages/core/src/generator/tokensManifest.ts:253-254`). `exportPath` reste relatif à la racine du paquet.

L'émission de déclarations est par fichier. Après le calcul, chaque `exportPath` doit exister sur le disque et exporter le nom (`packages/core/src/generator/tokensManifest.ts:23-24`, `packages/core/src/generator/tokensManifest.ts:150-161`). Un `.d.ts` regroupé n'est pas accepté. Lancez l'étape du manifeste après l'émission des déclarations. `export { X }` et `export { X as Y }` sont listés. `export default` et un token tenu dans un objet exporté échouent avec un message nommé (`packages/core/src/generator/tokensManifest.ts:219`, `packages/core/src/generator/tokensManifest.ts:221`).

La commande, sur le binaire installé, est `neosyringe-check --project <tsconfig> --tokens-manifest <fichier> --contract-version <valeur>`. Le CLI importe `resolveProjectConfig` depuis `@djodjonx/neosyringe-core/analyzer` et `writeTokensManifest` depuis `@djodjonx/neosyringe-core/generator` (`packages/cli/src/tokensManifest.ts:4-5`). Ces symboles sont exportés (`packages/core/src/analyzer/index.ts:2`, `packages/core/src/generator/index.ts:2`).

### Ce qu'un consommateur peut résoudre

Route du type : `useInterface<T>()` quand `T` est un type exporté, non générique, listé dans `typeExport` (`packages/core/src/analyzer/shared/tokensManifest.ts:358-379`).

Route du symbole : un `export const` est relié par `(exportPath, exportName)` et réutilise `runtimeKey` (`packages/core/src/analyzer/shared/tokensManifest.ts:465-492`). Un token spécialisé listé, comme `Repo<User>`, passe par cette route.

Refus, avant une mauvaise résolution, code `NEO_TOKEN_BOUNDARY_UNSUPPORTED` (`packages/core/src/analyzer/errors/NeoTokenError.ts:8`) : manifeste absent, `schemaVersion` autre que 1, `runtimeKey` contradictoire, token non listé, `contractVersion` différente (`packages/core/src/analyzer/shared/tokensManifest.ts:41-46`, `packages/core/src/analyzer/shared/TokenResolverService.ts:442-468`).

Le message garde le code et le motif, puis le nom du paquet, le sujet, et le remède : publier le token avec `neosyringe-check --tokens-manifest <file> --contract-version <v>` et le référencer dans `package.json` `neosyringe.tokensManifest` (`packages/core/src/analyzer/shared/tokensManifest.ts:55-83`).

`Analyzer.extractAllErrors()` remonte ce diagnostic. Un paquet qui n'est pas un producteur, et dont le `package.json` n'a pas le champ `neosyringe.tokensManifest`, garde l'origine `pkg/` (`packages/core/src/analyzer/shared/tokensManifest.ts:329-336`). Un producteur (`dependencies` ou `peerDependencies` sur `@djodjonx/neosyringe`, pas `devDependencies`) sans ce champ, ou un const `useInterface` (`InterfaceToken`) sans ce champ, est refusé `manifest-absent` (`packages/core/src/analyzer/shared/tokensManifest.ts:293-298`, `packages/core/src/analyzer/shared/tokensManifest.ts:329-334`). Si le champ est présent, les refus de schéma, de clé, de liste et de contrat restent.

La lecture du manifeste est mise en cache sur l'instance de `TokenResolverService`, pas en global. Un échec y reste aussi, jusqu'au programme suivant (`packages/core/src/analyzer/shared/TokenResolverService.ts:43`, `packages/core/src/analyzer/shared/tokensManifest.ts:176-199`).

Une spécialisation générique demandée par le type, et non par le symbole exporté, est refusée (`packages/core/src/analyzer/shared/tokensManifest.ts:351`, `packages/core/src/analyzer/shared/tokensManifest.ts:371`).

Deux copies avec le même nom de paquet, la même `contractVersion` et le même descriptor partagent la clé. Une autre `contractVersion` est refusée (`packages/core/src/analyzer/shared/TokenResolverService.ts:446-451`). La même `runtimeKey` réclamée par un autre paquet, ou par une déclaration locale, est `NEO_TOKEN_COLLISION` et nomme les deux propriétaires (`packages/core/src/analyzer/shared/TokenResolverService.ts:40-41`, `packages/core/src/analyzer/shared/TokenResolverService.ts:460-465`). Le format de la clé du producteur ne change pas.

### Migration : plus d'export racine pour core

`@djodjonx/neosyringe-core` n'a plus `main`, `module`, `types`, ni l'export `"."`. Les exports commencent à `./analyzer` (`packages/core/package.json:7-8`).

tsdown n'émet pas de fichier racine (`packages/core/tsdown.config.ts:4-8`). Il n'existe pas de `packages/core/src/index.ts`.

Cet export racine n'a jamais résolu : les fichiers `dist/index.*` n'étaient pas produits. Importez un sous-chemin (`./analyzer`, `./generator` ou `./context`).

L'ancienne liste d'exception de `check-dist` est supprimée (`tests/ci/check-dist.test.ts:21`).

Un paquet tiers sans champ `neosyringe.tokensManifest` se résout encore avec l'origine `pkg/`. Seul un producteur sans manifeste, ou un paquet dont le manifeste est illisible ou contradictoire, est refusé. Deux propriétaires pour la même clé runtime (`NEO_TOKEN_COLLISION`) ne partagent plus un fournisseur en silence (`packages/core/src/analyzer/shared/TokenResolverService.ts:74-82`).

### Contrôle du paquet installé

`scripts/ci/consumer-dist.mjs` ne lance pas de build. Il exige un `dist` déjà construit (`scripts/ci/consumer-dist.mjs:3`).

Il emballe les paquets non privés. Il installe ces archives, plus `typescript`, `esbuild` et `rollup` aux versions du lockfile, avec `npm install` (`--prefer-offline`, puis un second essai sans ce drapeau). Il n'utilise pas le magasin pnpm du dépôt. `tsc`, esbuild et rollup viennent du `node_modules` du consommateur.

Il lance le binaire `neosyringe-check` à travers le lien symbolique `node_modules/.bin`. L'entrée compare les chemins réels, donc le lien exécute `main` (`packages/cli/src/index.ts:143-159`). Si `realpath` échoue, les chemins bruts sont comparés (`packages/cli/src/index.ts:147`).

Il rejoue un producteur : compilation des déclarations, manifeste écrit par le CLI installé, archive installée, clé lue par l'analyseur installé, puis la même clé après déplacement du dossier.

Le job `distribution` le lance après `check-dist` (`.github/workflows/ci.yml:187-194`).

