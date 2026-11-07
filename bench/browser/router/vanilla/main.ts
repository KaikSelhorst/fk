// Hand-written History API routing: the floor.
import { items, type RouterApp } from "../shared";

const BASE = "/vanilla";
const main = document.getElementById("main")!;
main.innerHTML = `<nav><a href="${BASE}/" id="l-home">home</a><a href="${BASE}/about" id="l-about">about</a></nav><div id="view"></div>`;
const view = document.getElementById("view")!;
const list = (cls: string) => {
  const ul = document.createElement("ul");
  ul.className = cls;
  for (const i of items) {
    const li = document.createElement("li");
    li.textContent = `${cls} ${i}`;
    ul.appendChild(li);
  }
  return ul;
};
let page = "";
let section: HTMLElement | null = null;
let user: HTMLElement | null = null;
const show = () => {
  const path = location.pathname.slice(BASE.length) || "/";
  const m = /^\/users(?:\/([^/]+))?\/?$/.exec(path);
  const next = m ? "users" : path;
  if (next !== page) {
    view.textContent = "";
    section = user = null;
    if (next === "/") view.appendChild(list("home"));
    else if (next === "/about") view.appendChild(list("about"));
    else if (m) view.appendChild((section = document.createElement("section"))).className = "users";
    page = next;
  }
  if (m && section) {
    if (m[1] === undefined) section.innerHTML = `<p class="list">users</p>`;
    else if (user) user.textContent = m[1];
    else {
      section.textContent = "";
      user = section.appendChild(document.createElement("p"));
      user.className = "user";
      user.textContent = m[1];
    }
    if (m[1] === undefined) user = null;
  }
  for (const a of main.querySelectorAll("nav a")) a.classList.toggle("active", a.getAttribute("href") === location.pathname);
};
const go = (path: string) => {
  history.pushState(null, "", BASE + path);
  show();
};
addEventListener("popstate", show);
main.addEventListener("click", (e) => {
  const a = (e.target as Element).closest("a");
  if (!a) return;
  e.preventDefault();
  go(a.getAttribute("href")!.slice(BASE.length) || "/");
});
show();
const app: RouterApp = { go };
Object.assign(window, { app });
