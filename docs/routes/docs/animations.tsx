// /docs/animations: the Animations guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { AnimationDemo } from "../../pages/diagrams";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Animate elements as they enter and leave with fk/animate's presets or any library, and transitions between pages.";

export default () => <GuidePage slug="animations" description={description} Page={Animations} />;

const Animations = () => (
  <>
    <h1>Animations</h1>
    <p>
      An element animates as it comes and as it goes with <code>enter</code> and <code>leave</code>. Each takes a function that animates
      the element: a preset of <code>fk/animate</code>, or any library's call. fk runs <code>enter</code> once the element is in the page,
      and keeps an element written with <code>leave</code> in the page until its animation ends.
    </p>
    <Code title="components/Toasts.tsx">{`
      import { fade, fly } from "fk/animate";

      export const Toasts = () => (
        <For each={toasts.value}>
          {(t) => (
            <div class="toast" enter={fly({ y: 8 })} leave={fade}>
              {t.text}
            </div>
          )}
        </For>
      );
    `}</Code>
    <AnimationDemo />
    <ul class="points">
      <li>
        <b>The presets</b>: <code>fade</code>, <code>fly</code> (<code>x</code>, <code>y</code>), <code>scale</code> (<code>start</code>
        ), <code>slide</code> (the height), with <code>duration</code>, <code>delay</code> and <code>easing</code>:{" "}
        <code>{"fade({ duration: 300 })"}</code>. As <code>leave</code> they play backwards. They are the browser's Web Animations, and a
        reader who asked for less motion gets none. Only those imported are in the bundle.
      </li>
      <li>
        <b>Any library</b>: <code>enter</code> and <code>leave</code> get the element; fk waits for what <code>leave</code> returns, a
        promise, an <code>Animation</code> or a library's tween. One that throws is one with no animation: the element goes at once, and
        the error is in the console.
      </li>
    </ul>
    <Code>{`
      import { fade, fly, scale, slide } from "fk/animate";

      {open.value && <div class="panel" enter={slide} leave={slide}>…</div>}                    // an accordion: its height
      {dialog.value && <dialog open enter={scale({ start: 0.95, duration: 150 })} leave={fade}>…</dialog>}
      <li enter={fly({ x: -16, delay: i.value * 30 })}>…</li>                                    // rows one after another
      {saved.value ? <p enter={fade({ duration: 300 })}>Saved</p> : <p>Saving…</p>}            // a branch: each side its own
    `}</Code>
    <Code>{`
      <div enter={(el) => gsap.from(el, { opacity: 0, y: 8 })} leave={(el) => gsap.to(el, { opacity: 0 })}>…</div>
      <div leave={(el) => el.animate([{ opacity: 1 }, { opacity: 0 }], 200)}>…</div>
    `}</Code>
    <h2 id="css">In the CSS</h2>
    <p>
      An animation written in the app's CSS (or Tailwind's classes) needs <code>leave</code> alone: fk sets <code>data-leaving</code> on the
      element and removes it once the CSS transitions and animations that start with it end; one that played already, as a spinner's, is
      not waited for. The enter is the platform's <code>@starting-style</code>: nothing of fk's.
    </p>
    <Code title="styles.css">{`
      .toast { transition: opacity 200ms, translate 200ms; }
      @starting-style { .toast { opacity: 0; translate: 0 8px; } }
      .toast[data-leaving] { opacity: 0; translate: 0 8px; }
    `}</Code>
    <Code>{`
      <div class="toast" leave>…</div>
      {/* Tailwind: transition starting:opacity-0 data-leaving:opacity-0 */}
    `}</Code>
    <ul class="points">
      <li>
        <b>Where the animation is written decides</b>: in the CSS, <code>leave</code> alone; in JavaScript, its function. A CSS animation
        needs no <code>enter</code>.
      </li>
      <li>
        <b>On a component</b> (<code>{"<Card leave={fade}>"}</code>, <code>{'<Dynamic component="p" leave>'}</code>) they are those of the
        element it spreads its props on. Written on the element or on the component, not in an object spread on it. A component that takes
        them out of its props (<code>{"({ leave, ...rest })"}</code>) has them for itself.
      </li>
      <li>
        <b>What leaves</b> is what fk removes itself: a branch of a ternary or <code>&&</code>, a list's row. Elements inside it go with it,
        without their own exits; a page change waits for none (<a href="/docs/navigation#page-transitions">page transitions</a> are the
        page's).
      </li>
      <li>
        While it leaves, the element has <code>data-leaving</code> (whatever animates it) and keeps its place: the new content goes in beside it
        at once. Shown again meanwhile, a new element enters. Not to be clicked meanwhile: <code>{"[data-leaving] { pointer-events: none; }"}</code>.
      </li>
      <li>
        An element hydrated (sent by the server) does not play its <code>enter</code>: it is already shown.
      </li>
      <li>
        <b>What it costs</b>: <code>leave</code> ~250 B gzip, <code>enter</code> ~40 B, a preset ~80 B (the first ~190 B, with what they
        share); only what an app writes and imports. An app without them: 9 B (the check where fk removes nodes), its lists as fast. 1,000 rows
        leave as fast as by hand (the <a href="/benchmarks">benchmarks</a>' animations).
      </li>
    </ul>
  </>
);
