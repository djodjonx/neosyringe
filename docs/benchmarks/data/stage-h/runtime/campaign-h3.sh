#!/bin/bash
# Stage H final runtime campaign. HEAD bench (tests/bench/runtime-cost.mjs at e7b9668), core dist swapped per variant.
# 289d8fd and e7b9668 have the same packages/core source (git diff --quiet 289d8fd e7b9668 -- packages/core): same dist.
W=/Users/jonathan/projects/neo-syringe-worktrees/feat-neosyringe-global
S=/private/tmp/claude-501/-Users-jonathan-projects-neo-syringe-worktrees-feat-neosyringe-global/7f8bf791-52d3-40fb-9f2e-df67a1fcd64f/scratchpad
AB="$S/bench-ab"; R="$S/bench-results"; mkdir -p "$R"
use() { rm -rf "${W:?}/packages/core/dist"; cp -R "$AB/$1" "$W/packages/core/dist"; }
load() { sysctl -n vm.loadavg; }
quiet() { while :; do l=$(sysctl -n vm.loadavg | awk '{print $2}'); awk -v l="$l" 'BEGIN{exit !(l<4)}' && break; echo "wait load $l $(date +%T)" >> "$R/log"; sleep 60; done; }
step() { local name=$1 dist=$2; shift 2; quiet; use "$dist"
  echo "== $name start $(date +%T) load $(load)" >> "$R/log"; local t0=$(date +%s)
  (cd "$W" && env "$@" NEOSYRINGE_BENCH_REPORT="$R/$name.json" node tests/bench/runtime-cost.mjs > "$R/$name.out" 2>&1)
  echo "== $name exit $? secs $(($(date +%s)-t0)) end-load $(load)" >> "$R/log"; }
budget() { (cd "$W" && node scripts/ci/performance-budget.mjs --baseline "$R/$1.json" --candidate "$R/$2.json" > "$R/budget-$3.txt" 2>&1); echo "== budget $3 exit $?" >> "$R/log"; }
echo "== campaign3 start $(date '+%F %T') load $(load) node $(node -v)" >> "$R/log"
# size 100 again, k locked on the candidate: campaign2 s100 ran under a 5-min load of 5.83
step cand-own2-s100 cand-e7b9668-core-dist NEOSYRINGE_BENCH_SIZES=100
step base-ba192b4-kc2-s100 base-ba192b4-core-dist NEOSYRINGE_BENCH_SIZES=100 NEOSYRINGE_BENCH_K_FROM="$R/cand-own2-s100.json"
budget base-ba192b4-kc2-s100 cand-own2-s100 ba1kc2-s100
use cand-e7b9668-core-dist
echo "== campaign3 done $(date '+%F %T') load $(load)" >> "$R/log"
