// Baseline: plain JavaScript, hand-optimized (template cloning, direct refs).
import { buildLabels } from "../../shared/data";

const main = document.getElementById("main")!;
main.innerHTML = `<div class="container"><div class="jumbotron"><h1>vanilla</h1>
<button id="run">Create 1,000 rows</button><button id="runlots">Create 10,000 rows</button>
<button id="add">Append 1,000 rows</button><button id="update">Update every 10th row</button>
<button id="clear">Clear</button><button id="swaprows">Swap Rows</button></div>
<table class="table"><tbody id="tbody"></tbody></table></div>`;

const tbody = document.getElementById("tbody")!;
const tpl = document.createElement("template");
tpl.innerHTML = `<tr><td class="col-md-1"> </td><td class="col-md-4"><a> </a></td><td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td><td class="col-md-6"></td></tr>`;
const rowTpl = tpl.content.firstChild as HTMLTableRowElement;

interface Row { id: number; label: string; tr: HTMLTableRowElement; text: Text }
let rows: Row[] = [];
let selected: Row | null = null;
const byTr = new WeakMap<Element, Row>();

function create(d: { id: number; label: string }): Row {
  const tr = rowTpl.cloneNode(true) as HTMLTableRowElement;
  (tr.firstChild!.firstChild as Text).data = String(d.id);
  const text = tr.childNodes[1]!.firstChild!.firstChild as Text;
  text.data = d.label;
  const row = { ...d, tr, text };
  byTr.set(tr, row);
  return row;
}
function append(data: { id: number; label: string }[]) {
  const frag = document.createDocumentFragment();
  for (const d of data) {
    const r = create(d);
    rows.push(r);
    frag.appendChild(r.tr);
  }
  tbody.appendChild(frag);
}
function clear() {
  tbody.textContent = "";
  rows = [];
  selected = null;
}

const actions: Record<string, () => void> = {
  run: () => (clear(), append(buildLabels(1000))),
  runlots: () => (clear(), append(buildLabels(10000))),
  add: () => append(buildLabels(1000)),
  update: () => {
    for (let i = 0; i < rows.length; i += 10) rows[i]!.text.data = rows[i]!.label += " !!!";
  },
  clear,
  swaprows: () => {
    if (rows.length <= 998) return;
    const a = rows[1]!, b = rows[998]!;
    const after = b.tr.nextSibling;
    tbody.insertBefore(b.tr, a.tr);
    tbody.insertBefore(a.tr, after);
    rows[1] = b;
    rows[998] = a;
  },
};

main.addEventListener("click", (e) => {
  const t = e.target as Element;
  if (t.tagName === "BUTTON" && actions[t.id]) return actions[t.id]!();
  const a = t.closest("a");
  if (!a) return;
  const tr = a.closest("tr")!;
  const row = byTr.get(tr)!;
  if (a.parentElement!.cellIndex === 1) {
    if (selected) selected.tr.className = "";
    tr.className = "danger";
    selected = row;
  } else {
    tr.remove();
    rows.splice(rows.indexOf(row), 1);
    if (selected === row) selected = null;
  }
});
