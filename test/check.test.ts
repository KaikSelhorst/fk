// fk check's own parts (src/cli/problems.ts): other frameworks' habits found in a module, a build's
// messages placed at the app's file and line, the list sorted and written. The command run as a
// process: cli-check.test.ts.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { formatProblems, fromBuild, habits, sorted } from "../src/cli/problems";

const at = (code: string, file = "routes/a.tsx") => habits(code, file).map((p) => `${p.line}:${p.column} ${p.level} ${p.message}`);

describe("fk check: other frameworks' habits", () => {
  test("publish() given a path with a value in it is an error, with the key and its parameters; another publish, a key, are not (#530)", () => {
    const said = (code: string) => at('import { publish, publish as send } from "fk/routes";\n' + code, "routes/chat/say.ts").map((l) => l.split(" ").slice(0, 2).join(" "));
    expect(said("await publish(`/chat/${params.room}/socket`, \"chat\", text);")).toEqual(["2:7 error"]);
    expect(said("publish(\n  `/chat/${room}/socket` as any, \"chat\", text);")).toEqual(["2:1 error"]);
    expect(said('publish("/chat/" + room + "/socket", "chat", text);\nsend(`/chat/${a}/${b}`, "chat", text);')).toEqual(["2:1 error", "3:1 error"]);
    expect(said('publish("/chat/[room]/socket", { params: { room } }, "chat", `${user}: ${text}`);\npublish(`/live/socket`, `a${b}`, "x");\nws.publish(`t${x}`, "hi");\n// publish(`/chat/${room}/socket`)')).toEqual([]);
    expect(at("const publish = (a: string) => a;\npublish(`t${x}`);", "a.ts")).toEqual([]);
    expect(habits('import { publish } from "fk/routes";\npublish(`/chat/${room}/socket`, "chat", text);', "a.ts")[0]!.fix).toContain('publish("/chat/[room]/socket", { params: { room } }, topic, message)');
  });

  test("an import from React, Next.js, Solid: an error at the module's name, the fix of the first name fk knows", () => {
    const p = habits('import { useState, useEffect } from "react";\nimport Link from "next/link";\nimport { createSignal } from "solid-js";\n', "routes/a.tsx");
    expect(p.map((x) => [x.line, x.column, x.message])).toEqual([
      [1, 37, 'an import from "react": React is not part of an fk app (useState, useEffect)'],
      [2, 18, 'an import from "next/link": Next.js is not part of an fk app (Link)'],
      [3, 30, 'an import from "solid-js": Solid is not part of an fk app (createSignal)'],
    ]);
    expect(p[0]!.fix).toContain("signal(0)");
    expect(p[0]!.docs).toBe("https://fk.selhorst.dev/docs/ai/mistakes#state");
    expect(p[1]!.fix).toContain('<a href="/about">');
    // a type only: nothing runs (and a namespace's name, not "as")
    expect(at('import type { ReactNode } from "react";\n')).toEqual([]);
    expect(habits('import * as R from "react";\n', "a.ts")[0]!.message).toContain("(R)");
  });

  test("a hook's name: a method or a parameter of the app's is its own; a call with type arguments, a re-export, a bare import, import() and require() are seen (#243)", () => {
    expect(at("export const store = { useState() { return 1; } };\n")).toEqual([]);
    expect(at("class A { useEffect(fn: () => void): void { fn(); } }\n")).toEqual([]);
    expect(at("function wrap(useState) { return useState(); }\nconst f = (useEffect) => useEffect();\n")).toEqual([]);
    expect(at('import { type FC } from "react";\n')).toEqual([]);
    expect(at("const [n] = useState<number>(0);\n", "routes/b.tsx")).toEqual(["1:13 error useState() is not fk's, and nothing in this file declares it"]);
    expect(at('export { useState } from "react";\n')).toEqual(['1:26 error an import from "react": React is not part of an fk app (useState)']);
    expect(at('import "react";\nconst R = require("react");\nconst L = import("react");\n').map((p) => p.slice(0, 32))).toEqual([
      '1:8 error an import from "react"',
      '2:19 error an import from "react',
      '3:18 error an import from "react',
    ]);
  });

  test("fk/internal: an error; a name fk does not have, imported from fk: said as that", () => {
    expect(at('import { $c } from "fk/internal";\n')).toEqual(['1:20 error an import from "fk/internal": what compiled code imports, changed without notice']);
    expect(at('import { signal, useState } from "fk";\nconst [a] = useState(0);\n')).toEqual(['1:34 error fk has no useState (imported from "fk")']);
    expect(at('import { signal, For } from "fk";\nimport { navigate } from "fk/router";\n')).toEqual([]);
  });

  test('"use client", "use server", "use cache": at a module\'s or a function\'s start, not in a string or a comment', () => {
    const p = habits('// a comment\n"use client";\nexport async function save() {\n  "use server";\n  return 1;\n}\nconst s = "use cache";\nlog("use server");\n// "use cache"\n', "routes/a.tsx");
    expect(p.map((x) => `${x.line} ${x.level} ${x.message.slice(0, 17)}`)).toEqual(['2 warning "use client" does', '4 error "use server" does']);
    expect(at("'use cache';\n")).toEqual(["1:1 warning \"use cache\" does nothing in fk: nothing is cached unless asked"]);
    expect(at('"use strict";\n')).toEqual([]);
  });

  test("a hook called or a component written that nothing declares: once each; the app's own of that name, or in a string or comment, is not", () => {
    const code = 'export default () => {\n  const [n, setN] = useState(0);\n  useState(1);\n  const s = "useEffect(";\n  // <Show>\n  return <Show when={n}><p>{s}</p></Show>;\n};\n';
    expect(at(code)).toEqual(["2:21 error useState() is not fk's, and nothing in this file declares it", "6:10 error <Show> is not fk's, and nothing in this file declares it"]);
    // the app's own: declared, imported from its files, destructured
    expect(at('import { Show } from "../lib/show";\nconst useState = (n: number) => n;\nfunction useEffect() {}\nconst { useRef } = hooks;\nuseState(1); useEffect(); useRef();\nexport default () => <Show />;\n')).toEqual([]);
    // a method of the same name is not the hook; a .ts module has no JSX (`<Show>` there is a comparison or a cast)
    expect(at("store.useState(1);\nconst a = b<Show>(c);\n", "lib/a.ts")).toEqual([]);
  });

  test("a module that does not parse: nothing (the build says what is wrong)", () => {
    expect(() => habits("export default () => <p>{</p>;\n", "routes/a.tsx")).not.toThrow();
  });
});

describe("fk check: the build's messages", () => {
  const dir = mkdtempSync(join(tmpdir(), "fk-check-"));
  writeFileSync(join(dir, "a.tsx"), 'import { x } from "./missing";\nexport default () => <p className="a">{x}</p>;\n');

  test("fk's own error: its file and line from its text, the prefixes off", () => {
    expect(fromBuild({ message: `${dir}/a.tsx: fk: <p className>: use class instead of className (line 2)`, position: { file: `${dir}/a.tsx`, line: 0, column: 0 } }, dir)).toEqual({
      level: "error",
      message: "<p className>: use class instead of className",
      file: "a.tsx",
      line: 2,
    });
    expect(fromBuild({ message: "routes/c.tsx:2: server() is called here" }, dir)).toEqual({ level: "error", message: "server() is called here", file: "routes/c.tsx", line: 2 });
    expect(fromBuild({ message: "routes/blog/[slug.tsx: fk reads a parameter" }, dir)).toMatchObject({ file: "routes/blog/[slug.tsx", message: "fk reads a parameter" });
    expect(fromBuild({ message: "the app has no routes" }, dir)).toEqual({ level: "error", message: "the app has no routes" });
  });

  test("Bun's: its position (0-based column made 1-based); a column past its line's end (line 1's compiled templates) left out", () => {
    expect(fromBuild({ message: 'Could not resolve: "./missing"', position: { file: `${dir}/a.tsx`, line: 1, column: 18 } }, dir)).toEqual({ level: "error", message: 'Could not resolve: "./missing"', file: "a.tsx", line: 1, column: 19 });
    expect(fromBuild({ message: "No matching export", position: { file: `${dir}/a.tsx`, line: 1, column: 120 } }, dir)).toEqual({ level: "error", message: "No matching export", file: "a.tsx", line: 1 });
    expect(fromBuild({ message: "a warning", level: "warning", position: { file: `${dir}/a.tsx`, line: 2, column: 3 } }, dir).level).toBe("warning");
    rmSync(dir, { recursive: true, force: true });
  });

  test("an app's folder with a space: fk's message placed at its file all the same; fk's own modules named as the app imports them (#249)", () => {
    const root = "/home/me/my app";
    expect(fromBuild({ message: `${root}/routes/index.tsx: fk: <p className>: use class instead of className (line 2)` }, root)).toEqual({
      level: "error",
      message: "<p className>: use class instead of className",
      file: "routes/index.tsx",
      line: 2,
    });
    const fk = relative(process.cwd(), join(import.meta.dir, "../src"));
    expect(fromBuild({ message: `No matching export in "${fk}/index.ts" for import "nope"` }, root).message).toBe('No matching export in "fk" for import "nope"');
    expect(fromBuild({ message: `No matching export in "${fk}/router.ts" for import "Link"` }, root).message).toBe('No matching export in "fk/router" for import "Link"');
    // the ones in a folder of src/: named as the app imports them too
    expect(fromBuild({ message: `No matching export in "${fk}/public/routes.ts" for import "nope"` }, root).message).toBe('No matching export in "fk/routes" for import "nope"');
    expect(fromBuild({ message: `No matching export in "${fk}/build/plugin.ts" for import "nope"` }, root).message).toBe('No matching export in "fk/plugin" for import "nope"');
    // a file named with Windows' \\ (a warning of routes/): with /, the same on every platform (#253)
    expect(fromBuild({ message: "routes\\blog\\a.tsx: has no default export", level: "warning" }, root).file).toBe("routes/blog/a.tsx");
    // another src/ of the app's: as it is
    expect(fromBuild({ message: 'No matching export in "app/src/index.ts" for import "x"' }, root).message).toBe('No matching export in "app/src/index.ts" for import "x"');
  });

  test("sorted by file and line, one for each line (the first said: a habit before the build error it causes), fields in one order", () => {
    const list = sorted([
      { level: "error", message: "No matching export in fk for useState", file: "b.tsx", line: 1 },
      { file: "b.tsx", line: 1, level: "error", message: "fk has no useState", fix: "signal" },
      { level: "warning", message: "late", file: "a.tsx", line: 9 },
      { level: "error", message: "the app", file: undefined },
    ]);
    expect(list.map((p) => p.message)).toEqual(["the app", "late", "No matching export in fk for useState"]);
    expect(Object.keys(sorted([{ level: "error", message: "m", file: "a", line: 1, fix: "f" }])[0]!)).toEqual(["file", "line", "level", "message", "fix"]);    // a warning and an error on one line: the error kept, so the check fails (#241)
    const one = habits('"use client"; export default function Home() { const [a] = useState(0); return a; }\n', "routes/index.tsx");
    expect(one.map((p) => p.level).sort()).toEqual(["error", "warning"]);
    expect(sorted(one).map((p) => p.level)).toEqual(["error"]);
  });

  test("written for the terminal: where, level, message, fix, guide; the count; none: said so", () => {
    const text = formatProblems([{ file: "a.tsx", line: 2, column: 5, level: "error", message: "m", fix: "f", docs: "https://d" }, { level: "warning", message: "w" }], false);
    expect(text).toBe("a.tsx:2:5  error  m\n  fix: f\n  see https://d\nthe app  warning  w\nfk check: 1 error, 1 warning");
    expect(formatProblems([], false)).toBe("fk check: no problem found");
    expect(formatProblems([{ level: "error", message: "m" }], true)).toContain("\x1b[31merror\x1b[0m");
  });
});
