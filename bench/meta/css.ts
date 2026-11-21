// CSS modules: fk against Next.js, SvelteKit, Nuxt and SolidStart, the blog of
// bench/meta styled the same way in each (bench/meta/css-apps.ts: a global
// stylesheet, a module for the layout, the home, the post page and a page the
// benchmark never opens, ~4 kB each). Written into the apps for the run, put
// back after.
//
//   home CSS      what the home's first load gets as CSS: files linked, their
//                 size (gzip, each compressed here) with what the HTML has
//                 inline (<style>), and the HTML (gzip)
//   browser       Edge, CPU 4× slower and a slow 4G network (150 ms, 1.6
//                 Mbps), no cache, median of the loads: first contentful
//                 paint, largest contentful paint
//   navigation    a click on a post's link: until the post's title shows
//                 with its style (its color), and how many of the loads
//                 showed it before (unstyled), and the CSS files it fetched.
//                 Clicked from code (no pointer: as Enter on the link), and
//                 with the mouse: over the link 300 ms, pressed 100 ms,
//                 released (the click) until the title shows styled
//   dev save      fk dev and the others' dev servers: the home's module saved
//                 with another color for its heading, until the page in the
//                 browser shows it; whether it reloaded (median of 5)
//
// Usage: bun bench/meta/css.ts [--only fk,next] [--runs 10] [--skip-dev]
import { join } from "node:path";
import { defaultBrowser, openBrowser } from "../browser/cdp";
import { FW, start } from "../dev/frameworks";
import { APPS, HEADING_COLOR, HEADING_SAVED, TITLE_COLOR, apply, homeSaved } from "./css-apps";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ONLY = opt("only", "fk,next,sveltekit,nuxt,solidstart").split(",");
const RUNS = Number(opt("runs", "10"));
const SKIP_DEV = args.includes("--skip-dev");
const SAVES = 5;
const THROTTLE = 4;
// slow 4G (as Lighthouse's mobile): bytes and round trips both count
const NETWORK = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
const POST = "/posts/signals";
const POST_TITLE = "Signals, not re-renders";

const env = { ...process.env, BENCH_DELAY: "0", NODE_ENV: "production", NUXT_TELEMETRY_DISABLED: "1", NEXT_TELEMETRY_DISABLED: "1" };
const median = (xs: number[]) => (xs.length === 0 ? null : [...xs].sort((a, b) => a - b)[xs.length >> 1]!);
const ip = (await Bun.$`hostname -I`.text()).trim().split(" ")[0];

type Result = Record<string, number | null>;
const results: Record<string, Result> = {};
const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
await cdp.send("Network.enable");
await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__BENCH_DELAY = 0" });

// the apps put back however the run ends
let restore: (() => void) | null = null;
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    restore?.();
    process.exit(130);
  });

let port = 4500;
for (const name of ONLY) {
  const fw = FW[name]!;
  const r: Result = {};
  results[name] = r;
  restore = apply(name);
  try {
    const b = Bun.spawnSync(fw.build, { cwd: fw.dir, env, stdout: "pipe", stderr: "pipe" });
    if (b.exitCode !== 0) throw new Error(`build failed:\n${b.stderr.toString().slice(-1500)}`);
    const p = port++;
    const { cmd, env: own } = fw.serve(p);
    const server = Bun.spawn(["setsid", ...cmd], { cwd: fw.dir, env: { ...env, ...own }, stdout: "ignore", stderr: "pipe" });
    const base = `http://localhost:${p}`;
    try {
      const t0 = performance.now();
      let html = "";
      while (!html.includes(">Posts</h1>")) {
        if (performance.now() - t0 > 60000) throw new Error("the server did not answer");
        html = await fetch(base + "/").then((res) => res.text(), () => "");
        await Bun.sleep(5);
      }
      r.html = Bun.gzipSync(html).length;
      r.inline = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].reduce((s, m) => s + Bun.gzipSync(m[1]!).length, 0);

      // the browser: cold loads of the home, then a navigation to a post
      const url = `http://${ip}:${p}/`;
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
      await cdp.send("Network.emulateNetworkConditions", NETWORK);
      const fcp: number[] = [];
      const lcp: number[] = [];
      const styled: number[] = [];
      const homeCss = new Set<string>();
      const navCss = new Set<string>();
      let flashes = 0;
      let wrong = 0;
      for (let i = 0; i < RUNS; i++) {
        await cdp.navigate("about:blank");
        const css = new Set<string>();
        cdp.on("Network.responseReceived", (e) => {
          if (e.type === "Stylesheet") css.add(e.response.url);
        });
        await cdp.navigate(url);
        const paints = await cdp.eval<{ fcp: number; lcp: number }>(`new Promise((resolve) => {
          let lcp = 0;
          new PerformanceObserver((l) => { for (const e of l.getEntries()) lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
          const done = () => {
            const p = performance.getEntriesByName("first-contentful-paint")[0];
            p && lcp ? resolve({ fcp: p.startTime, lcp }) : requestAnimationFrame(done);
          };
          done();
        })`);
        fcp.push(paints.fcp);
        lcp.push(paints.lcp);
        // hydrated, the home styled as written
        await cdp.eval("new Promise((r) => setTimeout(r, 1500))");
        if ((await cdp.eval<string>(`getComputedStyle(document.querySelector("h1")).color`)) !== HEADING_COLOR) wrong++;
        if (i === 0) for (const c of css) homeCss.add(c);
        css.clear();
        // the navigation: until the title shows with its color; shown before it, a flash
        const nav = await cdp.eval<{ ms: number; flash: boolean }>(`new Promise((resolve) => {
          window.__same = 1;
          const a = document.querySelector('a[href="${POST}"]');
          let flash = false;
          const t0 = performance.now();
          const check = () => {
            const h = [...document.querySelectorAll("h1")].find((h) => h.textContent === ${JSON.stringify(POST_TITLE)});
            if (!h) return false;
            if (getComputedStyle(h).color === ${JSON.stringify(TITLE_COLOR)}) return true;
            flash = true;
            return false;
          };
          const o = new MutationObserver(() => { if (check()) { o.disconnect(); resolve({ ms: performance.now() - t0, flash }); } });
          o.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
          // a stylesheet that loads changes no node: checked each frame too
          const frame = () => { if (check()) { o.disconnect(); resolve({ ms: performance.now() - t0, flash }); } else requestAnimationFrame(frame); };
          a.click();
          requestAnimationFrame(frame);
        })`).catch(() => null);
        const same = await cdp.eval<boolean>("window.__same === 1").catch(() => false);
        cdp.on("Network.responseReceived", null);
        if (i === 0) for (const c of css) navCss.add(c);
        if (nav !== null && same) {
          styled.push(nav.ms);
          if (nav.flash) flashes++;
        }
      }
      // the same navigation with the mouse, as a person clicks
      const pointer: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        await cdp.navigate("about:blank");
        await cdp.navigate(url);
        await cdp.eval("new Promise((r) => setTimeout(r, 1500))");
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
        const at = await cdp.eval<{ x: number; y: number }>(`(() => {
          window.__same = 1;
          addEventListener("click", () => (window.__click = performance.now()), true);
          const check = () => {
            const h = [...document.querySelectorAll("h1")].find((h) => h.textContent === ${JSON.stringify(POST_TITLE)});
            return h !== undefined && getComputedStyle(h).color === ${JSON.stringify(TITLE_COLOR)};
          };
          new MutationObserver(() => { if (!window.__shown && check()) window.__shown = performance.now(); }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
          const frame = () => (check() ? (window.__shown ??= performance.now()) : requestAnimationFrame(frame));
          requestAnimationFrame(frame);
          const r = document.querySelector('a[href="${POST}"]').getBoundingClientRect();
          return { x: r.x + 5, y: r.y + r.height / 2 };
        })()`);
        const mouse = (type: string) => cdp.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }) });
        await mouse("mouseMoved");
        await Bun.sleep(300);
        await mouse("mousePressed");
        await Bun.sleep(100);
        await mouse("mouseReleased");
        const t0 = performance.now();
        while (performance.now() - t0 < 10000) {
          const ms = await cdp.eval<number | null>("window.__same === 1 && window.__shown ? window.__shown - window.__click : null").catch(() => null);
          if (ms !== null) {
            pointer.push(ms);
            break;
          }
          await Bun.sleep(10);
        }
      }
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      let bytes = 0;
      for (const c of homeCss) bytes += Bun.gzipSync(await (await fetch(c.replace(`http://${ip}:`, "http://localhost:"))).arrayBuffer()).length;
      Object.assign(r, {
        cssFiles: homeCss.size,
        css: bytes + (r.inline ?? 0),
        fcp: median(fcp),
        lcp: median(lcp),
        navigate: median(styled),
        pointer: median(pointer),
        flashes,
        navCss: navCss.size,
        wrong,
      });
    } finally {
      try {
        process.kill(-server.pid, "SIGKILL");
      } catch {}
      await server.exited;
    }

    // development: the home's module saved with another color for the heading
    if (!SKIP_DEV) {
      const d = start(fw.dev(port, true), fw.dir);
      const devUrl = `http://${ip}:${port++}/`;
      const file = join(fw.dir, APPS[name]!.homeModule);
      const original = await Bun.file(file).text();
      try {
        const deadline = performance.now() + 120000;
        while (performance.now() < deadline && !(await fetch(devUrl).then((x) => x.text(), () => "")).includes(">Posts</h1>")) await Bun.sleep(100);
        await cdp.navigate(devUrl);
        await Bun.sleep(3000);
        const times: number[] = [];
        let reloads = 0;
        for (let i = 0; i < SAVES; i++) {
          const want = i % 2 === 0 ? HEADING_SAVED : HEADING_COLOR;
          await cdp.eval("window.__mark = 1");
          const t0 = performance.now();
          await Bun.write(file, i % 2 === 0 ? homeSaved() : original);
          let t: number | null = null;
          while (performance.now() - t0 < 30000) {
            const color = await cdp.eval<string>(`getComputedStyle(document.querySelector("h1")).color`).catch(() => "");
            if (color === want) {
              t = performance.now() - t0;
              break;
            }
            await Bun.sleep(5);
          }
          if (t !== null) times.push(t);
          if (!(await cdp.eval("window.__mark === 1").catch(() => false))) reloads++;
          await Bun.sleep(1000);
        }
        r.save = median(times);
        r.reloads = reloads;
      } finally {
        await Bun.write(file, original);
        await d.stop();
      }
    }
    console.error(`  ${name} done`);
  } catch (e) {
    console.error(`  ${name} failed: ${(e as Error).message}`);
  } finally {
    restore();
    restore = null;
  }
}
await browser.close();

const ms = (v: number | null | undefined) => (v == null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(0)} ms`);
const kb = (v: number | null | undefined) => (v == null ? "—" : `${(v / 1024).toFixed(1)} kB`);
const n = (v: number | null | undefined) => (v == null ? "—" : String(Math.round(v)));
const ROWS: [string, string, (v: number | null | undefined) => string][] = [
  ["cssFiles", "home: CSS files", n],
  ["css", "home: CSS (gzip, + inline)", kb],
  ["html", "home: HTML (gzip)", kb],
  ["fcp", "first contentful paint", ms],
  ["lcp", "largest contentful paint", ms],
  ["navigate", "navigation, title styled", ms],
  ["pointer", "  with the mouse: click →", ms],
  ["navCss", "navigation: CSS files", n],
  ["flashes", `title unstyled (of ${RUNS})`, n],
  ["wrong", `home unstyled (of ${RUNS})`, n],
  ["save", "dev: module saved → shown", ms],
  ["reloads", `dev: page reloaded (of ${SAVES})`, n],
];
console.log(`\nCSS modules · Bun ${Bun.version} · CPU ${THROTTLE}×, slow 4G · median of ${RUNS} loads\n`);
const W = 13;
console.log("".padEnd(30) + ONLY.map((x) => x.padStart(W)).join(""));
for (const [k, label, f] of ROWS) console.log(label.padEnd(30) + ONLY.map((x) => f(results[x]?.[k]).padStart(W)).join(""));
await Bun.write(join(import.meta.dir, "css.json"), JSON.stringify({ bun: Bun.version, throttle: THROTTLE, network: "slow 4G", runs: RUNS, results }, null, 2));
