// The animations benchmark's list (bench/browser/animate.ts): N rows, each
// fading in as it is added and out as it is removed, 200 ms, opacity, ease;
// each framework in its own documented way. `plain`: the same list without
// animations (for the bundle's difference only).
export const N = 1000;
export const ids = Array.from({ length: N }, (_, i) => i);
export const DURATION = 200;

/** What every implementation exposes on window.app. */
export interface AnimateApp {
  /** the N rows added (each enters) */
  show(): void;
  /** every row removed (each leaves) */
  hide(): void;
}
