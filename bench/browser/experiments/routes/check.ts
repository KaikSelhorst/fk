// File-based routing in the browser (test/routes-app with fk dev): the page
// hydrates, a link to a post fetches that route's data and code (no page
// load), the page it leaves stays until they are there, back and forward
// work, and no error is thrown. Usage: bun experiments/routes/check.ts
import { join } from "node:path";
import { defaultBrowser, openBrowser } from "../../cdp";

const app = join(import.meta.dir, "../../../../test/routes-app");
const proc = Bun.spawn([process.execPath, join(import.meta.dir, "../../../../bin/fk.ts"), "dev", "--port", "3982", "--host"], { cwd: app, stdout: "ignore", stderr: "inherit" });
await Bun.sleep(3000);
const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
const ip = (await Bun.$`hostname -I`.text()).trim().split(" ")[0];
const base = `http://${ip}:3982`;
await cdp.navigate(`${base}/`);
await Bun.sleep(800);
const state = () => cdp.eval<string>(`document.title + " | " + location.pathname + " | " + document.querySelector("h1")?.textContent + " | errors " + (window.errors ?? []).length`);
await cdp.eval(`window.asked = []; const f = window.fetch; window.fetch = (u, o) => (asked.push(u + " #" + (o?.headers?.["x-fk-data"] ?? "")), f(u, o));`);
await cdp.eval(`window.errors = []; addEventListener("error", (e) => errors.push(e.message)); addEventListener("unhandledrejection", (e) => errors.push(String(e.reason))); window.mark = 1`);
console.log("loaded:      ", await state());
const during = await cdp.eval<string>(`(document.querySelector("ul a").click(), document.querySelector("h1")?.textContent)`);
console.log("right after the click, still showing:", during);
await Bun.sleep(400);
console.log("after:       ", await state(), "| same page (no reload):", await cdp.eval(`window.mark === 1`));
await cdp.eval(`document.querySelector('a[href="/about"]').click()`);
await Bun.sleep(300);
console.log("about:       ", await state());
await cdp.eval(`history.back()`);
await Bun.sleep(400);
console.log("back:        ", await state());
await cdp.eval(`history.back()`);
await Bun.sleep(400);
console.log("back again:  ", await state(), "| same page:", await cdp.eval(`window.mark === 1`));
console.log("data requests made by navigating (path #route):", await cdp.eval(`asked.join(", ")`));
await browser.close();
proc.kill();
