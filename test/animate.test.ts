// fk/animate's presets, with the Web Animations API as the browser gives it (stubbed: no browser here).
import { describe, expect, test } from "bun:test";

const query = { matches: false };
const timings: KeyframeEffectOptions[] = [];
const frames: Keyframe[][] = [];
Object.assign(globalThis, {
  matchMedia: () => query,
  KeyframeEffect: class {
    target: unknown = null;
    timing: KeyframeEffectOptions;
    constructor(el: unknown, given?: Keyframe[], timing?: KeyframeEffectOptions) {
      // (one argument: a copy of another effect, its timing)
      this.timing = timing ?? (el as { timing: KeyframeEffectOptions }).timing;
      timings.push(this.timing);
      if (given !== undefined) frames.push(given);
    }
  },
  Animation: class {
    play() {}
  },
});
const { fade, slide } = await import("../src/animate");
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

  test("slide goes to the CSS height, not the padding and border's too: no jump at its end (#413)", () => {
    const was = globalThis.getComputedStyle;
    // (a panel of 100px with 16px of padding and a 2px border, as Firefox gives it)
    globalThis.getComputedStyle = (() => ({ height: "100px" })) as never;
    try {
      slide({ nodeType: 1, offsetHeight: 136 } as unknown as Element);
    } finally {
      globalThis.getComputedStyle = was;
    }
    expect(frames.at(-1)!.at(-1)!.height).toBe("100px");
  });
});
