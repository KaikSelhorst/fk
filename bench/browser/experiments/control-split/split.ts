// Where an operation's wall time goes, per framework: the synchronous call,
// the microtasks after it, and the wait until the result is in the DOM. Uses
// the apps control.ts built (run it first).
// Usage: bun experiments/control-split/split.ts [--ops dynamicSwitch] [--only fk,solid] [--throttle 4] [--after portal]
//   --after portal: lazyMount right after a portal mount and unmount, as in control.ts
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "../../cdp";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const OPS = opt("ops", "dynamicSwitch,lazyMount").split(",");
const ONLY = opt("only", "fk,solid").split(",");
const server = serveDir(join(import.meta.dir, "../../dist-control"));
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(opt("throttle", "4")) });
const before: Record<string, string> = { dynamicSwitch: "dynamicMount", lazyMount: "lazyUnmount", switchChange: "switchMount" };
for (const fw of ONLY) {
  await cdp.navigate(`http://127.0.0.1:${server.port}/${fw}/`);
  await cdp.eval(`new Promise((r) => { const wait = () => (window.app ? r() : setTimeout(wait, 5)); wait(); })`);
  for (const op of OPS) {
    const out = await cdp.eval<number[][]>(`(async () => {
      const task = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
      const frame = () => new Promise((r) => requestAnimationFrame(() => task().then(r)));
      const rows = [];
      for (let i = 0; i < 15; i++) {
        app.dynamicUnmount(); app.switchUnmount?.(); app.lazyUnmount(); await frame();
        app[${JSON.stringify(before[op] ?? "dynamicMount")}](); await frame();
        if (${JSON.stringify(op)} === "lazyMount") { app.lazyUnmount(); await frame(); if (${JSON.stringify(opt("after", ""))}) { app[${JSON.stringify(opt("after", "") + "Mount")}](); await frame(); app[${JSON.stringify(opt("after", "") + "Unmount")}](); await frame(); } }
        const t0 = performance.now();
        app[${JSON.stringify(op)}]();
        const t1 = performance.now();
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
        const t2 = performance.now();
        let tasks = 0;
        // lazy: the module arrives on the next task, as in control.ts
        while (${JSON.stringify(op)} === "lazyMount" ? !document.querySelector("#main .l") || document.querySelector(".loading") : false) { await task(); respond(); tasks++; }
        const t3 = performance.now();
        rows.push([t1 - t0, t2 - t1, t3 - t2, tasks]);
      }
      return rows;
    })()`);
    const med = (k: number) => [...out.map((r) => r[k]!)].sort((a, b) => a - b)[out.length >> 1]!.toFixed(2);
    console.log(`${fw.padEnd(6)} ${op.padEnd(14)} sync ${med(0)} · microtasks ${med(1)} · until done ${med(2)} (${med(3)} tasks)`);
  }
}
await browser.close();
server.stop();
