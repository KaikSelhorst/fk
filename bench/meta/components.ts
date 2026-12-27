// The components (src/components/, GUIDELINES.md "Components"): each one's cost, the gzip of a
// small app with its attributes (and its buttons) over the same app without them, built as fk build does
// (minified, production). The CHANGELOG quotes these numbers.
//
//   bun bench/meta/components.ts
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = join(import.meta.dir, "../..");
const { fk } = await import("../../src/build/plugin");
const dir = mkdtempSync(join(root, ".bench-components-"));
// each: the app with the component, the same without, and what both declare first (another signal)
const apps: Record<string, [string, string, string?]> = {
  dialog: [`<div><button opens={s}>Open</button><dialog modal={s}><button closes={s}>x</button></dialog></div>`, `<div><button>Open</button><dialog><button>x</button></dialog></div>`],
  popover: [`<div><button opens={s}>Open</button><div popover={s}>p</div></div>`, `<div><button>Open</button><div>p</div></div>`],
  menu: [`<div><button opens={s}>Open</button><div menu={s}><button>Copy</button></div></div>`, `<div><button>Open</button><div><button>Copy</button></div></div>`],
  tooltip: [`<div><button shows={s}>?</button><span tooltip={s}>tip</span></div>`, `<div><button>?</button><span>tip</span></div>`],
  toast: [`<ol><li toast={s} value="a">a</li></ol>`, `<ol><li>a</li></ol>`],
  details: [`<details open={s} value="a"><summary>a</summary></details>`, `<details><summary>a</summary></details>`],
  tabs: [`<div><div><button tab={s} value="a">A</button></div><section tabpanel={s} value="a">a</section></div>`, `<div><div><button>A</button></div><section>a</section></div>`],
  toggle: [`<button toggle={s}>B</button>`, `<button>B</button>`],
  listbox: [`<div><input combobox={s} /><ul><li option={s} value="a">a</li></ul></div>`, `<div><input /><ul><li>a</li></ul></div>`],
  select: [`<div><button opens={o}>Pick</button><ul popover={o} listbox={s}><li option={s} value="a">a</li></ul></div>`, `<div><button>Pick</button><ul><li>a</li></ul></div>`, "const o = signal(false);"],
  toolbar: [`<div role="toolbar"><button>B</button><button>I</button></div>`, `<div><button>B</button><button>I</button></div>`],
  // a menu's bar, and a context menu: the menu's own cost not counted (the app without has its menus)
  menubar: [
    `<div role="menubar"><button opens={s}>File</button><div menu={s}><button>New</button></div></div>`,
    `<div><button opens={s}>File</button><div menu={s}><button>New</button></div></div>`,
  ],
  contextmenu: [`<div><section contextmenu={s}>area</section><div menu={s}><button>Copy</button></div></div>`, `<div><section>area</section><div menu={s}><button>Copy</button></div></div>`],
};
const size = async (jsx: string, setup = "") => {
  const f = join(dir, "main.tsx");
  writeFileSync(f, `import { render, signal } from "fk";\nconst s = signal<any>(null);\n${setup}\nrender(() => ${jsx}, document.body);\n`);
  const r = await Bun.build({ entrypoints: [f], minify: true, target: "browser", define: { "process.env.NODE_ENV": JSON.stringify("production") }, plugins: [fk()] });
  if (!r.success) throw new AggregateError(r.logs);
  let n = 0;
  for (const o of r.outputs) n += Bun.gzipSync(new Uint8Array(await o.arrayBuffer())).length;
  return n;
};
try {
  for (const [name, [withIt, without, setup]] of Object.entries(apps)) console.log(`${name.padEnd(8)} ${(await size(withIt, setup)) - (await size(without, setup))} B`);
} finally {
  rmSync(dir, { recursive: true });
}
