// fk dev's terminal, from real browsers (#137): a page of a new app opened in Chrome and Firefox,
// what it logs, warns and throws checked in fk dev's terminal, each at the app's file and line (the
// dev bundle's stack mapped back; Firefox's stacks are written `fn@url:line:col`); then the
// assistant tools' `page`, asked of the open tab: its route, its load's data, its signal by name.
//
//   bun dev-terminal.ts                      # Chrome and Firefox (browsers.json)
//   bun dev-terminal.ts --browser firefox    # one of them: chromium, firefox, or edge
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { arg, drive } from "./drivers.ts";

const repo = join(import.meta.dir, "../..");
const browsers = arg("browser") ? [arg("browser")!] : ["chromium", "firefox"];

// the app: each line the terminal should name, by what it holds
const PAGE = [
  'import { onMount, signal } from "fk";',
  "",
  "export const load = () => ({ n: 1 });",
  "",
  "export default () => {",
  "  const count = signal(0);",
  "  onMount(() => {",
  '    console.log("RELAY_LOG", { a: 1 });',
  '    console.warn("RELAY_WARN");',
  "    setTimeout(() => {",
  '      throw new Error("RELAY_TIMER");',
  "    }, 50);",
  '    Promise.reject(new Error("RELAY_REJECTION"));',
  "  });",
  "  return (",
  '    <button id="b" onClick={() => { count.value++; throw new Error("RELAY_CLICK"); }}>',
  "      {count.value}",
  "    </button>",
  "  );",
  "};",
  "",
].join("\n");
const lineOf = (text: string) => PAGE.split("\n").findIndex((l) => l.includes(text)) + 1;

const top = mkdtempSync(join(repo, "test", ".fk-browser-terminal-"));
mkdirSync(join(top, "routes"));
writeFileSync(join(top, "routes/index.tsx"), PAGE);
const port = 3941;
const dev = Bun.spawn([process.execPath, join(repo, "bin/fk.ts"), "dev", "--port", String(port)], { cwd: top, stdout: "pipe", stderr: "pipe" });
let out = "";
for (const s of [dev.stdout, dev.stderr])
  void (async () => {
    for await (const c of s) out += new TextDecoder().decode(c);
  })();
const cleanup = () => {
  dev.kill();
  rmSync(top, { recursive: true, force: true });
};
process.on("exit", cleanup);
const base = `http://localhost:${port}`;
for (let i = 0; !(await fetch(base).then((r) => r.ok, () => false)); i++) {
  if (i > 150) throw new Error(`fk dev did not answer on ${base}:\n${out}`);
  await Bun.sleep(200);
}

const terminal = () => out.replace(/\x1b\[[0-9;]*m/g, "");
const until = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await Bun.sleep(100);
  return f();
};

let failed = false;
for (const b of browsers) {
  const d = await drive(b);
  console.log(`\n${d.name}`);
  const from = terminal().length;
  const now = () => terminal().slice(from);
  await d.navigate(base + "/");
  await Bun.sleep(800);
  // (the button pressed from the page: Bun's overlay for the errors before covers it, a click would land on that)
  await d.eval(`document.getElementById("b").click(), 1`);
  const checks: [string, RegExp][] = [
    ["console.log", /\[browser\] RELAY_LOG \{"a":1\}/],
    ["console.warn, at its line", new RegExp(`\\[browser\\] warn RELAY_WARN\\n  at routes/index\\.tsx:${lineOf("RELAY_WARN")}:\\d+`)],
    ["an error thrown in a timer, at its line", new RegExp(`✖ Browser error · /\\n  RELAY_TIMER\\n  routes/index\\.tsx:${lineOf("RELAY_TIMER")}:`)],
    ["a promise rejected, at its line", new RegExp(`✖ Browser error \\(a promise rejected, not handled\\) · /\\n  RELAY_REJECTION\\n  routes/index\\.tsx:${lineOf("RELAY_REJECTION")}:`)],
    ["an error thrown in a click handler, at its line", new RegExp(`✖ Browser error · /\\n  RELAY_CLICK\\n  routes/index\\.tsx:${lineOf("RELAY_CLICK")}:`)],
    ["Bun's client connecting: not written", /^(?![\s\S]*\[browser\] info \[Bun\])/],
  ];
  await until(() => checks.every(([, re]) => re.test(now())));
  for (const [name, re] of checks) {
    const ok = re.test(now());
    if (!ok) failed = true;
    console.log(`  ${ok ? "✓" : "✗"} ${name}`);
  }
  // the assistant tools' page, asked of this tab: its route and load's data, its signal by name (the click made it 1)
  const pages = (await (await fetch(`${base}/__fk/dev/page`)).json()) as { url: string; routes: { route: string; data: unknown }[]; signals: { name: string; at: string; values: unknown[] }[] }[];
  const page = Array.isArray(pages) ? pages.find((p) => p.url === "/") : undefined;
  const pageChecks: [string, boolean][] = [
    ["the page tool: this tab's URL", page !== undefined],
    ["the page tool: its route and load's data", JSON.stringify(page?.routes) === JSON.stringify([{ route: "/", kind: "page", params: {}, data: { n: 1 } }])],
    ["the page tool: its signal by name, file and line, its value", JSON.stringify(page?.signals) === JSON.stringify([{ name: "count", at: `routes/index.tsx:${lineOf("const count")}`, count: 1, values: [1] }])],
  ];
  for (const [name, ok] of pageChecks) {
    if (!ok) failed = true;
    console.log(`  ${ok ? "✓" : "✗"} ${name}`);
  }
  if (pageChecks.some(([, ok]) => !ok)) console.log(`  the page tool answered: ${JSON.stringify(pages)}`);
  await d.close();
}
if (failed) console.log(`\nfk dev's terminal:\n${terminal()}`);
cleanup();
process.exit(failed ? 1 : 0);
