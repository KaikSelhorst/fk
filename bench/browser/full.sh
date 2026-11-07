#!/usr/bin/env bash
# Every benchmark of the browser suite, in one go: bash full.sh <results-folder-name>
# Each step is independent and retried up to 3 times (the DevTools connection
# drops now and then); failures are listed in <folder>/.errors.log.
set -u
cd "$(dirname "$0")"
R=results/${1:?usage: bash full.sh <results-folder-name, e.g. v0.10.0>}
mkdir -p "$R"
try() { local name=$1; shift; for t in 1 2 3; do "$@" && return 0; echo "[$name] attempt $t failed" >> $R/.errors.log; done; return 1; }
bun build.ts > /dev/null
table() { rm -f results.json; bun run.ts --runs 10 "$@" > /dev/null 2>&1 && [ -f results.json ]; }
try table-1x table && cp results.json $R/script-1x.json
try table-4x table --throttle 4 && cp results.json $R/script-4x.json
rm -f results.json
for x in 1x 4x; do [ -f $R/script-$x.json ] && bun run.ts --report $R/script-$x.json > $R/script-$x.log; done
: > $R/memory.log
for f in vanilla fk solid react svelte vue; do try memory-$f bash -c "timeout 200 bun memory.ts --framework $f > $R/.m 2>&1" && cat $R/.m >> $R/memory.log; echo >> $R/memory.log; done
rm -f $R/.m
try profile bash -c "bun prof.ts --iterations 15 > $R/profile-fk.log 2>&1"
try core bash -c "(cd ../core && bun run.ts --runs 7) > $R/core.log 2>&1"
try startup bash -c "bun startup.ts --runs 15 > $R/startup.log 2>&1"; rm -f startup.json
try lists bash -c "bun lists.ts --runs 10 > $R/lists-1x.log 2>&1"
try gc bash -c "bun gc.ts --runs 20 --only vanilla,fk,solid,svelte > $R/gc.log 2>&1"; rm -f gc.json
try dashboard-1x bash -c "bun dashboard.ts --runs 5 --ticks 300 > $R/.d1 2>&1" && tail -9 $R/.d1 > $R/dashboard-1x.log
try dashboard-4x bash -c "bun dashboard.ts --runs 5 --ticks 300 --throttle 4 > $R/.d4 2>&1" && tail -9 $R/.d4 > $R/dashboard-4x.log
rm -f $R/.d1 $R/.d4 dashboard.json
try dashboard-prof bash -c "bun dashboard-prof.ts --ticks 200 > $R/dashboard-profile-fk.log 2>&1"
try async-1x bash -c "bun async.ts --runs 10 > $R/.a1 2>&1" && tail -7 $R/.a1 > $R/async-1x.log
try async-4x bash -c "bun async.ts --runs 10 --throttle 4 > $R/.a4 2>&1" && tail -7 $R/.a4 > $R/async-4x.log
rm -f $R/.a1 $R/.a4 async.json
try control-1x bash -c "bun control.ts --runs 10 > $R/.c1 2>&1" && tail -14 $R/.c1 > $R/control-1x.log
try control-4x bash -c "bun control.ts --runs 10 --throttle 4 > $R/.c4 2>&1" && tail -14 $R/.c4 > $R/control-4x.log
rm -f $R/.c1 $R/.c4 control.json
try router-1x bash -c "bun router.ts --runs 10 > $R/.r1 2>&1" && tail -7 $R/.r1 > $R/router-1x.log
try router-4x bash -c "bun router.ts --runs 10 --throttle 4 > $R/.r4 2>&1" && tail -7 $R/.r4 > $R/router-4x.log
rm -f $R/.r1 $R/.r4 router.json
