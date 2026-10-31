// Hand-written baseline: one request per card, DOM written directly.
import { api, type AsyncApp, ids, respond } from "../shared";

const main = document.getElementById("main")!;
let version = 0;
let cards: { name: Text; score: Text }[] = [];
let token = 0;

async function load(t: number) {
  const items = await Promise.all(ids.map((id) => api(id, version)));
  if (t !== token) return;
  if (cards.length === 0) {
    main.textContent = "";
    const frag = document.createDocumentFragment();
    for (const item of items) {
      const div = document.createElement("div");
      div.className = "card";
      const b = document.createElement("b");
      b.className = "name";
      const name = b.appendChild(document.createTextNode(item.name));
      const i = document.createElement("i");
      const score = i.appendChild(document.createTextNode(String(item.score)));
      div.append(b, " ", i);
      frag.appendChild(div);
      cards.push({ name, score });
    }
    main.appendChild(frag);
  } else
    for (let k = 0; k < items.length; k++) {
      cards[k]!.name.data = items[k]!.name;
      cards[k]!.score.data = String(items[k]!.score);
    }
}

const app: AsyncApp = {
  mount() {
    main.innerHTML = '<p class="loading">loading</p>';
    void load(++token);
  },
  refetch() {
    version++;
    void load(++token);
  },
  unmount() {
    token++;
    cards = [];
    main.textContent = "";
  },
};
Object.assign(window, { app, respond });
