import { ids, type AnimateApp } from "../shared";

const ul = document.createElement("ul");
document.getElementById("main")!.appendChild(ul);
(window as any).app = {
  show() {
    for (const i of ids) {
      const li = document.createElement("li");
      li.className = "row";
      li.textContent = String(i);
      ul.appendChild(li);
    }
  },
  hide() {
    ul.textContent = "";
  },
} satisfies AnimateApp;
