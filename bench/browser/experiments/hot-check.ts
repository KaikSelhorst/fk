// Hot components in the browser: a page served by fk dev, a component's file
// saved with new text; the component shows the new code, a signal of another
// module keeps its value, and the page does not reload. It reports the time
// from the save to the new text on the page.
// Usage: bun experiments/hot-check.ts [spa|ssr|routes]
import { join } from "node:path";
import { defaultBrowser, openBrowser } from "../cdp";

const mode = Bun.argv[2] ?? "spa";
const root = join(import.meta.dir, "../../../test/hot-app");
const args = mode === "spa" ? ["dev", "index.html"] : mode === "ssr" ? ["dev", "server.tsx"] : ["dev", "routes-root"];
const proc = Bun.spawn([process.execPath, join(import.meta.dir, "../../../bin/fk.ts"), ...args, "--port", "3995", "--host"], { cwd: root, stdout: "inherit", stderr: "inherit" });
await Bun.sleep(3000);
const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
const ip = (await Bun.$`hostname -I`.text()).trim().split(" ")[0];
await cdp.navigate(`http://${ip}:3995/`);
await Bun.sleep(1000);
const text = () => cdp.eval<string>(`document.querySelector("button")?.textContent ?? "(none)"`);
await cdp.eval(`window.mark = 1; document.querySelector("button").click(); document.querySelector("button").click()`);
console.log("before:", await text());
const file = join(root, "Counter.tsx");
const original = await Bun.file(file).text();
const t0 = performance.now();
await Bun.write(file, original.replace("version one", "version two"));
let t = 0;
for (let i = 0; i < 300; i++) {
  if ((await text().catch(() => "")).includes("version two")) {
    t = performance.now() - t0;
    break;
  }
  await Bun.sleep(10);
}
console.log("after: ", await text(), `| ${t ? t.toFixed(0) + " ms from the save" : "not updated"} | same page (no reload): ${await cdp.eval("window.mark === 1")}`);
await Bun.write(file, original);
await browser.close();
proc.kill();
