// The Lab's study of "Element enter and exit animations": /lab/element-transitions (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "element-transitions",
  title: "Element enter and exit animations",
  question: "How does an element animate as it appears (a branch shown, a row added) and as it leaves, before fk removes it?",
  status: "built",
  chosen: "enter-leave",
  criteria: [
    { key: "lists", label: "Lists", hint: "what a list pays when nothing animates (1,000 rows cleared)" },
    { key: "platform", label: "Platform", hint: "how much is CSS the browser already runs, and not fk's API" },
  ],
  notes: [
    "The enter is the platform's: CSS `@starting-style` gives a transition its first values when an element is " +
      "inserted (Baseline since 2024: Chrome 117, Firefox 129, Safari 17.5). Nothing of fk's needed: an fk element " +
      "inserted transitions from them as any element does.",
    "The exit is not: a node removed is gone at once, its animation with it. `transition-behavior: allow-discrete` " +
      "animates `display: none`, an element hidden, not one removed. So someone keeps the node in the page until its " +
      "animation ends: that part is fk's, whatever the option.",
    "Where fk removes nodes (src/dom.ts): a ternary's or `&&`'s branch swapped (`clearRange`), a `For` row " +
      "(`removeRow`), a whole list at once (`clearRange` over the rows, or `clearAll`: the parent emptied in one " +
      "call). An exit waits there: the leaving nodes stay in place, out of fk's bookkeeping (their effects stopped, " +
      "their owner disposed), and are removed when their animations end; the new nodes go in beside them at once.",
    "What to wait for: `element.getAnimations({ subtree: true })` once the leaving style applies, then their " +
      "`finished`; none (no property changed) removes at once. A timeout in case one never ends.",
    "Only the top of what leaves: a branch's or a row's own elements, not elements deep inside them (Svelte's " +
      "local default: a parent leaving does not play every child's exit).",
    "The cost to measure: the path that removes nodes is the list benchmarks' hottest (clearing 1,000 rows). An " +
      "option that checks every removed element for animations pays on every clear; one that knows at the build " +
      "which elements may leave pays nothing elsewhere.",
    "The tools an app already has, with each form: the CSS (its own, animate.css, `@keyframes`) and Tailwind v4 " +
      "(`starting:`, `data-leaving:`) through `leave` alone: fk waits for the element's CSS animations. Web " +
      "Animations (`el.animate`) and Motion's `animate` (Web Animations underneath for most properties) are seen by " +
      "`getAnimations()` too. GSAP and anime.js animate frame by frame in JavaScript, which the browser does not see " +
      "as animations: only a function given to `leave` (their tweens can be awaited) tells fk when they end.",
    "An enter in JavaScript needs the element in the page: `onMount` runs once per component (not when a branch or " +
      "a row appears), and `ref` gives the element when it is made. Hence an `enter` attribute, run once the element " +
      "is inserted; the CSS needs none (`@starting-style`).",
    "Built (enter-leave), measured on test/routes-app (gzip, the files' hashed names masked): an app without " +
      "`enter`/`leave` +9 B (18,895 → 18,904; raw −2 B: every removal now goes through `clearRange`, which asks the " +
      "hook, and a row's own removal loop went). The table's A/B (6 rounds × 10 runs, CPU 4×, against HEAD): every " +
      "operation the same, remove row −1.3%, clear 1,000 rows −1.0%. With them, against the same component without: " +
      "`leave` alone +168 B, `leave={fade}` +351 B (the presets' code +183 B), `enter={fly} leave={fade}` +428 B. " +
      "First written: +37 B for apps without (three checks), `leave` +195 B, the presets +216 B.",
    "The benchmark (bench/browser/animate.ts: 1,000 rows, 200 ms fade, CPU 4×, 60 fps, median of 10) found three " +
      "slow paths, fixed: a row's exit read `getAnimations({ subtree: true })` right after starting, and the browser " +
      "goes through the whole document's each time (exit start 2.7 s → 0.4 s: one `document.getAnimations()` per " +
      "change, only for `leave` alone; a returned Animation is waited for directly); each row's read computed the " +
      "style again (the reads moved after every start, in one microtask); `inert` on each cost 70 ms per 1,000 (now " +
      "`data-leaving` on every leaving element, free; `[data-leaving] { pointer-events: none }` in the CSS where " +
      "clicks must stop). Then: exit start 109 ms (by hand 100, Svelte 104, Vue 65, Solid 152, React 434), its " +
      "longest frame 111 ms (Vue 313, Svelte 472), 10 frames dropped (Svelte 42, Vue 32), all removed at 262 ms " +
      "(Svelte 877, Vue 691, React 665, Solid 5,138), 489 B for animating (Svelte 1,286, Solid 1,410, Vue 3,225, " +
      "React's Motion 51,761). Vue starts faster (enter 131 ms vs 236, exit 65 vs 109): CSS classes cost less to " +
      "start than a Web Animation per element; its exit's frames come later (313 ms).",
    "Reviewed after: the presets held their end (`fill: \"both\"`), so every element that entered kept a finished " +
      "animation (1,000 rows: 1,000 in `document.getAnimations()`); now the enter holds its start (`backwards`), the " +
      "exit its end (`forwards`): none kept. The exit's start went 109 → 244 ms, as by hand without kept animations " +
      "(252; with them 100): an element whose animation is kept is ready to animate again. Enters in one microtask " +
      "per change: 226–237 → 213 ms.",
    "Checked in Edge (a built app): `leave` alone sets `data-leaving`, opacity 1 → 0.18 at 150 ms, removed by 400 " +
      "ms; `@starting-style` enters 0 → 0.77 → 1; `fly` as `enter` 0 → 0.80 → 1; `fade` as `leave` 1 → 0.83, " +
      "removed; a list's row leaves while the others stay.",
    "Not here: page transitions (built: the platform's view transitions), and moves inside a list (FLIP): a study " +
      "of their own if this one is built.",
    "The experiment that decides: the same toasts (added, dismissed), a dialog's content and a list's rows " +
      "removed, written with each option and with Svelte, Vue, Solid (solid-transition-group) and React (Motion's " +
      "AnimatePresence): lines and concepts, the bytes for it, the frame times while 20 rows leave, and the list " +
      "benchmark's clear with nothing animating.",
  ],
  frameworks: [
    {
      name: "Svelte",
      code: `<script>
  import { fade, fly } from "svelte/transition";
</script>

{#if open}
  <div class="toast" in:fly={{ y: 8 }} out:fade>Saved</div>
{/if}`,
      complaints: [
        "Global or local: in Svelte 3 an exit played when a parent was destroyed too, and held a page change " +
          "(SvelteKit #628); Svelte 4 made them local, and those who wanted them on a page change lost them",
        "An exit that stalls and leaves its element in the page, an enter played during a parent's exit (svelte #9198)",
        "Transitions are JavaScript functions (CSS generated per frame), not the app's CSS",
      ],
    },
    {
      name: "Vue",
      code: `<Transition name="fade">
  <div v-if="open" class="toast">Saved</div>
</Transition>

<style>
.fade-enter-from, .fade-leave-to { opacity: 0; }
.fade-enter-active, .fade-leave-active { transition: opacity 200ms; }
</style>`,
      complaints: [
        "One element at the root of `<Transition>`: a fragment or a text warns, a component with two roots does " +
          "not animate",
        "`mode=\"out-in\"` with Suspense or async components fails (vuejs/core #7649); TransitionGroup crashes on " +
          "text nodes and on an async component not loaded (#4621, #7898)",
        "Six class names to learn per transition",
      ],
    },
    {
      name: "Solid",
      code: `import { Transition } from "solid-transition-group"; // a community package

<Transition
  onEnter={(el, done) => el.animate([{ opacity: 0 }, { opacity: 1 }], 200).finished.then(done)}
  onExit={(el, done) => el.animate([{ opacity: 1 }, { opacity: 0 }], 200).finished.then(done)}
>
  <Show when={open()}><div class="toast">Saved</div></Show>
</Transition>`,
      complaints: ["Not in Solid: a package, one element at its root", "Rapid changes not always smooth (its known issues)"],
    },
    {
      name: "React",
      code: `import { AnimatePresence, motion } from "motion/react"; // Motion, a library

<AnimatePresence>
  {open && <motion.div key="toast" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}
</AnimatePresence>`,
      complaints: [
        "Nothing in React for an exit: a library (Motion, ~30 kB+), or `<ViewTransition>`, still experimental",
        "A key on every child, and the child must be the presence's direct one",
      ],
    },
  ],
  options: [
    {
      id: "enter-leave",
      name: "`enter` and `leave`: a preset, any library's function, or the CSS",
      summary: "Two attributes with one contract: a function that animates the element (fk waits for what it returns before " +
        "removing it). fk/animate's presets (fade, fly, scale, slide: Web Animations, reduced motion respected) are " +
        "such functions, and so is a GSAP, Motion or anime.js call. An app whose animation is in its CSS (Tailwind, " +
        "animate.css) writes `leave` alone: fk sets `data-leaving` and waits for the element's CSS animations; its " +
        "enter is `@starting-style`. The compiler sees the attributes: only an app with them carries the code, only " +
        "the presets imported.",
      code: `import { fade, fly } from "fk/animate";

// the common case: one word each way
<div class="toast" enter={fly({ y: 8 })} leave={fade}>Saved</div>

// a library: the same attributes; fk waits for what leave returns
<div enter={(el) => gsap.from(el, { opacity: 0 })} leave={(el) => animate(el, { opacity: 0 })}>…</div>

// the animation in the CSS (Tailwind): leave alone, the enter @starting-style
<div class="toast transition starting:opacity-0 data-leaving:opacity-0" leave>…</div>

// a list, staggered
<For each={rows.value}>{(r, i) => <li enter={fade({ delay: i.value * 30 })} leave={fade}>{r.name}</li>}</For>`,
      pros: [
        "The common case in one word, as Svelte's `transition:fade`, without its global/local trap: only what is " +
          "removed itself plays its exit, and a page change waits for none",
        "Any animation tool through the same attribute: CSS, Web Animations, Motion, GSAP, anime.js (they return " +
          "something to wait for)",
        "Which form is not a choice: where the animation is written decides it (the CSS: `leave`; JavaScript: its " +
          "function)",
        "Typed, checked at the build (on a component, not an element: an error with the fix); 0 B without them, " +
          "only the presets imported",
      ],
      cons: [
        "Two attributes and a module to learn",
        "An element shown again while it leaves is a new one entering beside it (Vue's way), not the leaving one " +
          "reversed (Svelte's): to study",
        "A library's animation does not know reduced motion: the docs say so; the presets do",
      ],
      cost: "Estimate: ~200–300 B gzip for an app with `enter`/`leave` (the hooks, the wait); each preset ~60–100 B; 0 B " +
        "otherwise",
      scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 5, lists: 5, platform: 4 },
      recommended: true,
    },
    {
      id: "leave-attr",
      name: "A `leave` attribute; the animation in CSS",
      summary: "An element written with `leave` waits, when fk removes it, for its CSS: fk sets `data-leaving` on it and " +
        "removes it once its animations end. The enter is `@starting-style`. The compiler sees `leave`: only an app " +
        "with it carries the waiting, and only those elements are checked.",
      code: `<For each={toasts.value}>{(t) => <div class="toast" leave>{t.text}</div>}</For>

/* the app's CSS: the platform for the enter, data-leaving for the exit */
.toast { transition: opacity 200ms, translate 200ms; }
@starting-style { .toast { opacity: 0; translate: 0 8px; } }
.toast[data-leaving] { opacity: 0; translate: 0 8px; }`,
      pros: [
        "The animation is the app's CSS: any property, any timing, media queries (reduced motion)",
        "One attribute, no component, no wrapper element",
        "Nothing for elements without it, nothing for an app without it",
        "Works the same for a branch, a row, a component's root",
      ],
      cons: [
        "A new attribute to learn (the compiler's, not HTML's)",
        "The element leaving still takes its space until removed (the CSS can take it out of the flow)",
        "Only CSS animations: a JavaScript one needs a ref",
      ],
      cost: "Estimate: ~150–250 B gzip for an app with `leave` (the wait, the hook in the removals); 0 B otherwise",
      scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 3, lists: 5, platform: 4 },
    },
    {
      id: "css-only",
      name: "CSS alone: `[data-leaving]` found in the app's CSS",
      summary: "No attribute: the CLI finds `[data-leaving]` in the app's CSS (as it finds `@view-transition`) and turns " +
        "the exits on; fk then sets `data-leaving` on every element it removes and waits for those whose style " +
        "animates.",
      code: `/* the app's CSS only */
.toast { transition: opacity 200ms; }
@starting-style { .toast { opacity: 0; } }
.toast[data-leaving] { opacity: 0; }`,
      pros: ["Nothing in the JSX at all", "The platform's way of thinking: style decides"],
      cons: [
        "Every element removed is marked and its style computed: a clear of 1,000 rows pays it",
        "Which elements animate is invisible in the code that removes them",
        "Only for apps whose CSS the CLI sees (routes/)",
      ],
      cost: "Estimate: ~200 B gzip, and a style recalculation on every removal for an app with the rule",
      scores: { dx: 4, performance: 2, size: 5, effort: 3, familiar: 3, lists: 1, platform: 5 },
    },
    {
      id: "transition-component",
      name: "A `<Transition>` component (Vue's)",
      summary: "A component around what appears and leaves, with class names for each phase (enter-from, leave-to…), as Vue.",
      code: `<Transition name="fade">{open.value && <div class="toast">Saved</div>}</Transition>

.fade-enter-from, .fade-leave-to { opacity: 0; }
.fade-enter-active, .fade-leave-active { transition: opacity 200ms; }`,
      pros: ["Known from Vue", "The phases as classes, for frameworks of CSS utilities"],
      cons: [
        "A wrapper per place, one element inside (Vue's most reported limit)",
        "Six class names where the platform has `@starting-style`",
        "Lists need a second component (TransitionGroup)",
      ],
      cost: "Estimate: ~0.5 kB gzip",
      scores: { dx: 3, performance: 4, size: 3, effort: 3, familiar: 4, lists: 3, platform: 2 },
    },
    {
      id: "on-leave",
      name: "An `onLeave` handler (JavaScript)",
      summary: "`onLeave={(el) => promise}`: fk removes the element when the promise settles; the app animates as it likes " +
        "(Web Animations, a library). The enter: `ref` or `@starting-style`.",
      code: `<div class="toast" onLeave={(el) => el.animate([{ opacity: 1 }, { opacity: 0 }], 200).finished}>
  Saved
</div>`,
      pros: [
        "Any animation: Web Animations, springs, a library",
        "Like the `leave` attribute, the compiler knows which elements",
      ],
      cons: [
        "The animation in JavaScript, not the CSS (no media queries, no :hover)",
        "An event name for something that is not a DOM event",
      ],
      cost: "Estimate: ~150 B gzip for an app that uses it",
      scores: { dx: 4, performance: 4, size: 5, effort: 4, familiar: 4, lists: 5, platform: 3 },
    },
    {
      id: "view-transitions",
      name: "View transitions for each change",
      summary: "A change that removes an element runs in `document.startViewTransition`, the element named " +
        "(`view-transition-name`): the browser animates its old picture away, as for pages.",
      code: `.toast { view-transition-name: match-element; }
::view-transition-old(*):only-child { animation: 200ms fade-out; }`,
      pros: ["The platform's, as page transitions are", "Moves too (positions animated)"],
      cons: [
        "One transition at a time on the page: two changes close together cut each other",
        "The page does not answer clicks during one",
        "Pictures, not elements: text that changes during it does not",
      ],
      cost: "Estimate: the page transitions' code reused, a capture per change",
      scores: { dx: 3, performance: 2, size: 4, effort: 4, familiar: 2, lists: 2, platform: 5 },
    },
  ],
};
