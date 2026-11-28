#!/bin/bash
# Stage H pilot and soak measurements, one at a time, each started under a 1-min load below 4.
W=/Users/jonathan/projects/neo-syringe-worktrees/feat-neosyringe-global
S=/private/tmp/claude-501/-Users-jonathan-projects-neo-syringe-worktrees-feat-neosyringe-global/7f8bf791-52d3-40fb-9f2e-df67a1fcd64f/scratchpad
M="$S/measure-results"; mkdir -p "$M"
load() { sysctl -n vm.loadavg; }
quiet() { while :; do l=$(sysctl -n vm.loadavg | awk '{print $2}'); awk -v l="$l" 'BEGIN{exit !(l<4)}' && break; echo "wait load $l $(date +%T)" >> "$M/log"; sleep 60; done; }
run() { local name=$1; shift; quiet; echo "== $name start $(date +%T) load $(load)" >> "$M/log"; local t0=$(date +%s)
  (cd "$W" && env "$@" > "$M/$name.out" 2>&1); echo "== $name exit $? secs $(($(date +%s)-t0)) end-load $(load)" >> "$M/log"; }
echo "== measure start $(date '+%F %T') node $(node -v)" >> "$M/log"
run pilot node --expose-gc tests/bench/pilot-cost.mjs
run scopes-soak NEOSYRINGE_SOAK_OUT="$M/scopes-soak.json" node --expose-gc tests/bench/scopes-soak.mjs
run watch-soak NEOSYRINGE_G04_MODE=soak node --expose-gc tests/bench/g04-soak.mjs
run watch-close NEOSYRINGE_G04_MODE=close node --expose-gc tests/bench/g04-soak.mjs
echo "== measure done $(date '+%F %T') load $(load)" >> "$M/log"
