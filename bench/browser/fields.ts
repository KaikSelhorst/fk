// Form fields, from real browsers: what is typed in a field tied to a signal, key by key, against the same field
// not tied to one (#767: "-" and a date half typed have no value yet); then what a form sends for the fields given
// no value, the page loaded and reached by a link, against the server's HTML (#769).
//
//   bun fields.ts                      # Chrome and Firefox (browsers.json)
//   bun fields.ts --browser firefox    # one of them: chromium, firefox, or edge
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { arg, drive } from "./drivers.ts";

const repo = join(import.meta.dir, "../..");
const browsers = arg("browser") ? [arg("browser")!] : ["chromium", "firefox"];

// a field's type, what it has at first, and what is typed over it (a date and a time: from their first part)
const TYPED: [type: string, value: string, keys: string][] = [
  ["number", "10", "-5"], ["number", "10", "-0.5"], ["number", "10", "1e3"], ["number", "10", "1.50"],
  ["date", "2026-01-15", "0322"], ["time", "10:20", "0322"], ["datetime-local", "2026-01-15T10:20", "0322"],
  ["email", "", "a@b.co, c@d.co"], ["text", "abc", "a, b"], ["range", "10", "5"],
];

const PAGES = {
  index: `export default () => <a href="/form">form</a>;`,
  typed: `
import { signal } from "fk";
const typed = ${JSON.stringify(TYPED)};
export default () => typed.map(([type, value], i) => {
  const text = signal(value), number = signal(+value);
  return (
    <p>
      <input id={"alone" + i} type={type as "text"} multiple={type === "email"} step="any" value={value} />
      <input id={"text" + i} type={type as "text"} multiple={type === "email"} step="any" value={text.value} onInput={(e) => (text.value = e.currentTarget.value)} />
      {type === "number" && <input id={"number" + i} type="number" step="any" value={number.value} onInput={(e) => (number.value = e.currentTarget.valueAsNumber)} />}
    </p>
  );
});`,
  form: `
const Check = (p: { name: string; type: "checkbox" | "radio"; value?: string }) => <input name={p.name} type={p.type} value={p.value} checked />;
const Pick = (p: { name: string; value?: string; multiple?: boolean; size?: number }) => (
  <select name={p.name} value={p.value} multiple={p.multiple} size={p.size}>{["S", "M"].map((o) => <option value={undefined}>{o}</option>)}</select>
);
const Written = (p: { name: string; value?: string; multiple?: boolean }) => (
  <select name={p.name} value={p.value} multiple={p.multiple}><option value="">Choose one</option><option selected>S</option><option>M</option><option selected={p.multiple}>L</option></select>
);
const Ask = (p: { name: string; value?: string }) => (
  <select name={p.name} value={p.value} required><option value="" disabled>Choose one</option><option>S</option></select>
);
export default () => (
  <form>
    <Check name="check" type="checkbox" /><Check name="radio" type="radio" />
    <Pick name="pick" /><Pick name="many" multiple /><Pick name="list" size={3} />
    <Written name="written" /><Written name="all" multiple /><Ask name="ask" />
    <select name="country">{["Brazil", "Chile"].map((c) => <option>{c}</option>)}<option value="other">Another</option></select>
    <progress value={undefined} />
  </form>
);`,
};

const top = mkdtempSync(join(repo, "test", ".fk-browser-fields-"));
process.on("exit", () => rmSync(top, { recursive: true, force: true }));
for (const dir of ["routes", "public"]) mkdirSync(join(top, dir));
writeFileSync(join(top, "public/favicon.ico"), "");
for (const [name, code] of Object.entries(PAGES)) writeFileSync(join(top, `routes/${name}.tsx`), code);
const built = Bun.spawnSync([process.execPath, join(repo, "bin/fk.ts"), "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
if (built.exitCode !== 0) throw new Error(`fk build:\n${built.stdout}${built.stderr}`);
const port = 3942;
const server = Bun.spawn([process.execPath, join(top, "dist/server.js")], { cwd: top, env: { ...process.env, PORT: String(port) }, stdout: "ignore", stderr: "inherit" });
process.on("exit", () => server.kill());
const base = `http://localhost:${port}`;
for (let i = 0; !(await fetch(base).then((r) => r.ok, () => false)); i++) {
  if (i > 100) throw new Error(`the server did not answer on ${base}`);
  await Bun.sleep(50);
}

const SENT = (doc: string) => `JSON.stringify([...new FormData(${doc}.querySelector("form"))]) + ", progress " + ${doc}.querySelector("progress").position + ", asks " + (${doc}.querySelector("[name=ask]").value === "")`;
let failed = false;
for (const b of browsers) {
  const d = await drive(b);
  console.log(`\n${d.name}`);
  const check = (name: string, got: unknown, want: unknown) => {
    const ok = got === want;
    if (!ok) failed = true;
    console.log(`  ${ok ? "✓" : "✗"} ${name}${ok ? "" : `\n      ${got}, not ${want}`}`);
  };

  await d.navigate(base + "/typed");
  await Bun.sleep(500);
  for (const [i, [type, , keys]] of TYPED.entries()) {
    const write = async (id: string) => {
      await d.eval(`(() => { const e = document.getElementById("${id}"); e.focus(); e.select(); return 0; })()`);
      await d.type(keys);
      return d.eval<string>(`(() => { const e = document.getElementById("${id}"); return e.value + (e.validity.badInput ? " (no ${type} yet)" : ""); })()`);
    };
    const alone = await write(`alone${i}`);
    check(`${type}, ${keys} typed`, await write(`text${i}`), alone);
    if (type === "number") check(`${type}, ${keys} typed, its number in the signal`, Number(await write(`number${i}`)), Number(alone));
  }

  await d.navigate(base + "/form");
  await Bun.sleep(500);
  const server = await d.eval<string>(`(async () => { const doc = document.implementation.createHTMLDocument(); doc.documentElement.innerHTML = await (await fetch("/form")).text(); return ${SENT("doc")}; })()`);
  check("no value given: what the form sends, loaded", await d.eval(SENT("document")), server);
  check("no value given: the option of \"\" is the one shown, a disabled one too", server.endsWith("asks true"), true);
  await d.navigate(base + "/");
  await Bun.sleep(300);
  await d.eval(`(document.querySelector("a").click(), 0)`);
  await Bun.sleep(500);
  check("no value given: what the form sends, by a link", await d.eval(SENT("document")), server);
  check("no error in the page", d.errors.join("; "), "");
  await d.close();
}
process.exit(failed ? 1 : 0);
