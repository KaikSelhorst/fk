// fk/animate: presets for an element's `enter` and `leave` (Web Animations).
// Each is a function of the element, so `enter={fade}` animates with its
// defaults and `enter={fade({ duration: 300 })}` with others; as `leave` it
// plays backwards. A reader who asked for less motion (prefers-reduced-motion)
// gets none. Only the presets an app imports are in its bundle.

export interface AnimateOptions {
  /** ms; 200 by default */
  duration?: number;
  /** ms before it starts (a list's rows: `delay: i * 30`) */
  delay?: number;
  /** a CSS easing; "ease" by default */
  easing?: string;
}

/** A preset: the element's animation as `enter` or `leave`, or, given options, another preset with them. */
export interface Preset<O> {
  (el: Element, leaving?: boolean): Animation;
  (options: O): (el: Element, leaving?: boolean) => Animation;
}

/** Keyframes from the hidden state to the shown one (`{}`: the element as it is). */
type Frames<O> = (o: O, el: Element) => Keyframe[];

/** Whether the reader asked for less motion: one query, made when first animating (none on the server), its answer kept current by the browser. */
let reduce: MediaQueryList | undefined;

function preset<O extends AnimateOptions>(frames: Frames<O>, perElement?: boolean): Preset<O> {
  const make = (o: O) => {
    // the effect, parsed once for entering and once for leaving and copied for each element: a list's
    // 1,000 rows leave in 12 ms of script instead of 58 (CPU 4×), each element.animate() parsing its
    // keyframes and timing again. Not for keyframes made from the element (slide's height).
    const parsed: Record<string, KeyframeEffect> = {};
    return (el: Element, leaving?: boolean): Animation => {
      const still = (reduce ??= matchMedia("(prefers-reduced-motion: reduce)")).matches;
      const duration = still ? 0 : (o.duration ?? 200);
      const timing: KeyframeEffectOptions = {
        duration,
        // no motion: no wait either (a staggered row held at its first frame for its delay)
        delay: still ? 0 : o.delay,
        easing: o.easing ?? "ease",
        // entering: its start held while it waits (a delay), nothing once done (a
        // finished animation the browser can drop); leaving: its end held until removed
        fill: leaving ? "forwards" : "backwards",
        direction: leaving ? "reverse" : "normal",
      };
      // (one per direction and duration: the reader's motion setting can change it)
      const effect = perElement ? new KeyframeEffect(el, frames(o, el), timing) : new KeyframeEffect((parsed[duration + "" + !!leaving] ??= new KeyframeEffect(null, frames(o, el), timing)));
      effect.target = el;
      const a = new Animation(effect);
      a.play();
      return a;
    };
  };
  const plain = make({} as O);
  // (options have no nodeType; on the server there is no Element to test against)
  return ((x: Element | O, leaving?: boolean) => ((x as Node).nodeType === undefined ? make(x as O) : plain(x as Element, leaving))) as Preset<O>;
}

/** Opacity from 0. */
export const fade: Preset<AnimateOptions> = /* @__PURE__ */ preset(() => [{ opacity: 0 }, {}]);

/** Opacity from 0, moved from `x`, `y` (px; `y: 8` by default). */
export const fly: Preset<AnimateOptions & { x?: number; y?: number }> = /* @__PURE__ */ preset((o: AnimateOptions & { x?: number; y?: number }) => [
  { opacity: 0, translate: `${o.x ?? 0}px ${o.y ?? 8}px` },
  {},
]);

/** Opacity from 0, scaled from `start` (0.95 by default). */
export const scale: Preset<AnimateOptions & { start?: number }> = /* @__PURE__ */ preset((o: AnimateOptions & { start?: number }) => [
  { opacity: 0, scale: String(o.start ?? 0.95) },
  {},
]);

/** Its height from 0 (an accordion's panel, a row that opens). */
export const slide: Preset<AnimateOptions> = /* @__PURE__ */ preset((_, el) => [
  { height: "0px", overflow: "hidden", paddingBlock: "0px", marginBlock: "0px" },
  // (to its height as laid out: a height of `auto` does not animate; the CSS height, which counts the
  // padding and the border only with box-sizing: border-box, as offsetHeight always does)
  { height: getComputedStyle(el).height, overflow: "hidden" },
], true);
