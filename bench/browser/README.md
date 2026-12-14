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
bun run.ts --browser chromium                   # the pinned Chrome (browsers.json; CHROME=/path for another)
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
It stays the benchmarks' browser: measured against the pinned Chrome running
in WSL (2026-12-13, the same Chromium 159, two rounds each of the table at
CPU 4×, the animations and the cold load), Chrome headless in WSL has no GPU
and paints off the display: its animations 0.66× Edge's time and noisier
(5.7% between rounds, Edge 2.8%), its cold load's script 3× Edge's, a
remove row 4×, and an outlier now and then (a select row 1.8 → 78 ms); fk's
standing moved on two rows of the table. Edge measures what a reader's
machine does, and keeps the results comparable from version to version.
The pinned Chrome is for what does not depend on timing: the components'
behaviour (`components.ts`), here and in CI.
DevTools listens only on `127.0.0.1` on Windows; `cdp-bridge.ps1` relays the
messages over stdin/stdout through WSL interop, without exposing any port.

## Browsers

Chrome and Firefox come from `browsers.json`: a version, its URL at its
maker (Google's Chrome for Testing, Mozilla's archive) and its SHA-256. The
first run downloads them into `~/.cache/fk-browsers/`, checks the hash
before extracting anything, and says which system libraries are missing, if
any, with the `apt install` line. Nothing to install by hand; everyone, CI
too, drives the same builds. `CHROME=/path` or `FIREFOX=/path` uses another
one.

```bash
bun browsers.ts          # download what is missing, print where each one is
bun browsers.ts --pin    # move to today's stable versions: Firefox's hash from Mozilla's SHA256SUMS,
                         # Chrome's computed after checking Google's MD5; commit browsers.json alone
```

## The docs in Chrome and Firefox

`bun run test:browsers` runs both scripts below, each in Chrome then
Firefox, and exits 1 if anything failed (CI runs it before the deploy).
`drivers.ts` drives either browser the same way and gathers what went wrong
in the page: an exception, a console error, a request that failed.

```bash
bun pages.ts                          # every page of the sitemap, each button of its content pressed; the router, the header
bun pages.ts --only /docs/forms       # the pages whose path starts so
```

## Components in Chrome and Firefox

```bash
bun components.ts                        # every check, Chrome then Firefox, and where they differ
bun components.ts --browser firefox      # one browser: chromium, firefox, or edge (Windows', from WSL)
bun components.ts --only menu,listbox    # some pages of /components
```

The docs' /components pages, driven as a user would: clicks, keys, the
pointer resting, checked through each demo's signal, the focus, where a
popover is drawn and whether an exit played. Chrome through the DevTools
Protocol (`cdp.ts`), Firefox through WebDriver BiDi (`bidi.ts`), no package.

Firefox driven by BiDi does not focus its window by itself (headless or
not): its page would have no focus events, no `:focus-visible`, and Enter
or Space on a button no click. `bidi.ts` starts this test Firefox with
system access (`MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`) and focuses its window
from the browser's own side, as a user's click on it would: every check
then runs in Firefox as in Chrome, keys and focus rings included.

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
