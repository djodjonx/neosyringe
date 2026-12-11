# Étape H : mesures finales de la candidate

Cette page donne les mesures de fin de livraison : le runtime de la candidate contre `289d8fd` (fin de l'étape G), contre `ba192b4` (base de l'étape A, `contributing/benchmarks/runtime-cost.md:96`) et contre `cd61e36` pour les cas `closed`, puis le pilote HTTP, le scopes-soak et le watch-soak. Les données brutes sont dans `contributing/benchmarks/data/stage-h/`. Cette page ne certifie aucune performance de production : le pilote est synthétique (`docs/guide/production-http.md`).

## Cadre

- Candidate : `e7b9668`. Machine : Apple M4 Max, 16 cœurs, Node v22.23.2, TypeScript 5.9.3, `--expose-gc` (`contributing/benchmarks/data/stage-h/runtime/cand-own2-s100.json`, champ `environment`).
- Banc : `tests/bench/runtime-cost.mjs` de la candidate, 5 processus de 7 échantillons, toutes les formes, profils et modes, tailles 10 et 100. Règle de `scripts/ci/performance-budget.mjs` inchangée. Aucun seuil n'a été modifié.
- Variantes : le `dist` de `packages/core` est remplacé avant chaque lancement (`contributing/benchmarks/data/stage-h/runtime/campaign-h.sh:7`). Le `dist` de `ba192b4` a été construit depuis `git archive ba192b4`. Celui de `cd61e36` est l'enregistrement de l'étape E.
- `289d8fd` et `e7b9668` ont le même source de `packages/core`, `packages/neosyringe` et `packages/unplugin/src` (`git diff --quiet 289d8fd e7b9668 -- packages/core packages/neosyringe packages/unplugin/src` sort 0). La comparaison avec `289d8fd` est donc un A/A.
- Charge : chaque lancement attend une charge 1 min sous 4 (`contributing/benchmarks/data/stage-h/runtime/campaign-h.sh:9`). Les charges de début et de fin sont dans `contributing/benchmarks/data/stage-h/runtime/runs.log`. Aucun gate, aucune mutation et aucun build n'a tourné pendant les campagnes.

## Runtime

| Comparaison | `k` verrouillé sur | Verdict | Échecs | Inconclusifs | Charge (début → fin) |
|---|---|---|---|---|---|
| `289d8fd` → candidate, taille 10 | base | inconclusive (`budget-289-s10.txt:182`) | 0 | 7 | 2,08 → 2,39 |
| `289d8fd` → candidate, taille 100 | base | inconclusive (`budget-289-s100.txt:182`) | 0 | 10 | 2,39 → 3,38 (4,80 en fin de base) |
| `ba192b4` → candidate, taille 10 | base | fail (`budget-ba1-s10.txt:126`) | 7 mesurés + 7 cas sans chiffre | 9 | 3,38 → 3,37 |
| `ba192b4` → candidate, taille 100 | base | fail (`budget-ba1-s100.txt:126`) | 3 mesurés + 7 cas sans chiffre | 21 | 3,37 → 4,81 (5,20 en fin de base) |
| `ba192b4` → candidate, taille 10 | candidate | fail (`budget-ba1kc-s10.txt:182`) | 16 | 20 | 3,95 → 3,88 (4,53 en fin de candidate) |
| `ba192b4` → candidate, taille 100 | candidate | fail (`budget-ba1kc2-s100.txt:182`) | 1 | 12 | 3,07 → 3,68 |
| `cd61e36` → candidate, `closed`, taille 10 | candidate | inconclusive (`budget-cd6-closed-s10.txt:92`) | 0 | 10 | 2,91 → 3,49 |

Les fichiers sont dans `contributing/benchmarks/data/stage-h/runtime/`.

**Cas sans chiffre.** Avec le `k` de `ba192b4`, 7 cas par taille s'arrêtent sur `batch k exceeded` (`tests/bench/lib/measure.mjs:88`) : la candidate est plus rapide, ses lots ne couvrent pas la durée minimale. Le budget les compte en `fail` sans valeur (`budget-ba1-s10.txt:11`, `budget-ba1-s100.txt:11`). Les deux campagnes avec le `k` de la candidate les mesurent.

**Échecs reproduits dans deux campagnes** (taille 10, `ba192b4` → candidate) :

- `import` du profil `minimal` : ×1,127 à ×1,197 avec le `k` de la base (`budget-ba1-s10.txt:12`, `:32`, `:80`, `:89`, `:108`, `:117`) ; ×1,120 à ×1,191 avec le `k` de la candidate (`budget-ba1kc-s10.txt:20`, `:29`, `:56`, `:65`, `:92`, `:101`, `:128`, `:137`, `:164`, `:173`). C'est le coût du texte de module plus long en `minimal` (helpers de bail du topic 14, `contributing/benchmarks/stage-d-fix.md`, et machinerie d'annulation du topic 19).
- `parent minimal open create` : ×1,102 dans les deux campagnes (`budget-ba1-s10.txt:109`, `budget-ba1kc-s10.txt:165`).

**Échecs non reproduits.** `budget-ba1-s100.txt:33` (`chain minimal open create` ×1,102), `:105` (`multi minimal closed build` ×1,103) et `:124` (`parent minimal closed heapAfterGc` ×1,172) ne reviennent pas dans `budget-ba1kc2-s100.txt`. Les `destroy` et `build` de `budget-ba1kc-s10.txt:62`, `:80`, `:91`, `:172`, `:181` (×1,100 à ×1,137) n'apparaissent pas dans `budget-ba1-s10.txt`.

**Taille 100, `k` candidate.** Le seul échec est `parent full open cold-resolve` ×1,113 (`budget-ba1kc2-s100.txt:149`), le résidu déjà connu de l'étape D (`contributing/benchmarks/stage-d-fix.md`). Une première campagne à cette taille (`budget-ba1kc-s100.txt`) a tourné sous une charge 5 min de 5,83 (`runs.log`, `campaign2`) ; elle est écartée et refaite (`campaign3`).

**Cas `closed` contre `cd61e36`** (point ouvert de l'étape G) : avec le `k` de la candidate, les dix lignes `import` passent, de ×1,000 à ×1,069 (`budget-cd6-closed-s10.txt:2` à `:83`).

**Temps de compilation.** L'étape H ne modifie pas le générateur (même source de `packages/core` qu'à `289d8fd`) : la compilation à la taille 100 n'a pas été remesurée.

## Pilote HTTP

`tests/bench/pilot-cost.mjs`, 2000 requêtes mesurées par lancement, concurrence 16, 3 lancements par variante et par phase (`contributing/benchmarks/data/stage-h/pilot-soak/pilot.out`). Charge 2,42 → 2,46 (`contributing/benchmarks/data/stage-h/pilot-soak/log`). Les deux variantes ont les mêmes fonctions métier, les mêmes mocks et le même nettoyage ; le script vérifie leurs résultats avant de mesurer.

| Phase | Variante | Débit (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Démarrage (ms) | Arrêt (ms) |
|---|---|---|---|---|---|---|---|
| sans délai d'I/O | NeoSyringe | 14 959 à 16 673 | 0,91 à 1,02 | 1,20 à 1,47 | 1,47 à 1,84 | 0,36 à 0,38 | 0,39 à 0,41 |
| sans délai d'I/O | assemblage manuel | 18 069 à 18 906 | 0,79 à 0,82 | 1,10 à 1,19 | 1,26 à 1,50 | 0,22 à 0,28 | 0,24 à 0,25 |
| base simulée, 2 ms | NeoSyringe | 4 949 à 5 320 | 3,28 à 3,45 | 3,74 à 3,88 | 3,95 à 4,18 | 0,37 à 0,70 | 0,48 à 0,64 |
| base simulée, 2 ms | assemblage manuel | 4 996 à 5 317 | 3,18 à 3,38 | 3,77 à 3,82 | 3,96 à 4,11 | 0,26 à 0,27 | 0,46 à 0,56 |

Les percentiles viennent des temps par requête, pas de moyennes de lots. Sans I/O, le coût de la DI se voit : débit médian 16 623 contre 18 670 req/s (−11 %), de −8 % à −21 % selon les lancements comparés. Avec 2 ms d'I/O simulée, les intervalles se recouvrent. Ce sont trois lancements sur une machine : aucun budget n'en est tiré.

## Scopes-soak

`tests/bench/scopes-soak.mjs`, 10 000 cycles par vagues de 50, succès, échec, abandon et ressources tardives (`contributing/benchmarks/data/stage-h/pilot-soak/scopes-soak.json`). Comptes : 6250 ressources possédées construites et 6250 libérées, 10 000 valeurs empruntées et 0 libérée, 2500 ressources tardives, 0 scope actif, 0 listener, drain terminé ; le rapport est égal au rapport attendu (`"same":true`).

Tas après GC (`contributing/benchmarks/data/stage-h/pilot-soak/scopes-soak.out`) : 37,1 Mo avant, puis 38,9 Mo à 1000 cycles, 40,0 Mo à 5000 et 40,3 Mo à 10 000. La hausse ralentit (+0,3 Mo entre 5000 et 10 000). Une seule campagne : elle ne prouve ni l'absence ni la présence d'une fuite.

## Watch-soak

`tests/bench/g04-soak.mjs`, mode `soak`, 1000 changements sur 20 fichiers, sept types (`contributing/benchmarks/data/stage-h/pilot-soak/watch-soak.out`) : modification d'une feuille, type de dépendance, création et suppression, `paths` du tsconfig, `exports` d'un package, renommage, import manquant puis présent. 0 écart avec un build propre, pour chaque type. Le passage manquant puis présent est vu 71 fois dans chaque sens. Tas : médiane du premier quart 43,4 Mo, du dernier quart 45,4 Mo (+1,9 Mo). Mode `close` (`contributing/benchmarks/data/stage-h/pilot-soak/watch-close.out`) : le Program, les SourceFiles et la session sont tenus avant la fermeture et libérés après.

## Limites

- Une seule machine (macOS, Apple M4 Max), Node 22. Node 20 et Node 24 ne sont pas mesurés ici.
- La machine est partagée : le temps CPU des autres processus n'est pas mesuré. Plusieurs lancements finissent au-dessus d'une charge de 4 (`runs.log`).
- Les échecs `import` du profil `minimal` contre `ba192b4` sont réels et reproduits ; ils ne sont pas corrigés par l'étape H.
