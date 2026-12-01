// Animated diagrams for the guides: a clock (a signal of seconds), boxes lit
// for a while, and labeled packets moving between them. Everything a frame
// shows is computed from the clock, so pausing, restarting or stepping is
// only setting it; each SVG attribute that reads it is all that updates.
import { effect, For, onCleanup, signal, type Signal } from "fk";
import { fade, fly, slide } from "fk/animate";
import { sounds } from "fk/sound";
import { cue, sound, toggleSound, type Cue } from "../sound";

export interface Clock {
  /** seconds since the start, 0 to `duration`, looping */
  time: Signal<number>;
  playing: Signal<boolean>;
  duration: number;
  /** watches the figure: runs only while it is on screen and the tab is shown */
  observe(el: Element): void;
}

/**
 * A diagram's clock. Plays while seen; a reader who asked for less motion
 * gets it paused on `poster` (the frame that tells the most), to play or
 * step by hand.
 */
export function clock(duration: number, poster = 0): Clock {
  const time = signal(0);
  const playing = signal(true);
  let visible = false;
  let frame = 0;
  let last: number | undefined;
  const tick = (now: number) => {
    if (last !== undefined) time.value = (time.peek() + (now - last) / 1000) % duration;
    last = now;
    frame = requestAnimationFrame(tick);
  };
  const sync = () => {
    cancelAnimationFrame(frame);
    last = undefined;
    if (playing.peek() && visible && !document.hidden) frame = requestAnimationFrame(tick);
  };
  effect(() => {
    void playing.value;
    if (typeof window !== "undefined") sync();
  });
  return {
    time,
    playing,
    duration,
    observe(el) {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        playing.value = false;
        time.value = poster;
      }
      const io = new IntersectionObserver(([e]) => {
        visible = e?.isIntersecting ?? false;
        sync();
      });
      io.observe(el);
      document.addEventListener("visibilitychange", sync);
      onCleanup(() => {
        io.disconnect();
        document.removeEventListener("visibilitychange", sync);
        cancelAnimationFrame(frame);
      });
    },
  };
}

/** 0 before `start`, 1 after `start + span`, smooth between. */
export const progress = (t: number, start: number, span: number) => {
  const x = Math.max(0, Math.min(1, (t - start) / span));
  return x * x * (3 - 2 * x);
};

/** Whether the clock is inside [from, to). */
const within = (t: number, from: number, to: number) => t >= from && t < to;

/**
 * Plays `what` each time the clock, playing, passes `at` (a loop's wrap too;
 * not a jump: a restart, a step by hand). With sound off it watches nothing:
 * no work on each frame.
 */
const onPass = (c: Clock, at: number, what: Cue) => {
  let before: number | undefined;
  effect(() => {
    if (!sound.value) {
      before = undefined;
      return;
    }
    const t = c.time.value;
    if (before !== undefined && c.playing.peek()) {
      // forward within the loop, or past its end (it wraps from near the end, not from a jump back)
      const passed = t >= before ? before < at && at <= t : before > c.duration - 0.25 && (at > before || at <= t);
      if (passed) cue(what);
    }
    before = t;
  });
};

export interface Step {
  at: number;
  text: string;
}

/**
 * A figure: the drawing, the step being shown (from the clock), and the
 * controls. `steps` are the story's moments: "Next step" goes to the next one.
 */
export const Diagram = (p: { clock: Clock; width: number; height: number; label: string; steps: Step[]; children?: any }) => {
  const c = p.clock;
  const current = () => {
    let s = p.steps[0]!;
    for (const step of p.steps) if (c.time.value >= step.at) s = step;
    return s;
  };
  const next = () => {
    cue("toggle");
    const t = c.time.peek();
    const after = p.steps.find((s) => s.at > t + 0.01);
    c.playing.value = false;
    c.time.value = after?.at ?? p.steps[0]!.at;
  };
  return (
    <figure class="diagram" ref={(el: Element) => c.observe(el)}>
      <svg viewBox={`0 0 ${p.width} ${p.height}`} role="img" aria-label={p.label}>
        {p.children}
      </svg>
      <figcaption>
        <p class="diagram-step" aria-live={c.playing.value ? "off" : "polite"}>
          {current().text}
        </p>
        <div class="diagram-controls">
          <button type="button" onClick={() => ((c.time.value = 0), (c.playing.value = true), cue("restart"))} aria-label="Restart">
            ↻
          </button>
          <button type="button" class="play" onClick={() => ((c.playing.value = !c.playing.value), cue("toggle"))}>
            {c.playing.value ? "Pause" : "Play"}
          </button>
          <button type="button" onClick={next}>
            Next step →
          </button>
        </div>
      </figcaption>
    </figure>
  );
};

/** A box: lit while the clock is in one of `lit`'s windows; its second line may follow the clock. */
export const Box = (p: { clock: Clock; x: number; y: number; w: number; h?: number; label: string; sub?: string | ((t: number) => string); lit?: [number, number][]; kind?: string }) => {
  const h = p.h ?? 46;
  const on = () => (p.lit ?? []).some(([a, b]) => within(p.clock.time.value, a, b));
  const sub = () => (typeof p.sub === "function" ? p.sub(p.clock.time.value) : p.sub);
  return (
    <g class={`d-box${p.kind === undefined ? "" : " " + p.kind}${on() ? " on" : ""}`}>
      <rect x={p.x} y={p.y} width={p.w} height={h} rx="7" />
      <text x={p.x + p.w / 2} y={p.y + (p.sub === undefined ? h / 2 + 4 : h / 2 - 3)} text-anchor="middle" class="d-label">
        {p.label}
      </text>
      {p.sub !== undefined && (
        <text x={p.x + p.w / 2} y={p.y + h / 2 + 13} text-anchor="middle" class="d-sub">
          {sub()}
        </text>
      )}
    </g>
  );
};

/** A line between two points: the way packets go. */
export const Wire = (p: { from: [number, number]; to: [number, number]; bend?: number }) => {
  const [x1, y1] = p.from;
  const [x2, y2] = p.to;
  const mx = (x1 + x2) / 2 + (p.bend ?? 0);
  return <path class="d-wire" d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`} />;
};

/** A labeled message from one point to another, along the wire's curve, between `start` and `start + span`. */
export const Packet = (p: { clock: Clock; start: number; span: number; from: [number, number]; to: [number, number]; label: string; kind?: string; width?: number; bend?: number }) => {
  const w = p.width ?? Math.max(40, p.label.length * 7 + 16);
  const at = () => {
    const t = progress(p.clock.time.value, p.start, p.span);
    const [x1, y1] = p.from;
    const [x2, y2] = p.to;
    const mx = (x1 + x2) / 2 + (p.bend ?? 0);
    // the same cubic as the wire: x by its two middle points, y eased
    const x = (1 - t) ** 3 * x1 + 3 * (1 - t) ** 2 * t * mx + 3 * (1 - t) * t * t * mx + t ** 3 * x2;
    const y = (1 - t) ** 3 * y1 + 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3 * y2;
    return `translate(${x.toFixed(1)} ${y.toFixed(1)})`;
  };
  // its sounds: a tick as it leaves, a note as it arrives
  onPass(p.clock, p.start, "send");
  onPass(p.clock, p.start + p.span, "arrive");
  const opacity = () => {
    const t = (p.clock.time.value - p.start) / p.span;
    return Math.max(0, Math.min(1, t * 8 + 0.0001, (1 - t) * 8)).toFixed(2);
  };
  return (
    <g class={`d-packet ${p.kind ?? ""}`} transform={at()} opacity={opacity()} aria-hidden="true">
      <rect x={-w / 2} y="-11" width={w} height="22" rx="11" />
      <text y="4" text-anchor="middle">
        {p.label}
      </text>
    </g>
  );
};

// ---------------------------------------------------------------------------
// The guides' diagrams
// ---------------------------------------------------------------------------

/** Reactivity: one write, and only what read it runs again. */
export const SignalFlow = () => {
  const c = clock(7, 2.6);
  return (
    <Diagram
      clock={c}
      width={680}
      height={230}
      label="A write to first reaches full, then the effect and the paragraph that read it; last is not touched"
      steps={[
        { at: 0, text: "first.value = \"Augusta\": a write." },
        { at: 1.0, text: "first holds the new value, and knows who read it: full, nothing else." },
        { at: 1.7, text: "full computes again, reading first and last: \"Augusta Lovelace\"." },
        { at: 2.5, text: "full's readers run: the effect logs it, and the <p>'s text changes. No component runs again; last never moved." },
      ]}
    >
      <Wire from={[160, 115]} to={[226, 67]} />
      <Wire from={[326, 67]} to={[386, 115]} />
      <Wire from={[326, 163]} to={[386, 115]} />
      <Wire from={[506, 115]} to={[540, 67]} />
      <Wire from={[506, 115]} to={[540, 163]} />
      <Box clock={c} x={14} y={92} w={146} label="first.value =" sub={'"Augusta"'} kind="write" lit={[[0, 0.9]]} />
      <Box clock={c} x={226} y={44} w={100} label="first" sub={(t) => (t < 1.0 ? '"Ada"' : '"Augusta"')} kind="signal" lit={[[1.0, 1.6]]} />
      <Box clock={c} x={226} y={140} w={100} label="last" sub={'"Lovelace"'} kind="signal" />
      <Box clock={c} x={386} y={92} w={120} label="full (memo)" sub={(t) => (t < 1.7 ? "Ada Lovelace" : "Augusta Lovelace")} lit={[[1.7, 2.4]]} />
      <Box clock={c} x={540} y={44} w={128} label="effect" sub={(t) => (t < 2.5 ? "logged once" : "logs again")} lit={[[2.5, 3.6]]} />
      <Box clock={c} x={540} y={140} w={128} label="<p>" sub={(t) => (t < 2.5 ? "Ada Lovelace" : "Augusta Lovelace")} kind="dom" lit={[[2.5, 3.6]]} />
      <Packet clock={c} start={0.3} span={0.7} from={[160, 115]} to={[226, 67]} label="set" kind="write" />
      <Packet clock={c} start={1.05} span={0.6} from={[326, 67]} to={[386, 115]} label="changed" />
      <Packet clock={c} start={1.85} span={0.65} from={[506, 115]} to={[540, 67]} label="run" />
      <Packet clock={c} start={1.85} span={0.65} from={[506, 115]} to={[540, 163]} label="text" />
    </Diagram>
  );
};

/** Navigation: the route's code on hover, its data a moment later, the click shows it at once. */
export const NavigationFlow = () => {
  const c = clock(8, 3.6);
  return (
    <Diagram
      clock={c}
      width={680}
      height={250}
      label="The pointer over a link fetches the route's code; staying over it fetches its data; the click then shows the page at once"
      steps={[
        { at: 0, text: "The reader is on /, with a link to /posts/x." },
        { at: 0.5, text: "The pointer gets over the link: the route's code is fetched (and its CSS with it)." },
        { at: 1.8, text: "65 ms over it: the page's data is asked for too, while the reader is still deciding." },
        { at: 3.2, text: "The click: code and data are both here, the page shows at once. Nothing kept for later: an answer no click takes in 3 s is dropped." },
      ]}
    >
      <Wire from={[230, 82]} to={[470, 82]} bend={0} />
      <Wire from={[230, 160]} to={[470, 160]} bend={0} />
      <Box clock={c} x={14} y={24} w={190} h={200} label="" />
      <text x={30} y={46} class="d-caption">
        the browser
      </text>
      <Box clock={c} x={30} y={60} w={160} label={'<a href="/posts/x">'} sub={(t) => (t < 0.5 ? "" : t < 3.2 ? "pointer over" : "clicked")} kind="dom" lit={[[0.5, 3.3]]} />
      <Box clock={c} x={30} y={140} w={160} label="the page" sub={(t) => (t < 3.3 ? "/" : "/posts/x")} lit={[[3.3, 4.6]]} />
      <Box clock={c} x={470} y={24} w={196} h={200} label="" />
      <text x={486} y={46} class="d-caption">
        the server
      </text>
      <Box clock={c} x={486} y={60} w={164} label="route's code" sub="posts/[slug]-….js, .css" kind="code" lit={[[0.9, 1.4]]} />
      <Box clock={c} x={486} y={140} w={164} label="its load" sub="x-fk-data → { post }" kind="data" lit={[[2.2, 2.7]]} />
      <Packet clock={c} start={0.55} span={0.5} from={[230, 82]} to={[470, 82]} label="GET code" kind="code" />
      <Packet clock={c} start={1.2} span={0.5} from={[470, 82]} to={[230, 82]} label="js + css" kind="code" />
      <Packet clock={c} start={1.85} span={0.5} from={[230, 160]} to={[470, 160]} label="GET data" kind="data" />
      <Packet clock={c} start={2.5} span={0.5} from={[470, 160]} to={[230, 160]} label="{ post }" kind="data" />
    </Diagram>
  );
};

/** Styles: a page's CSS arrives with its HTML; a large stylesheet and a font's files once, kept; a navigation fetches a route's CSS with its code. */
export const CssFlow = () => {
  const c = clock(9, 1.4);
  return (
    <Diagram
      clock={c}
      width={680}
      height={270}
      label="A page's CSS arrives in its HTML and it paints; a large stylesheet and the font come once and are kept; a click fetches the next route's CSS with its code, and its page shows styled"
      steps={[
        { at: 0, text: "The browser asks for /blog/post." },
        { at: 0.4, text: "Its HTML has the page's CSS and its layouts' written in a <style>: it paints with that first answer, no stylesheet to wait for." },
        { at: 1.5, text: "A route file's CSS past 4 kB (a large Tailwind) is a file of its own, linked: fetched once, kept for every page." },
        { at: 2.6, text: "The font comes as the head asked, preloaded, while the page shows its fitted fallback: the text does not move when it arrives." },
        { at: 4.2, text: "A click to /about: the router fetches the route's code and its CSS file together, and shows the page with its style." },
        { at: 6.0, text: "The next pages ask for none of it again: the stylesheet and the font are kept by the browser." },
      ]}
    >
      <Wire from={[230, 70]} to={[450, 70]} bend={0} />
      <Wire from={[230, 130]} to={[450, 130]} bend={0} />
      <Wire from={[230, 190]} to={[450, 190]} bend={0} />
      <Box clock={c} x={14} y={24} w={190} h={226} label="" />
      <text x={30} y={46} class="d-caption">
        the browser
      </text>
      <Box clock={c} x={30} y={60} w={160} label="the page" sub={(t) => (t < 0.9 ? "/blog/post: …" : t < 4.9 ? "/blog/post, painted" : "/about, painted")} kind="dom" lit={[[0.9, 1.6], [4.9, 6.0]]} />
      <Box clock={c} x={30} y={130} w={160} label="kept" sub={(t) => (t < 2.1 ? "nothing yet" : t < 3.2 ? "layout.css" : "layout.css, geist.woff2")} lit={[[2.1, 2.5], [3.2, 3.6], [6.0, 7.5]]} />
      <Box clock={c} x={30} y={190} w={160} label="text" sub={(t) => (t < 0.9 ? "" : t < 3.2 ? '"Geist fallback"' : "Geist")} lit={[[3.2, 3.8]]} />
      <Box clock={c} x={450} y={24} w={216} h={226} label="" />
      <text x={466} y={46} class="d-caption">
        the server
      </text>
      <Box clock={c} x={466} y={56} w={184} label="the page's HTML" sub="<style> its CSS </style>" kind="code" lit={[[0.3, 0.8]]} />
      <Box clock={c} x={466} y={116} w={184} label="files, named by content" sub="layout.css · geist.woff2" kind="code" lit={[[1.6, 2.1], [2.7, 3.2]]} />
      <Box clock={c} x={466} y={176} w={184} label="/about's route" sub="about.js · about.css" kind="data" lit={[[4.3, 4.8]]} />
      <Packet clock={c} start={0.1} span={0.35} from={[230, 70]} to={[450, 70]} label="GET /blog/post" kind="data" />
      <Packet clock={c} start={0.45} span={0.45} from={[450, 70]} to={[230, 70]} label="HTML + <style>" kind="code" />
      <Packet clock={c} start={1.55} span={0.55} from={[450, 130]} to={[230, 130]} label="layout.css" kind="code" />
      <Packet clock={c} start={2.65} span={0.55} from={[450, 130]} to={[230, 130]} label="geist.woff2" kind="code" />
      <Packet clock={c} start={4.2} span={0.35} from={[230, 190]} to={[450, 190]} label="GET code" kind="data" />
      <Packet clock={c} start={4.55} span={0.4} from={[450, 190]} to={[230, 190]} label="js + css" kind="code" />
    </Diagram>
  );
};

/** A server function: the call goes as a request, the middleware runs first, the result comes back. */
export const ServerFunctionFlow = () => {
  const c = clock(7, 3.1);
  return (
    <Diagram
      clock={c}
      width={680}
      height={150}
      label="A call to a server function becomes a POST request; the folder's middleware runs, then the function, and its result comes back as the call's { data }"
      steps={[
        { at: 0, text: "In the browser, like(slug) is a call like any other. fk's plugin left only its id there: none of its code." },
        { at: 0.4, text: "It goes as a POST to /__fk/fn/…, its arguments as JSON (a File beside them, a FormData as a form's body)." },
        { at: 1.3, text: "On the server, the middleware of its file's folder runs first: who is calling (locals())." },
        { at: 2.0, text: "Then the function itself: its schema, if it has one, checked its input first (a public endpoint: anything can arrive)." },
        { at: 2.7, text: "Its result comes back as JSON: the call resolves { data }, or { error, status } for an error() it gave." },
      ]}
    >
      <Wire from={[180, 55]} to={[292, 55]} bend={0} />
      <Wire from={[422, 55]} to={[470, 55]} bend={0} />
      <Box clock={c} x={14} y={32} w={166} label="await like(slug)" sub={(t) => (t < 3.2 ? "pending…" : "→ { data: { likes: 13 } }")} kind="dom" lit={[[0, 0.5], [3.2, 4.4]]} />
      <Box clock={c} x={292} y={32} w={130} label="middleware.ts" sub="locals()" lit={[[1.3, 2.0]]} />
      <Box clock={c} x={470} y={32} w={196} label="like(slug) on the server" sub="db.like(slug)" kind="code" lit={[[2.0, 2.7]]} />
      <text x={236} y={20} text-anchor="middle" class="d-path">
        POST /__fk/fn/…
      </text>
      <Packet clock={c} start={0.45} span={0.8} from={[180, 55]} to={[292, 55]} label={'["x"]'} kind="data" />
      <Packet clock={c} start={1.95} span={0.4} from={[422, 55]} to={[470, 55]} label="call" />
      <Packet clock={c} start={2.7} span={0.9} from={[470, 100]} to={[180, 100]} label="{ likes: 13 }" kind="data" bend={0} />
    </Diagram>
  );
};

// ---------------------------------------------------------------------------
// Live demos: the real thing, in the page
// ---------------------------------------------------------------------------

/** Animations: toasts that fly in and fade out, and a section that slides open; fk/animate's presets as an app uses them. */
export const AnimationDemo = () => {
  let next = 1;
  const toasts = signal<{ id: number; text: string }[]>([]);
  const open = signal(false);
  const add = () => {
    const id = next++;
    toasts.value = [...toasts.value, { id, text: `Saved draft #${id}` }];
  };
  const remove = (id: number) => (toasts.value = toasts.value.filter((t) => t.id !== id));
  return (
    <figure class="demo">
      <div class="demo-stage">
        <div class="demo-toasts">
          <For each={toasts.value} fallback={<p class="demo-empty">No toasts: add one.</p>}>
            {(t: { id: number; text: string }) => (
              <div class="demo-toast" enter={fly({ y: 10 })} leave={fade}>
                {t.text}
                <button type="button" aria-label="Dismiss" onClick={() => remove(t.id)}>
                  ✕
                </button>
              </div>
            )}
          </For>
        </div>
        <section class="demo-accordion">
          <button type="button" aria-expanded={open.value} onClick={() => (open.value = !open.value)}>
            {open.value ? "▾" : "▸"} Shipping details
          </button>
          {open.value && (
            <div class="demo-panel" enter={slide} leave={slide}>
              <p>Ships in 2 days. Free over $50. Returns within 30 days.</p>
            </div>
          )}
        </section>
      </div>
      <figcaption>
        <p class="diagram-step">
          A live demo: <code>enter={"{fly({ y: 10 })}"}</code> and <code>leave={"{fade}"}</code> on each toast, <code>slide</code> on the panel.
        </p>
        <div class="diagram-controls">
          <button type="button" onClick={add}>
            Add a toast
          </button>
          <button type="button" onClick={() => toasts.value.length > 0 && remove(toasts.value[0]!.id)}>
            Remove one
          </button>
        </div>
      </figcaption>
    </figure>
  );
};

/** The Sound guide's demo: the guide's own cues, played by its buttons (sound turned on from the header, or here). */
const demo = sounds(
  {
    like: { notes: "scale", length: 0.09 },
    land: { notes: "chord", octave: 4, wave: "triangle", length: 0.55 },
    reset: { notes: ["G4", "C4"], gap: 0.09, length: 0.18 },
    failed: { notes: ["C3"], wave: "sawtooth", length: 0.3, volume: 0.5 },
  },
  { echo: true },
);

export const SoundDemo = () => (
  <figure class="demo">
    <div class="demo-stage demo-sounds">
      <button type="button" class="demo-counter" onClick={() => demo.like()}>
        Like
      </button>
      <button type="button" onClick={() => [0, 30, 60].forEach((ms) => setTimeout(() => demo.land(), ms))}>
        Three packets land
      </button>
      <button type="button" onClick={() => demo.reset()}>
        Reset
      </button>
      <button type="button" onClick={() => demo.failed()}>
        Failed
      </button>
    </div>
    <figcaption>
      <p class="diagram-step">
        {sound.value
          ? "Sound is on. Like walks up the scale, the three landings sound as one chord."
          : "Sound is off, as it starts: these buttons play nothing until it is on."}
      </p>
      <div class="diagram-controls">
        <button type="button" aria-pressed={sound.value ? "true" : "false"} onClick={toggleSound}>
          {sound.value ? "Turn sound off" : "Turn sound on"}
        </button>
      </div>
    </figcaption>
  </figure>
);

/** Server rendering: the page is sent as soon as its shell is ready; a Suspense's content follows in the same response. */
export const StreamingFlow = () => {
  const c = clock(8, 3.4);
  return (
    <Diagram
      clock={c}
      width={680}
      height={240}
      label="The server sends the page with the Suspense fallback first; when the slow data is ready, its HTML follows in the same response and takes the fallback's place; then the browser hydrates"
      steps={[
        { at: 0, text: "A request for /posts/x. The page's load is fast; the comments, inside a Suspense, are slow." },
        { at: 0.5, text: "The load done, the page goes at once: header, post, and the Suspense's fallback where the comments will be." },
        { at: 1.5, text: "The reader already sees the post. The response is still open: the comments' query runs on the server." },
        { at: 3.0, text: "Their HTML follows in the same response, with a small script that puts it in the fallback's place." },
        { at: 4.0, text: "Then the browser hydrates: it takes over the server's nodes, makes none again, and the page responds to clicks." },
      ]}
    >
      <Box clock={c} x={14} y={24} w={210} h={196} label="" />
      <text x={30} y={46} class="d-caption">
        the server
      </text>
      <Box clock={c} x={30} y={60} w={178} label="load()" sub="the post: 20 ms" kind="code" lit={[[0.1, 0.5]]} />
      <Box clock={c} x={30} y={140} w={178} label="<Suspense>" sub={(t) => (t < 1.0 ? "" : t < 3.0 ? "comments: 1.4 s…" : "comments ready")} lit={[[1.0, 3.0]]} />
      <Box clock={c} x={456} y={24} w={210} h={196} label="" />
      <text x={472} y={46} class="d-caption">
        the browser
      </text>
      <Box clock={c} x={472} y={60} w={178} label="the post" sub={(t) => (t < 1.0 ? "" : t < 4.0 ? "shown" : "hydrated")} kind="dom" lit={[[1.0, 1.6], [4.0, 4.8]]} />
      <Box clock={c} x={472} y={140} w={178} label="comments" sub={(t) => (t < 1.0 ? "" : t < 3.5 ? "Loading comments…" : "12 comments")} kind="dom" lit={[[3.5, 4.1], [4.0, 4.8]]} />
      <Wire from={[208, 83]} to={[472, 83]} bend={0} />
      <Wire from={[208, 163]} to={[472, 163]} bend={0} />
      <Packet clock={c} start={0.5} span={0.6} from={[208, 83]} to={[472, 83]} label="HTML: page + fallback" kind="code" width={150} />
      <Packet clock={c} start={3.0} span={0.6} from={[208, 163]} to={[472, 163]} label="HTML: comments + script" kind="data" width={160} />
    </Diagram>
  );
};

/** Introduction: the counter of the example, live, with how many times its component ran (once, whatever the clicks). */
export const CounterDemo = () => {
  const count = signal(0);
  const runs = signal(0);
  const Counter = () => {
    runs.value = runs.peek() + 1; // this function's own runs: 1
    return (
      <button type="button" class="demo-counter" onClick={() => (count.value++, cue("toggle"))}>
        clicked {count.value} times
      </button>
    );
  };
  return (
    <figure class="demo">
      <div class="demo-stage demo-one">
        <Counter />
      </div>
      <figcaption>
        <p class="diagram-step">
          Clicked {count.value} times. The component ran <b>{runs.value}</b> {runs.value === 1 ? "time" : "times"}: each click changes one
          text node, nothing runs again.
        </p>
      </figcaption>
    </figure>
  );
};
