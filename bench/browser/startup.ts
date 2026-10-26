// Startup cost: what a user waits for when the page opens. For each framework,
// loads its page in a fresh tab and reads the browser's own timings:
//   - first paint (first-contentful-paint, from navigation start)
//   - script time spent during the load (parse + compile + run the bundle and
//     render the initial app), from the DevTools Performance domain
// Usage: bun startup.ts [--runs 15] [--throttle 4] [--only fk,solid]
import { join } from "node:path";
import { FRAMEWORKS } from "./build";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "15"));
const THROTTLE = Number(opt("throttle", "4"));
const ONLY = opt("only", "").split(",").filter(Boolean);
const frameworks = FRAMEWORKS.filter((f) => !ONLY.length || ONLY.includes(f));

const server = serveDir(join(import.meta.dir, "dist"));
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Performance.enable", { timeDomain: "threadTicks" });
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
// no cache: every load parses and compiles the bundle again
await cdp.send("Network.enable");
await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const metric = async (name: string) =>
  ((await cdp.send("Performance.getMetrics")).metrics as { name: string; value: number }[]).find((m) => m.name === name)!.value;

console.log(`CPU ${THROTTLE}x · median of ${RUNS} cold loads\n`);
console.log("".padEnd(10) + "first paint".padStart(14) + "script".padStart(12) + "bundle gzip".padStart(14));
const sizes = await Bun.file(join(import.meta.dir, "dist/sizes.json")).json();
const out: Record<string, { fcp: number; script: number }> = {};
for (const fw of frameworks) {
  const fcp: number[] = [];
  const script: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    // settle on a blank page first, so its load event cannot be mistaken for the app's
    const blank = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: "about:blank" });
    await blank;
    const before = await metric("ScriptDuration");
    const loaded = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/${fw}/` });
    await loaded;
    // wait until the app has rendered and painted
    const paint = await cdp.eval<number>(`new Promise((resolve) => {
      const done = () => {
        const p = performance.getEntriesByName("first-contentful-paint")[0];
        p && document.querySelector("#run") ? resolve(p.startTime) : requestAnimationFrame(done);
      };
      done();
    })`);
    fcp.push(paint);
    script.push(((await metric("ScriptDuration")) - before) * 1000);
  }
  out[fw] = { fcp: median(fcp), script: median(script) };
  console.log(fw.padEnd(10) + `${out[fw].fcp.toFixed(1)} ms`.padStart(14) + `${out[fw].script.toFixed(1)} ms`.padStart(12) + `${(sizes[fw].gzip / 1024).toFixed(1)} kB`.padStart(14));
}
await Bun.write(join(import.meta.dir, "startup.json"), JSON.stringify({ throttle: THROTTLE, runs: RUNS, results: out, sizes }, null, 2));

await browser.close();
server.stop(true);
process.exit(0);
