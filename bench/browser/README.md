# Browser benchmark

Compares fk, Solid, React, Svelte, Vue and plain JavaScript on the same app
(the [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)
table), in a real browser driven through the DevTools Protocol, with no
Playwright or Puppeteer.

```bash
bun install
bash ../all.sh v0.30.0                          # every benchmark of the repository, into ../results/v0.30.0/
bun run bench                                   # build + every framework, 10 runs
bun run.ts --runs 3 --only fk,solid             # subset
bun run.ts --throttle 4                         # 4x slower CPU
bun run.ts --browser chromium                   # local Chromium (optional CHROME=/path)
bun run.ts --report results/baseline/script-1x.json   # reprint a saved report
bun prof.ts                                     # CPU profile of fk per operation
bun memory.ts --framework solid                 # JS heap retained per row (heap snapshots)
bun startup.ts                                  # cold load: first paint and script time
bun lists.ts                                    # For vs For by vs Index on refetch-like updates
bun gc.ts --only fk,solid                       # GC pauses (tracing) and bytes allocated per operation
bun dashboard.ts                                # live dashboard: 10,000 reactive cells, 300 ticks of 1,000 changes (time, memory per cell, JS allocated)
bun async.ts                                    # async data: 1,000 cards loading through resource/Suspense and equivalents
bun async-memory.ts --framework react           # JS heap per async card, and closures grouped by what they capture
bun control.ts                                  # Dynamic, Portal and lazy (1,000 of each) against each framework's equivalent
bun ab.ts v0.14.0                               # A/B: working tree vs a git ref, 6 rounds alternating the order
bun ab.ts HEAD --aa --bench async               # A/A: the same code twice, to see the noise
```

On WSL the default is **Windows Edge**, with a throwaway temporary profile.
DevTools listens only on `127.0.0.1` on Windows; `cdp-bridge.ps1` relays the
messages over stdin/stdout through WSL interop, without exposing any port.

## Methodology

- Every measurement runs on a fresh page, after 3 warmup cycles (create and
  clear 1,000 rows).
- **script**: from the click to the start of the next frame, with the frame
  rate cap disabled. It includes JavaScript, DOM work and microtasks (React,
  Vue and Svelte apply their updates there), but not style, layout or paint.
- **total**: from the click to the painted frame.
- Median of N runs; the DOM is validated after each run (a wrong result aborts).
- Memory: JS heap after GC with 1,000 rows. `memory.ts` goes further: it diffs
  heap snapshots with 0 and 1,000 rows and reports what each row retains, split
  into framework JS objects and native DOM/layout objects.
- Each framework is compiled with its own compiler (Babel for Solid,
  svelte/compiler, vue/compiler-sfc) through `Bun.build` plugins, in
  production mode.

## Results history

Each optimization stage stores its numbers in `results/<stage>/`. The starting
point is `results/baseline/` (v0.1.0); `results/v0.2.0/` follows the same layout:
1x CPU, 4x CPU and the fk CPU profile.
