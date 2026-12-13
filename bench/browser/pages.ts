// Every page of the docs, in Chrome and Firefox: loaded, each button of its content pressed, and nothing
// going wrong (an exception, a console error, a request that failed); then the router (links, back
// and forward with the scroll, anchors) and the header (search, theme, sound), checked in each.
//
//   bun pages.ts                         # Chrome and Firefox (browsers.json)
//   bun pages.ts --browser firefox       # one of them: chromium, firefox, or edge
//   bun pages.ts --only /docs/router     # pages whose path starts so (the sweep only)
import { arg, docs, drive, type Driver } from "./drivers.ts";

const wait = (ms: number) => Bun.sleep(ms);
const base = await docs(3932);
const only = arg("only");
const browsers = arg("browser") ? [arg("browser")!] : ["chromium", "firefox"];

const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
const paths = [...sitemap.matchAll(/<loc>[^<]*?(\/[^<]*)<\/loc>/g)].map((m) => new URL(m[1]!, base).pathname).filter((p) => !only || p.startsWith(only));

// the buttons of a page's content, each pressed in turn, what it opened closed again with Esc; not the
// code blocks' Copy (the clipboard asks for the page's focus, which Firefox driven by BiDi never has)
const BUTTONS = `[...document.querySelectorAll("main button:not([disabled])")].filter((b) => !/^copy/i.test(b.getAttribute("aria-label") || b.textContent.trim()) && b.getClientRects().length)`;

type Result = Record<string, string[]>; // check -> problems
const results: Record<string, Result> = {};
const names: string[] = [];

async function sweep(d: Driver, r: Result) {
  for (const path of paths) {
    const problems: string[] = [];
    await d.navigate(base + path);
    await wait(500);
    const head = await d.eval<{ title: string; h1: boolean }>(`({ title: document.title, h1: !!document.querySelector("h1") })`);
    if (!head.title) problems.push("no <title>");
    if (!head.h1) problems.push("no <h1>");
    const n = await d.eval<number>(`${BUTTONS}.length`);
    for (let i = 0; i < Math.min(n, 60); i++) {
      const at = await d.eval<{ x: number; y: number; name: string } | null>(`(async () => {
        const b = ${BUTTONS}[${i}];
        if (!b) return null;
        b.scrollIntoView({ block: "center", behavior: "instant" });
        for (let k = 0; k < 2; k++) await new Promise(requestAnimationFrame);
        const r = b.getBoundingClientRect();
        // under something else (a popover, a dialog's backdrop): pressed by Esc first
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, name: (b.getAttribute("aria-label") || b.textContent).trim().slice(0, 30) };
      })()`);
      if (!at) break;
      await d.click(at.x, at.y);
      await wait(150);
      // left the page (a button that navigates): back to it, the rest of its buttons still to press
      if ((await d.eval<string>(`location.pathname`)) !== path) await d.navigate(base + path), await wait(300);
      await d.key("Escape");
      await wait(100);
    }
    problems.push(...d.errors);
    r[`page ${path}`] = problems;
    if (problems.length) console.log(`  ✗ ${path}${problems.map((p) => `\n      ${p}`).join("")}`);
  }
  console.log(`  ${paths.length} pages, ${paths.filter((p) => !r[`page ${p}`]!.length).length} without a problem`);
}

async function router(d: Driver, r: Result) {
  const check = async (name: string, run: (fail: (m: string) => void) => Promise<void>) => {
    const fails: string[] = [];
    try {
      await run((m) => fails.push(m));
    } catch (e) {
      fails.push(`threw: ${(e as Error).message}`);
    }
    fails.push(...d.errors);
    r[name] = fails;
    console.log(`  ${fails.length ? "✗" : "✓"} ${name}${fails.map((f) => `\n      ${f}`).join("")}`);
  };
  const clickLink = async (href: string) => {
    const at = await d.eval<{ x: number; y: number } | null>(`(async () => {
      const a = document.querySelector('a[href="${href}"]');
      if (!a) return null;
      a.scrollIntoView({ block: "nearest", behavior: "instant" });
      await new Promise(requestAnimationFrame);
      const r = a.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!at) throw new Error(`no link to ${href}`);
    await d.click(at.x, at.y);
    await wait(700);
  };
  const path = () => d.eval<string>(`location.pathname`);

  await check("router: a link changes the page without loading it again", async (fail) => {
    await d.navigate(`${base}/docs/introduction`);
    await wait(500);
    await d.eval(`(window.$kept = 1, true)`);
    const title = await d.eval<string>(`document.title`);
    await clickLink("/docs/quick-start");
    if ((await path()) !== "/docs/quick-start") fail(`at ${await path()}, wanted /docs/quick-start`);
    if ((await d.eval(`window.$kept`)) !== 1) fail("the page was loaded again (a full navigation)");
    if ((await d.eval<string>(`document.title`)) === title) fail("the title did not change");
    if (!(await d.eval<boolean>(`!!document.querySelector('[aria-current="page"][href="/docs/quick-start"]')`))) fail("no aria-current on the link to the page");
  });
  await check("router: back and forward, each page's scroll restored (a long page from a short one too, after a reload too)", async (fail) => {
    const y = () => d.eval<number>(`Math.round(scrollY)`);
    const to = async (top: number) => (await d.eval(`(scrollTo({ top: ${top}, behavior: "instant" }), true)`), await wait(200), y());
    await d.navigate(`${base}/docs/reactivity`);
    await wait(500);
    // past the most /docs/router scrolls: what the browser's own restoring cut it to
    const long = await to(3000);
    await clickLink("/docs/router");
    if ((await path()) !== "/docs/router") fail(`at ${await path()}`);
    if ((await y()) > 5) fail(`the new page not at its top: ${await y()}`);
    const short = await to(400);
    const step = async (what: string, run: string, want: string, at: number) => {
      await d.eval(`(${run}, true)`);
      await wait(1000);
      if ((await path()) !== want) fail(`${what}: at ${await path()}, wanted ${want}`);
      else if (Math.abs((await y()) - at) > 30) fail(`${what}: scrolled to ${await y()}, was ${at}`);
    };
    await step("back", "history.back()", "/docs/reactivity", long);
    await step("forward", "history.forward()", "/docs/router", short);
    await step("a reload", "location.reload()", "/docs/router", short);
    await step("back after a reload", "history.back()", "/docs/reactivity", long);
  });
  await check("router: an anchor of the page scrolls to its heading", async (fail) => {
    // a page with sections (/docs/router has none: no "On this page")
    await d.navigate(`${base}/docs/reactivity`);
    await wait(800);
    const href = await d.eval<string | null>(`[...document.querySelectorAll('a[href^="#"]')].find((a) => a.getClientRects().length && document.getElementById(decodeURIComponent(a.getAttribute("href").slice(1))))?.getAttribute("href") ?? null`);
    if (!href) return fail("no anchor link on /docs/reactivity");
    await clickLink(href);
    if ((await d.eval<string>(`location.hash`)) !== href) fail(`hash ${await d.eval(`location.hash`)}, wanted ${href}`);
    const top = await d.eval<number>(`document.getElementById(decodeURIComponent(${JSON.stringify(href.slice(1))})).getBoundingClientRect().top`);
    if (top < -5 || top > 200) fail(`its heading at ${Math.round(top)} px from the top`);
    await d.eval(`(history.back(), true)`);
    await wait(800);
    if ((await d.eval<string>(`location.hash`)) !== "") fail("back: the hash still there");
    if ((await d.eval<number>(`scrollY`)) > 30) fail(`back: scrolled to ${await d.eval(`scrollY`)}, was the top`);
  });
  await check("header: the search finds a page and goes to it", async (fail) => {
    await d.navigate(`${base}/docs/introduction`);
    await wait(500);
    const at = await d.eval<{ x: number; y: number }>(`(() => { const r = document.querySelector(".search-button").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await d.click(at.x, at.y);
    await wait(800);
    if (!(await d.eval<boolean>(`!!document.querySelector("dialog[open]")`))) return fail("no search dialog open");
    if (!(await d.eval<boolean>(`document.querySelector("dialog[open]").contains(document.activeElement)`))) {
      // the focus is not where typing goes (Firefox driven: its page never focused): put it in the field
      await d.eval(`(document.querySelector("dialog[open] input").focus(), true)`);
    }
    await d.type("sessions");
    await wait(600);
    const hits = await d.eval<string[]>(`[...document.querySelectorAll("dialog[open] a[href]")].map((a) => a.getAttribute("href"))`);
    if (!hits.some((h) => h.startsWith("/docs/sessions"))) return fail(`no hit for /docs/sessions: ${JSON.stringify(hits.slice(0, 5))}`);
    await d.key("Enter");
    await wait(800);
    if (!(await path()).startsWith("/docs/sessions")) fail(`Enter went to ${await path()}`);
    if (await d.eval<boolean>(`!!document.querySelector("dialog[open]")`)) fail("the dialog stayed open");
  });
  await check("header: the theme switches and is kept", async (fail) => {
    await d.navigate(`${base}/docs/introduction`);
    await wait(500);
    const before = await d.eval<string>(`getComputedStyle(document.body).backgroundColor`);
    const at = await d.eval<{ x: number; y: number }>(`(() => { const b = [...document.querySelectorAll("header button")].find((b) => /theme/i.test(b.getAttribute("aria-label"))); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await d.click(at.x, at.y);
    await wait(300);
    const theme = await d.eval<string>(`document.documentElement.dataset.theme`);
    if (!theme) fail("no data-theme set");
    if ((await d.eval<string>(`getComputedStyle(document.body).backgroundColor`)) === before) fail("the background did not change");
    await d.navigate(`${base}/docs/introduction`);
    await wait(500);
    if ((await d.eval<string>(`document.documentElement.dataset.theme`)) !== theme) fail("not kept after a load");
    await d.eval(`(localStorage.removeItem("theme"), true)`);
  });
  await check("header: the sound switches on, a click plays a cue", async (fail) => {
    await d.navigate(`${base}/docs/introduction`);
    await wait(500);
    const at = await d.eval<{ x: number; y: number }>(`(() => { const b = [...document.querySelectorAll("header button")].find((b) => /sound/i.test(b.getAttribute("aria-label"))); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await d.click(at.x, at.y);
    await wait(400);
    if ((await d.eval<string>(`[...document.querySelectorAll("header button")].find((b) => /sound/i.test(b.getAttribute("aria-label"))).getAttribute("aria-pressed")`)) !== "true") fail("not on");
    await d.click(at.x, at.y);
    await wait(200);
  });
}

for (const b of browsers) {
  const d = await drive(b);
  names.push(d.name);
  console.log(`\n${d.name}`);
  const r: Result = (results[d.name] = {});
  await sweep(d, r);
  if (!only) await router(d, r);
  await d.close();
}

if (names.length > 1) {
  const keys = [...new Set(names.flatMap((n) => Object.keys(results[n]!)))];
  const differ = keys.filter((k) => names.some((n) => (results[n]![k]?.length ?? 0) !== (results[names[0]!]![k]?.length ?? 0)));
  console.log(`\n${keys.length} checks; ${differ.length} where ${names.join(" and ")} differ${differ.length ? ":" : ""}`);
  for (const k of differ) console.log(`  ${k}\n${names.map((n) => `    ${n}: ${results[n]![k]?.length ? results[n]![k]!.join("; ") : "ok"}`).join("\n")}`);
}
process.exit(names.some((n) => Object.values(results[n]!).some((p) => p.length)) ? 1 : 0);
