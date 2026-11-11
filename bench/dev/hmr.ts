// Save → page updated, in the browser: the home page open in Edge (or
// Chromium), the home's <h1> changed on disk, until the page in the browser
// shows it; and whether the page reloaded to get there (a reload loses what
// the page had: form input, scroll, state). Median of 5 saves per framework.
// Usage: bun bench/dev/hmr.ts [--only fk,next]
import { join } from "node:path";
import { defaultBrowser, openBrowser } from "../browser/cdp";
import { FW, start } from "./frameworks";

const args = Bun.argv.slice(2);
const ONLY = (args.includes("--only") ? args[args.indexOf("--only") + 1]! : "fk,next,sveltekit,nuxt,solidstart").split(",");
const SAVES = 5;
const H1 = /<h1>Posts[^<]*<\/h1>/;
/**
 * The page's clock minus this process's (Date.now() on both; the browser may
 * run on Windows): from the quickest of a few round trips.
 */
async function skew(): Promise<number> {
  let best = { rtt: Infinity, off: 0 };
  for (let i = 0; i < 15; i++) {
    const a = Date.now();
    const page = await cdp.eval<number>("Date.now()");
    const b = Date.now();
    if (b - a < best.rtt) best = { rtt: b - a, off: page - (a + b) / 2 };
  }
  return best.off;
}

// the browser runs on the Windows side under WSL: the dev servers listen on every address
const ip = (await Bun.$`hostname -I`.text()).trim().split(" ")[0];
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
const h1 = () => cdp.eval<string>(`document.querySelector("h1")?.textContent ?? ""`).catch(() => "");
const results: Record<string, { save: number | null; reloads: number }> = {};
let port = 4300;

for (const name of ONLY) {
  const fw = FW[name]!;
  const pagePath = join(fw.dir, fw.page);
  const original = await Bun.file(pagePath).text();
  const p = port++;
  const s = start(fw.dev(p, true), fw.dir);
  try {
    // served, then open in the browser and hydrated (the dev servers compile on the first request)
    const url = `http://${ip}:${p}/`;
    const deadline = performance.now() + 120000;
    while (performance.now() < deadline && !(await fetch(url).then((r) => r.text(), () => "")).includes(">Posts</h1>")) await Bun.sleep(100);
    await cdp.navigate(url);
    await Bun.sleep(3000);
    const times: number[] = [];
    let reloads = 0;
    for (let i = 1; i <= SAVES; i++) {
      // the page notes when its <h1> shows the new text (a reload: polled after)
      await cdp.eval(
        `window.__mark = 1; window.__at = 0; new MutationObserver((_, o) => { if (document.querySelector("h1")?.textContent === "Posts ${i}") { window.__at = Date.now(); o.disconnect(); } }).observe(document, { subtree: true, childList: true, characterData: true })`,
      );
      const off = await skew();
      const t0 = Date.now();
      await Bun.write(pagePath, original.replace(H1, `<h1>Posts ${i}</h1>`));
      let t: number | null = null;
      while (Date.now() - t0 < 30000) {
        if ((await h1()) === `Posts ${i}`) {
          const at = await cdp.eval<number>("window.__at || 0").catch(() => 0);
          // reloaded: the observer is gone, the time it was seen here
          t = at > 0 ? at - off - t0 : Date.now() - t0;
          break;
        }
        await Bun.sleep(5);
      }
      if (t !== null) times.push(t);
      if (!(await cdp.eval("window.__mark === 1").catch(() => false))) reloads++;
      await Bun.sleep(1000);
    }
    results[name] = { save: times.length > 0 ? median(times) : null, reloads };
    console.error(`  ${name}: ${times.map((t) => t.toFixed(0)).join(", ")} ms, ${reloads} reloads`);
  } finally {
    await Bun.write(pagePath, original);
    await s.stop();
  }
}
await browser.close();

const fmt = (v: number | null) => (v == null ? "—" : `${v.toFixed(0)} ms`);
console.log(`\nSave → page updated in the browser · Bun ${Bun.version} · median of ${SAVES}\n`);
const W = 13;
console.log("".padEnd(24) + ONLY.map((n) => n.padStart(W)).join(""));
console.log("save → page updated".padEnd(24) + ONLY.map((n) => fmt(results[n]?.save ?? null).padStart(W)).join(""));
console.log("page reloaded".padEnd(24) + ONLY.map((n) => `${results[n]?.reloads ?? "—"}/${SAVES}`.padStart(W)).join(""));
await Bun.write(join(import.meta.dir, "hmr.json"), JSON.stringify(results, null, 2));
