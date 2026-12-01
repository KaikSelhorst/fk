#!/usr/bin/env bash
# Every benchmark of the repository, every framework, in one go:
#   bash bench/all.sh <name>        → bench/results/<name>/*.json
#   bun bench/collect.ts <name>     → docs/benchmarks.json (the docs' Benchmarks page)
# Each step is independent and retried up to 3 times (the DevTools connection
# drops now and then); failures are listed in bench/results/<name>/errors.log.
# Takes about an hour: nothing else should run on the machine meanwhile.
set -u
cd "$(dirname "$0")"
R=$PWD/results/${1:?usage: bash bench/all.sh <name, e.g. v0.28.0>}
mkdir -p "$R"
: > "$R/errors.log"
try() { local name=$1; shift; for t in 1 2 3; do bash -c "$*" > "$R/.last.log" 2>&1 && { echo "  $name ok"; return 0; }; echo "[$name] attempt $t failed: $(tail -3 "$R/.last.log")" >> "$R/errors.log"; done; echo "  $name FAILED"; return 1; }

cd browser
bun build.ts > /dev/null
# the table (js-framework-benchmark): every operation, 1× and 4× CPU
try table-1x "rm -f results.json && bun run.ts --runs 10 && cp results.json $R/table-1x.json"
try table-4x "rm -f results.json && bun run.ts --runs 10 --throttle 4 && cp results.json $R/table-4x.json"
try startup "bun startup.ts --runs 15 && cp startup.json $R/startup.json"
for f in vanilla fk solid react svelte vue; do try memory-$f "timeout 300 bun memory.ts --framework $f && cp memory-$f.json $R/memory-$f.json"; done
try gc "bun gc.ts --runs 20 --only vanilla,fk,solid,svelte,vue,react && cp gc.json $R/gc.json"
try dashboard "bun dashboard.ts --runs 5 --ticks 300 --throttle 4 && cp dashboard.json $R/dashboard.json"
try async "bun async.ts --runs 10 --throttle 4 && cp async.json $R/async.json"
try virtual "bun virtual.ts --runs 7 && cp virtual.json $R/virtual.json"
try control "bun control.ts --runs 10 --throttle 4 && cp control.json $R/control.json"
try animate "bun animate.ts --runs 10 --throttle 4 && cp animate.json $R/animate.json"
try router "bun router.ts --runs 10 --throttle 4 && cp router.json $R/router.json"
try ssr "bun ssr.ts --runs 10 && cp ssr.json $R/ssr.json"
try hydrate "bun hydrate.ts --runs 10 --throttle 4 && cp hydrate.json $R/hydrate.json"
cd ../core
try core "bun run.ts --runs 7 && cp core.json $R/core.json"
cd ..
# the meta-frameworks: in production, then their development servers
try meta "bun meta/run.ts --runs 10 && cp meta/results.json $R/meta.json"
try api "bun meta/api.ts --skip-build && cp meta/api.json $R/api.json"
try fn "bun meta/fn.ts --skip-build && cp meta/fn.json $R/fn.json"
try css "timeout 1200 bun meta/css.ts --runs 10 && cp meta/css.json $R/css.json"
try i18n "bun i18n/size.ts && cp i18n/size.json $R/i18n.json"
try latency "timeout 900 bun dev/latency.ts && cp dev/latency.json $R/latency.json"
try sound "cd sound && bun install --ignore-scripts && bun run.ts && cp sound.json $R/sound.json"
try sitemap "timeout 2400 bun sitemap/run.ts --urls 998,49998 && cp sitemap/results.json $R/sitemap.json"
# (builds fk's app and Nuxt's with its WebSockets, then Nuxt again as the others have it)
try ws "bun meta/ws.ts && cp meta/ws.json $R/ws.json"
try dev "bun dev/run.ts && cp dev/results.json $R/dev.json"
try hmr "bun dev/hmr.ts && cp dev/hmr.json $R/hmr.json"
rm -f "$R/.last.log"
echo "results in $R (errors: $(wc -l < "$R/errors.log"))"
