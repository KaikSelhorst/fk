// fk/animate's presets, with the Web Animations API as the browser gives it (stubbed: no browser here).
import { describe, expect, test } from "bun:test";

const query = { matches: false };
const timings: KeyframeEffectOptions[] = [];
Object.assign(globalThis, {
  matchMedia: () => query,
  KeyframeEffect: class {
    target: unknown = null;
    timing: KeyframeEffectOptions;
    constructor(el: unknown, _frames?: unknown, timing?: KeyframeEffectOptions) {
      // (one argument: a copy of another effect, its timing)
      this.timing = timing ?? (el as { timing: KeyframeEffectOptions }).timing;
      timings.push(this.timing);
    }
  },
  Animation: class {
    play() {}
  },
});
const { fade } = await import("../src/animate");
const el = { nodeType: 1 } as unknown as Element;

describe("fk/animate", () => {
  test("a reader who asked for less motion gets none: no duration, no delay (a staggered row is not held hidden) (#183)", () => {
    query.matches = true;
    fade({ delay: 90 })(el);
    expect(timings.at(-1)).toMatchObject({ duration: 0, delay: 0 });
    query.matches = false;
    fade({ delay: 90 })(el);
    expect(timings.at(-1)).toMatchObject({ duration: 200, delay: 90 });
  });
});
