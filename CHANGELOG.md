# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-11-08

### Added

- `selector(source)`: O(1) "is this key selected?" checks. Only the readers of
  the previous and the next key re-run, instead of every reader of `source`.

### Changed

- `For` clears and recreates rows in bulk when no item is reused (no more one
  `removeChild` per row when the whole list is replaced).
- `For` resolves rows that swapped ends without building a map or running LIS.
- `For` only updates the `index` of rows whose position changed.
- `For` rows are their own owners instead of allocating a separate root.
- Reactive regions and event handlers no longer allocate closures on every
  run; non-delegated events share a single listener.

### Performance (script time, same-run geometric mean, × the fastest)

| | 1x CPU | 4x CPU |
|---|---|---|
| vanilla | 1.08 | 1.05 |
| **fk** | **1.35** (was 2.13) | **1.40** (was 2.07) |
| Solid | 1.60 | 1.31 |
| Svelte | 2.15 | 1.78 |

- fk is now on par with Solid overall: ahead on select, swap, remove and
  update; still behind on creating rows (create 10,000 rows: 62 ms vs 39 ms).
- Memory with 1,000 rows: 2.7 MB. Bundle: 5.2 kB gzip (was 4.8 kB).
- Raw numbers in `bench/browser/results/v0.2.0/`.

## [0.1.0] - 2026-11-03

First version.

### Added

- Reactive core: `signal`, `memo`, `effect`, `batch`, `untrack`, `createRoot`,
  `onCleanup`, context. Glitch-free push-pull propagation with O(1)
  dependency removal.
- Virtual DOM-free renderer with Bun's native JSX runtime
  (`jsxImportSource: "fk"`), event delegation, `classList`, `style` and `ref`.
- Control flow: `Show` and keyed `For` with LIS-based diffing.
- CLI: `fk dev` (Bun.serve with HMR) and `fk build` (Bun.build).
- Example app, test suite with a custom minimal DOM.
- Benchmarks: reactive core, and a browser benchmark against vanilla JS,
  Solid, React, Svelte and Vue, plus a CPU profiler.
- Optimization analysis in `OPTIMIZATIONS.md`.

### Performance (baseline, script time, 1x CPU)

- Geometric mean vs plain JS: vanilla 1.00, Solid 1.41, Svelte 2.05,
  **fk 2.13**, Vue 3.42, React 5.51.
- Memory with 1,000 rows: **2.6 MB** (lowest among the frameworks).
- Bundle: **4.8 kB** gzip (smallest among the frameworks).

[Unreleased]: https://github.com/KaikSelhorst/fk/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/KaikSelhorst/fk/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/KaikSelhorst/fk/releases/tag/v0.1.0
