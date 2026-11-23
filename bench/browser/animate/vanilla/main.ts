// The floor: the same list by hand, Web Animations on each row.
import { DURATION, ids, type AnimateApp } from "../shared";

const ul = document.createElement("ul");
document.getElementById("main")!.appendChild(ul);
const fade = (el: Element, back: boolean) =>
  el.animate([{ opacity: 0 }, {}], { duration: DURATION, easing: "ease", fill: "both", direction: back ? "reverse" : "normal" });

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
