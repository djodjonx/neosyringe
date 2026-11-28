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
echo "== campaign2 start $(date '+%F %T') load $(load) node $(node -v)" >> "$R/log"
# ba192b4 vs candidate with k locked on the candidate (the first run left 14 cases without numbers: batch k exceeded)
for size in 10 100; do
  step cand-own-s$size cand-e7b9668-core-dist NEOSYRINGE_BENCH_SIZES=$size
  step base-ba192b4-kc-s$size base-ba192b4-core-dist NEOSYRINGE_BENCH_SIZES=$size NEOSYRINGE_BENCH_K_FROM="$R/cand-own-s$size.json"
  budget base-ba192b4-kc-s$size cand-own-s$size ba1kc-s$size
done
use cand-e7b9668-core-dist
echo "== campaign2 done $(date '+%F %T') load $(load)" >> "$R/log"
