// Hand-written DOM: the floor.
import { type ControlApp, ids, load, portalTarget, respond } from "../shared";

const main = document.getElementById("main")!;
const target = portalTarget();
let nodes: Element[] = [];

const make = (tag: string, cls: string, i: number) => {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = String(i);
  return el;
};
const fill = (parent: Element, tag: string, cls: string) => {
  nodes = ids.map((i) => parent.appendChild(make(tag, cls, i)));
};
const clear = () => {
  for (const n of nodes) n.remove();
  nodes = [];
};
let loading: Element | null = null;
let token = 0;

const app: ControlApp = {
  dynamicMount: () => fill(main, "span", "a"),
  dynamicSwitch: () => {
    nodes = nodes.map((n, i) => {
      const b = make("b", "b", i);
      n.replaceWith(b);
      return b;
    });
  },
  dynamicUnmount: clear,
  switchMount: () => fill(main, "span", "sa"),
  switchChange: () => {
    nodes = nodes.map((n, i) => {
      const b = make("b", "sb", i);
      n.replaceWith(b);
      return b;
    });
  },
  switchUnmount: clear,
  portalMount: () => fill(target, "p", "p"),
  portalUnmount: clear,
  lazyMount: () => {
    loading = main.appendChild(make("p", "loading", 0));
    const t = ++token;
    load(null).then(() => {
      if (t !== token) return;
      loading!.remove();
      loading = null;
      fill(main, "i", "l");
    });
  },
  lazyUnmount: () => {
    token++;
    loading?.remove();
    loading = null;
    clear();
  },
};
Object.assign(window, { app, respond });
