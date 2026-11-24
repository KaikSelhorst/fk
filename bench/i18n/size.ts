// What a page sends the browser for its translations: fk (fk/i18n), Paraglide
// (compiled message functions) and use-intl (next-intl's core, in the browser),
// each against the same page with its texts written by hand. Two locales of
// 500 messages; the page shows three in Portuguese (a parameter, a plural, one
// of the 500). gzip of the minified JavaScript the page loads; for fk, the
// scripts the built page announces and loads, from its own server.
// Usage: bun bench/i18n/size.ts
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIR = import.meta.dir;
const OUT = join(DIR, "out");
const FK = join(DIR, "../..");
const N = 498;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const write = (f: string, text: string) => {
  mkdirSync(join(f, ".."), { recursive: true });
  writeFileSync(f, text);
};
const gzip = (code: string | Uint8Array) => Bun.gzipSync(typeof code === "string" ? new TextEncoder().encode(code) : code).length;
const words = { en: { hello: "Hello", one: "1 item", other: "items", m: "Message" }, pt: { hello: "Olá", one: "1 item", other: "itens", m: "Mensagem" } } as const;
const sentence = (w: string, i: number, x: string) => `${w} number ${i} about ${x}, a sentence of an ordinary length for an interface`;

/** One bundle (minified, for the browser): its gzip size. */
async function bundle(entry: string, extra: Partial<Parameters<typeof Bun.build>[0]> = {}): Promise<number> {
  const r = await Bun.build({ entrypoints: [entry], target: "browser", minify: true, define: { "process.env.NODE_ENV": '"production"' }, ...extra });
  if (!r.success) throw new AggregateError(r.logs, `${entry} did not build`);
  let total = 0;
  for (const o of r.outputs) if (o.path.endsWith(".js")) total += gzip(new Uint8Array(await o.arrayBuffer()));
  return total;
}

// ------------------------------------------------------------------ Paraglide
for (const l of ["en", "pt"] as const) {
  const w = words[l];
  const msgs: Record<string, unknown> = {
    $schema: "https://inlang.com/schema/inlang-message-format",
    hello: `${w.hello}, {name}`,
    items: [{ declarations: ["input count", "local countPlural = count: plural"], selectors: ["countPlural"], match: { "countPlural=one": w.one, "countPlural=*": `{count} ${w.other}` } }],
  };
  for (let i = 0; i < N; i++) msgs[`m${i}`] = sentence(w.m, i, "{x}");
  write(join(OUT, "paraglide/messages", `${l}.json`), JSON.stringify(msgs));
}
write(
  join(OUT, "paraglide/project.inlang/settings.json"),
  JSON.stringify({
    $schema: "https://inlang.com/schema/project-settings",
    baseLocale: "en",
    locales: ["en", "pt"],
    modules: ["https://cdn.jsdelivr.net/npm/@inlang/plugin-message-format@4.5.0/dist/index.js"],
    "plugin.inlang.messageFormat": { pathPattern: "./messages/{locale}.json" },
  }),
);
const { compile } = await import("@inlang/paraglide-js");
await compile({ project: join(OUT, "paraglide/project.inlang"), outdir: join(OUT, "paraglide/src") });
write(join(OUT, "paraglide/page.js"), `import { m } from "./src/messages.js";\nimport { setLocale } from "./src/runtime.js";\nsetLocale("pt", { reload: false });\ndocument.body.textContent = m.hello({ name: "Ada" }) + m.items({ count: 2 }) + m.m0({ x: "y" });\n`);
write(
  join(OUT, "paraglide/hand.js"),
  `const pr = new Intl.PluralRules("pt");\nconst hello = (name) => \`Olá, \${name}\`, items = (n) => (pr.select(n) === "one" ? "1 item" : \`\${n} itens\`), m0 = (x) => \`${sentence("Mensagem", 0, "${x}")}\`;\ndocument.body.textContent = hello("Ada") + items(2) + m0("y");\n`,
);
const paraglide = (await bundle(join(OUT, "paraglide/page.js"))) - (await bundle(join(OUT, "paraglide/hand.js")));

// ------------------------------------------------------------------ use-intl (next-intl's core)
for (const l of ["en", "pt"] as const) {
  const w = words[l];
  const msgs: Record<string, string> = { hello: `${w.hello}, {name}`, items: `{count, plural, one {${w.one}} other {# ${w.other}}}` };
  for (let i = 0; i < N; i++) msgs[`m${i}`] = sentence(w.m, i, "{x}");
  write(join(OUT, "use-intl", `${l}.json`), JSON.stringify(msgs));
}
// the locale's messages passed to the client's provider, as next-intl's setup does
write(
  join(OUT, "use-intl/page.tsx"),
  `/** @jsxImportSource react */\nimport { createRoot } from "react-dom/client";\nimport { IntlProvider, useTranslations } from "use-intl";\nimport messages from "./pt.json";\nconst P = () => { const t = useTranslations(); return <p>{t("hello", { name: "Ada" })}{t("items", { count: 2 })}{t("m0", { x: "y" })}</p>; };\ncreateRoot(document.body).render(<IntlProvider locale="pt" messages={messages}><P /></IntlProvider>);\n`,
);
write(
  join(OUT, "use-intl/hand.tsx"),
  `/** @jsxImportSource react */\nimport { createRoot } from "react-dom/client";\nconst pr = new Intl.PluralRules("pt");\nconst P = () => <p>{\`Olá, Ada\`}{pr.select(2) === "one" ? "1 item" : \`2 itens\`}{\`${sentence("Mensagem", 0, "y")}\`}</p>;\ncreateRoot(document.body).render(<P />);\n`,
);
const useIntl = (await bundle(join(OUT, "use-intl/page.tsx"))) - (await bundle(join(OUT, "use-intl/hand.tsx")));

// ------------------------------------------------------------------ fk
const fkApp = (dir: string, i18n: boolean) => {
  if (i18n) {
    write(join(dir, "routes/i18n.ts"), `import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"] });\n`);
    for (const l of ["en", "pt"] as const) {
      const w = words[l];
      const lines = [
        `import { plural } from "fk/i18n";`,
        `export const hello = (name: string) => \`${w.hello}, \${name}\`;`,
        `export const items = (n: number) => plural(n, { one: "${w.one}", other: \`\${n} ${w.other}\` });`,
      ];
      for (let i = 0; i < N; i++) lines.push(`export const m${i} = (x: string) => \`${sentence(w.m, i, "${x}")}\`;`);
      write(join(dir, "messages", `${l}.ts`), lines.join("\n") + "\n");
    }
    write(join(dir, "routes/index.tsx"), `import { messages } from "fk/i18n";\nexport default () => { const t = messages(); return <p>{t.hello("Ada")}{t.items(2)}{t.m0("y")}</p>; };\n`);
  } else
    write(
      join(dir, "routes/index.tsx"),
      `const pr = new Intl.PluralRules("pt");\nconst t = { hello: (name: string) => \`Olá, \${name}\`, items: (n: number) => (pr.select(n) === "one" ? "1 item" : \`\${n} itens\`), m0: (x: string) => \`${sentence("Mensagem", 0, "${x}")}\` };\nexport default () => <p>{t.hello("Ada")}{t.items(2)}{t.m0("y")}</p>;\n`,
    );
};
/** The scripts a built page loads (its entry and those its head announces), gzip, as its server sends them. */
async function fkPage(dir: string, path: string): Promise<number> {
  const b = Bun.spawnSync([process.execPath, join(FK, "bin/fk.ts"), "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  if (b.exitCode !== 0) throw new Error(b.stderr.toString());
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = s.port;
  s.stop(true);
  const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" }, stdout: "ignore", stderr: "inherit" });
  try {
    let html = "";
    for (let i = 0; i < 100 && html === ""; i++) {
      html = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { accept: "text/html" } }).then((r) => r.text(), () => "");
      if (html === "") await Bun.sleep(50);
    }
    const files = new Set([...html.matchAll(/(?:href|src)="\/([^"]+\.js)"/g)].map((m) => m[1]!));
    // a page that never answered, or loads nothing, is no measure
    if (files.size === 0) throw new Error(`${dir}${path}: no script found in the page (${html.slice(0, 120) || "no answer"})`);
    let total = 0;
    for (const f of files) total += gzip(readFileSync(join(dir, "dist/client", f)));
    return total;
  } finally {
    proc.kill();
    await proc.exited;
  }
}
// (inside fk's repository: "fk" resolves to its sources)
const FKOUT = join(FK, "test/.fk-bench-i18n");
rmSync(FKOUT, { recursive: true, force: true });
fkApp(join(FKOUT, "i18n"), true);
fkApp(join(FKOUT, "hand"), false);
let fk: number;
try {
  fk = (await fkPage(join(FKOUT, "i18n"), "/pt")) - (await fkPage(join(FKOUT, "hand"), "/"));
} finally {
  rmSync(FKOUT, { recursive: true, force: true });
}

console.log(`\nTranslations a page sends · 2 locales × 500 messages, the page showing 3 (a parameter, a plural, one of the 500) in Portuguese\n`);
console.log("gzip of the minified JavaScript, against the same page with its texts written by hand\n");
for (const [name, bytes] of [
  ["fk (fk/i18n)", fk],
  ["Paraglide 3", paraglide],
  ["use-intl 4 (next-intl)", useIntl],
] as const)
  console.log(`  ${name.padEnd(24)} ${bytes.toLocaleString("en").padStart(7)} B`);
await Bun.write(join(DIR, "size.json"), JSON.stringify({ messages: N + 2, fk, paraglide, useIntl }, null, 2));
process.exit(0);
