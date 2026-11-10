// Streams a page with two slow Suspense boundaries to the browser and checks
// what it sees: the fallbacks first, then the contents put in their place by
// the stream's script, then the page hydrated (a click updates it), with no
// template, script or marker of the stream left. Usage: bun experiments/stream/check.ts
import { join } from "node:path";
import { fk } from "../../../../src/plugin";
import { defaultBrowser, openBrowser } from "../../cdp";

const out = join(import.meta.dir, "../../dist-stream");
const server = await Bun.build({ entrypoints: [join(import.meta.dir, "server.tsx")], outdir: join(out, "server"), target: "bun", plugins: [fk({ ssr: true })] });
const client = await Bun.build({ entrypoints: [join(import.meta.dir, "client.tsx")], outdir: join(out, "client"), target: "browser", plugins: [fk()] });
if (!server.success || !client.success) throw new AggregateError([...server.logs, ...client.logs]);
const { stream } = await import(join(out, "server", "server.js"));
const http = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    if (new URL(req.url).pathname === "/client.js") return new Response(Bun.file(join(out, "client", "client.js")), { headers: { "content-type": "text/javascript" } });
    return new Response(stream(), { headers: { "content-type": "text/html" } });
  },
});
const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
const html = () => cdp.eval<string>(`document.getElementById("app")?.innerHTML.replace(/<!--[^>]*-->/g, "") ?? ""`);
await cdp.send("Page.enable");
cdp.send("Page.navigate", { url: `http://127.0.0.1:${http.port}/` });
const seen: string[] = [];
for (let i = 0; i < 80; i++) {
  await Bun.sleep(10);
  const h = await html().catch(() => "");
  if (h !== seen[seen.length - 1]) seen.push(h);
  if (await cdp.eval(`window.hydrated === true`).catch(() => false)) break;
}
console.log("states the page went through:\n" + seen.map((s) => "  " + s.replace(/<script[\s\S]*?<\/script>/g, "<script>").slice(0, 200)).join("\n"));
await cdp.eval(`document.querySelector("button").click()`);
const final = await cdp.eval<string>(`document.getElementById("app").innerHTML`);
console.log("after a click:", final.replace(/<!--[^>]*-->/g, ""));
const left = await cdp.eval<string[]>(`[...document.querySelectorAll("#app template, #app script")].map((n) => n.outerHTML.slice(0, 60))`);
console.log("templates or scripts left:", left.length === 0 ? "none" : left);
await browser.close();
http.stop();
