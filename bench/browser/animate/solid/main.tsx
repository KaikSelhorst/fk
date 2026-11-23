// Idiomatic Solid: solid-transition-group (Solid has none of its own), Web Animations in onEnter/onExit as its README shows.
import { createSignal, For } from "solid-js";
import { render } from "solid-js/web";
import { TransitionGroup } from "solid-transition-group";
import { DURATION, ids, type AnimateApp } from "../shared";

const [rows, setRows] = createSignal<number[]>([]);
const fade = (el: Element, done: () => void, back: boolean) =>
  el.animate([{ opacity: 0 }, {}], { duration: DURATION, easing: "ease", fill: "both", direction: back ? "reverse" : "normal" }).finished.then(done);
render(
  () => (
    <ul>
      <TransitionGroup onEnter={(el, done) => fade(el, done, false)} onExit={(el, done) => fade(el, done, true)}>
        <For each={rows()}>{(i) => <li class="row">{i}</li>}</For>
      </TransitionGroup>
    </ul>
  ),
  document.getElementById("main")!,
);
(window as any).app = { show: () => setRows(ids), hide: () => setRows([]) } satisfies AnimateApp;
