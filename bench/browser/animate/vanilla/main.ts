// The floor: the same list by hand, Web Animations on each row. An enter's
// start held while it waits, nothing once done (`backwards`: a finished
// animation kept, `both`, makes the exit's start 2.4× faster, the element
// still ready to animate, but every row keeps it, as fk/animate does not).
import { DURATION, ids, type AnimateApp } from "../shared";

const ul = document.createElement("ul");
document.getElementById("main")!.appendChild(ul);
const fade = (el: Element, back: boolean) =>
  el.animate([{ opacity: 0 }, {}], { duration: DURATION, easing: "ease", fill: back ? "forwards" : "backwards", direction: back ? "reverse" : "normal" });

(window as any).app = {
  show() {
    for (const i of ids) {
      const li = document.createElement("li");
      li.className = "row";
      li.textContent = String(i);
      ul.appendChild(li);
      fade(li, false);
    }
  },
  hide() {
    for (const li of [...ul.children]) fade(li, true).finished.then(() => li.remove());
  },
} satisfies AnimateApp;
