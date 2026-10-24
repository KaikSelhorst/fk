# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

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

[Unreleased]: https://github.com/KaikSelhorst/fk/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/KaikSelhorst/fk/releases/tag/v0.1.0
