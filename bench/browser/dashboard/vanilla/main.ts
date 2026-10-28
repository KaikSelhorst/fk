// Baseline: hand-written, keeps the text node of every cell and writes it directly.
import { changes, COLS, grid, type DashboardApp, prepare } from "../shared";

const table = document.createElement("table");
const tbody = document.createElement("tbody");
table.appendChild(tbody);
document.getElementById("main")!.appendChild(table);

let cells: Text[] = [];
const app: DashboardApp = {
  prepare,
  create() {
    const data = grid();
    const tpl = document.createElement("tr");
    for (let c = 0; c < COLS; c++) tpl.appendChild(document.createElement("td")).appendChild(document.createTextNode(""));
    const frag = document.createDocumentFragment();
    cells = [];
    for (const row of data) {
      const tr = tpl.cloneNode(true) as HTMLTableRowElement;
      let td = tr.firstChild;
      for (const v of row) {
        const t = td!.firstChild as Text;
        t.data = String(v);
        cells.push(t);
        td = td!.nextSibling;
      }
      frag.appendChild(tr);
    }
    tbody.appendChild(frag);
  },
  tick(t) {
    const ch = changes(t);
    for (let i = 0; i < ch.length; i += 3) cells[ch[i]! * COLS + ch[i + 1]!]!.data = String(ch[i + 2]);
  },
  clear() {
    tbody.textContent = "";
    cells = [];
  },
};
(window as any).app = app;
