// Theory: build many rows from one HTML string (one parse) instead of cloning
// a template per row. Measures, in the vanilla page, the ceiling of each way
// to create N benchmark rows (JS + DOM, no layout), with the references a
// framework needs afterwards (the row, its label text, its links).
//   bun experiments/create-html.ts [--rows 1000] [--runs 30] [--throttle 4]
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "../cdp";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ROWS = Number(opt("rows", "1000"));
const RUNS = Number(opt("runs", "30"));
const THROTTLE = Number(opt("throttle", "4"));

const server = serveDir(join(import.meta.dir, "..", "dist"));
const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
const loaded = cdp.once("Page.loadEventFired");
await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/vanilla/` });
await loaded;

const page = `(() => {
const ROW = '<td class="col-md-1"></td><td class="col-md-4"><a></a></td><td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td><td class="col-md-6"></td>';
const tbody = document.querySelector("tbody");
const tpl = document.createElement("template");
tpl.innerHTML = "<tr>" + ROW + "</tr>";
const proto = tpl.content.firstChild;
const words = ["pretty","large","big","small","tall","short","long","handsome","plain","quaint"];
const data = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, label: words[i % 10] + " red table" }));
const esc = (s) => s.replace(/[&<]/g, (c) => (c === "&" ? "&amp;" : "&lt;"));
const keep = [];
const ways = {
  // per row: clone, then set the texts through the references
  clone(rows) {
    const frag = document.createDocumentFragment();
    for (const r of rows) {
      const tr = proto.cloneNode(true);
      const td1 = tr.firstChild, td2 = td1.nextSibling, a = td2.firstChild, a2 = td2.nextSibling.firstChild;
      td1.textContent = r.id;
      a.textContent = r.label;
      keep.push(tr, a.firstChild, a, a2);
      frag.appendChild(tr);
    }
    tbody.appendChild(frag);
  },
  // one string with the texts in it, one parse, then walk for the references
  html(rows) {
    let s = "";
    for (const r of rows) s += '<tr><td class="col-md-1">' + r.id + '</td><td class="col-md-4"><a>' + esc(r.label) + '</a></td><td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td><td class="col-md-6"></td></tr>';
    const t = document.createElement("template");
    t.innerHTML = "<table><tbody>" + s + "</tbody></table>";
    const body = t.content.firstChild.firstChild;
    for (let tr = body.firstChild; tr !== null; tr = tr.nextSibling) {
      const td2 = tr.firstChild.nextSibling, a = td2.firstChild, a2 = td2.nextSibling.firstChild;
      keep.push(tr, a.firstChild, a, a2);
    }
    while (body.firstChild) tbody.appendChild(body.firstChild); // rows move one by one
  },
  // the same, but the rows are moved with one range extraction
  htmlFrag(rows) {
    let s = "";
    for (const r of rows) s += '<tr><td class="col-md-1">' + r.id + '</td><td class="col-md-4"><a>' + esc(r.label) + '</a></td><td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td><td class="col-md-6"></td></tr>';
    const t = document.createElement("template");
    t.innerHTML = "<table><tbody>" + s + "</tbody></table>";
    const body = t.content.firstChild.firstChild;
    for (let tr = body.firstChild; tr !== null; tr = tr.nextSibling) {
      const td2 = tr.firstChild.nextSibling, a = td2.firstChild, a2 = td2.nextSibling.firstChild;
      keep.push(tr, a.firstChild, a, a2);
    }
    const range = document.createRange();
    range.selectNodeContents(body);
    tbody.appendChild(range.extractContents());
  },
  // empty rows from one string (texts set after, as bindings would), straight into the live tbody
  htmlEmpty(rows) {
    tbody.insertAdjacentHTML("beforeend", ("<tr>" + ROW + "</tr>").repeat(rows.length));
    let i = 0;
    for (let tr = tbody.firstChild; tr !== null; tr = tr.nextSibling) {
      const r = rows[i++];
      const td1 = tr.firstChild, td2 = td1.nextSibling, a = td2.firstChild, a2 = td2.nextSibling.firstChild;
      td1.textContent = r.id;
      a.textContent = r.label;
      keep.push(tr, a.firstChild, a, a2);
    }
  },
  // the texts in the string, parsed straight into the live tbody
  htmlLive(rows) {
    let s = "";
    for (const r of rows) s += '<tr><td class="col-md-1">' + r.id + '</td><td class="col-md-4"><a>' + esc(r.label) + '</a></td><td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td><td class="col-md-6"></td></tr>';
    tbody.insertAdjacentHTML("beforeend", s);
    for (let tr = tbody.firstChild; tr !== null; tr = tr.nextSibling) {
      const td2 = tr.firstChild.nextSibling, a = td2.firstChild, a2 = td2.nextSibling.firstChild;
      keep.push(tr, a.firstChild, a, a2);
    }
  },
};
window.__run = (name, n) => {
  tbody.textContent = "";
  keep.length = 0;
  const rows = data(n);
  const t0 = performance.now();
  ways[name](rows);
  const t = performance.now() - t0;
  if (tbody.rows.length !== n || tbody.rows[n - 1].cells[1].textContent !== rows[n - 1].label) throw new Error(name + " is wrong");
  return t;
};
return Object.keys(ways);
})()`;
const names = await cdp.eval<string[]>(page);
const t: Record<string, number[]> = Object.fromEntries(names.map((n) => [n, []]));
for (let r = 0; r < RUNS; r++)
  for (let k = 0; k < names.length; k++) {
    const name = names[(k + r) % names.length]!;
    t[name]!.push(await cdp.eval<number>(`new Promise((res) => requestAnimationFrame(() => setTimeout(() => res(__run(${JSON.stringify(name)}, ${ROWS})))))`));
  }
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
console.log(`${ROWS} rows · CPU ${THROTTLE}x · median of ${RUNS} (ms, JS + DOM)`);
const base = median(t.clone!);
for (const n of names) console.log(n.padEnd(12), median(t[n]!).toFixed(2).padStart(8), `${((median(t[n]!) / base - 1) * 100).toFixed(1)}%`.padStart(8));
await browser.close();
server.stop();
process.exit(0);
