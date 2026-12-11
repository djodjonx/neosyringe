# esbuild : `watchFiles` par module

L'adaptateur esbuild de `unplugin` 2 renvoyait une seule liste `watchFiles`, la même pour tout le build, depuis chaque `onLoad`. Pour n modules, la somme des listes renvoyées valait (n + 1)². `unplugin` 3.7.0 renvoie une liste par module. Cette page donne les mesures avant et après.

## Cadre

- Banc : `tests/bench/esbuild-watch-files.mjs`. Il génère n classes dans n fichiers et un conteneur qui les enregistre toutes. Il lance un vrai build du bundler dans un processus enfant par taille. Il n'est dans aucune suite et aucune porte de CI.
- Sortie : durée du build (ms), pic de RSS du processus enfant (`process.resourceUsage().maxRSS`, converti en octets), somme des `watchFiles` renvoyés par les `onLoad` (esbuild seulement). Pas de `NODE_OPTIONS`.
- Commandes : `node tests/bench/esbuild-watch-files.mjs`, puis `--bundler webpack --sizes 500,2000` et `--bundler rspack --sizes 500,2000`. Construire d'abord (`pnpm build`).
- Machine : Apple M4 Max, 16 cœurs, 68719476736 octets de RAM, macOS 27.2.1, Node v22.23.2. Une seule exécution par cellule, sur une machine non isolée : lisez les durées comme indicatives. La somme est exacte.
- Base : `70668518d`, `unplugin` 2.3.11. Tête : cette ligne, `unplugin` 3.7.0.

## esbuild

Base, `unplugin` 2.3.11 (la commande sort avec le code 1) :

| n | durée (ms) | pic de RSS (octets) | somme des watch files |
| --- | --- | --- | --- |
| 500 | 3105 | 319258624 | 252003 |
| 2000 | 6620 | 748240896 | 4008003 |
| 5000 | 29200 | 3156590592 | 25020003 |

```
FAIL sum at 2000 below 8004
FAIL peak RSS at 5000 below 1073741824 bytes
```

Tête, `unplugin` 3.7.0 (code de sortie 0) :

| n | durée (ms) | pic de RSS (octets) | somme des watch files |
| --- | --- | --- | --- |
| 500 | 601 | 235290624 | 503 |
| 2000 | 1513 | 307544064 | 2003 |
| 5000 | 3769 | 468811776 | 5003 |

```
OK   sum at 2000 below 8004
OK   peak RSS at 5000 below 1073741824 bytes
```

La somme passe de (n + 1)² + 2 (n + 1) à n + 3. Les bornes de l'acceptation sont 4 × 2001 = 8004 pour la somme à 2000 et 1 Go (1073741824 octets) pour le pic de RSS à 5000.

## webpack et Rspack (mesure seule)

Le banc mesure aussi webpack et Rspack à 500 et 2000. Aucun correctif ici, aucune borne. Ils n'ont pas de liste `watchFiles` partagée : le plugin passe par `loader.addDependency`.

| bundler | n | durée base (ms) | durée tête (ms) | pic de RSS base (octets) | pic de RSS tête (octets) |
| --- | --- | --- | --- | --- | --- |
| webpack | 500 | 1087 | 1024 | 304857088 | 297517056 |
| webpack | 2000 | 2499 | 2500 | 440205312 | 435732480 |
| Rspack | 500 | 1251 | 783 | 335101952 | 335282176 |
| Rspack | 2000 | 2115 | 2086 | 485883904 | 484081664 |

Quand n est multiplié par 4, le pic de RSS de webpack est multiplié par 1,46 et celui de Rspack par 1,44 (tête). Il ne croît donc pas plus vite que linéairement entre 500 et 2000 : le socle du processus domine.

## Node 22.0

`@djodjonx/neosyringe-plugin` avec `unplugin` 3.7.0 ne se charge pas sur Node v22.0.0. `unplugin` 3 est un module ES seul, et le `dist/index.cjs` du plugin le `require`. Node 22.0 répond :

```
Error [ERR_REQUIRE_ESM]: require() of ES Module .../unplugin/dist/index.mjs not supported.
    at Object.<anonymous> (.../packages/unplugin/dist/index.cjs:5:16) { code: 'ERR_REQUIRE_ESM' }
Node.js v22.0.0
```

Le banc échoue de la même façon sur Node v22.0.0 pour esbuild, webpack et Rspack (`exit 1`). C'est pourquoi `engines.node` du plugin est `>=22.12.0` (`packages/unplugin/package.json:73`) : `require()` d'un module ES existe sans option à partir de Node 22.12.
