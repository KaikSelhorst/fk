// What only the server uses of a module, out of the browser's bundle (src/build/server-only.ts).
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withoutServerOnly } from "../src/build/server-only";

const CLI = join(import.meta.dir, "../bin/fk.ts");
/** The module without its blank lines, one line. */
const left = (code: string, bodies: string[] = []) =>
  withoutServerOnly(code, bodies, bodies.length === 0, "tsx", "routes/x.tsx").split("\n").map((l) => l.trim()).filter(Boolean).join(" ");

describe("a declaration only the server's code uses (#488)", () => {
  const END = "export const load = () => jwt.a; export default () => n;";
  test("removed with what only it names; one the browser's uses, or that nothing uses, stays", () => {
    expect(left(`const key = read("k"); const jwt = signer(key); const n = go(); const unused = track(); ${END}`)).toBe(`const n = go(); const unused = track(); ${END}`);
    expect(left(`const { jwt, b } = make("k"); class K { static x = go(); } function n() {} ${END.replace("jwt.a", "K.x + jwt")}`)).toBe(`function n() {} ${END.replace("jwt.a", "K.x + jwt")}`);
    // one of a list: its value gone, the others in place, and the lines
    expect(withoutServerOnly(`const jwt = signer(\n  "k",\n), n = go();\n${END}`, [], true, "tsx", "x")).toBe(`const jwt = undefined\n\n, n = go();\n${END}`);
  });
  test("a local or a parameter of its name is no use of it", () => {
    const code = `const jwt = track(); export const load = (n) => { const jwt = n; return jwt; }; export default () => 1;`;
    expect(left(code)).toBe(code);
    expect(left(`const jwt = signer("k"); export const load = () => jwt; export default (jwt) => jwt.a;`)).toBe("export const load = () => jwt; export default (jwt) => jwt.a;");
  });
  test("used by both: a call the bundler may drop, when nothing the page takes names it; fk's own as it is", () => {
    expect(left(`const jwt = signer("k") as J; export const all = () => jwt.all(); export const like = $fkServer("u");`, ["async () => jwt.b"])).toBe(
      `const jwt = /* @__PURE__ */ (() => ( signer("k") as J))(); export const all = () => jwt.all(); export const like = $fkServer("u");`,
    );
    const code = `import { signal } from "fk"; const jwt = signal(0); export const load = () => jwt.value; export default () => jwt;`;
    expect(left(code)).toBe(code);
  });
  test("a statement goes with what it names; one that names the browser's too stops the build, naming both", () => {
    expect(left(`const jwt = signer("k"); jwt.on("error", () => 1); const n = go(); setup(n); ${END}`)).toBe(`const n = go(); setup(n); ${END}`);
    expect(() => left(`const jwt = signer("k");\nconst n = go();\njwt.on("error", () => n.b());\n${END}`)).toThrow("routes/x.tsx:3: this statement uses jwt, which only the server's code uses (load, or a server function), and n, which the browser's does");
  });
});

test("fk build: no key, password or host given to a call only the server uses is in the browser's bundle (#488)", () => {
  const top = mkdtempSync(join(import.meta.dir, ".fk-so-"));
  try {
    const inits = [
      `connect("SECRET_1")`,
      `Buffer.from("SECRET_2", "base64")`,
      `Object.freeze({ a: "SECRET_3" })`,
      `"SECRET_4".trim()`,
      `(() => "SECRET_5")()`,
      `new (class { constructor(public a = connect("SECRET_6")) {} })()`,
      "`${connect('SECRET_7')}`",
      `connect(pem)`,
      `connect(account.private_key)`,
    ];
    const files: Record<string, string> = {
      "data/key.pem": "SECRET_PEM",
      "data/account.json": '{ "private_key": "SECRET_JSON" }',
      "lib/connect.ts": "export const connect = (a: unknown) => ({ a, all: () => [a], on: (_: string, f: () => void) => f });\n",
      "routes/index.tsx":
        'import { connect } from "../lib/connect";\nimport pem from "../data/key.pem" with { type: "text" };\nimport account from "../data/account.json";\nimport { save } from "../lib/mail";\n' +
        inits.map((s, i) => `const s${i} = ${s};\n`).join("") +
        `s0.on("error", () => {});\nexport const load = () => ({ n: [${inits.map((_, i) => "s" + i)}].length });\nexport default ({ data }: { data: { n: number } }) => <button onClick={() => save()}>{data.n} PAGE</button>;\n`,
      // the browser takes `save` alone: what `all` names is not its
      "lib/mail.ts":
        'import { server } from "fk/routes";\nimport { connect } from "./connect";\nimport account from "../data/account.json";\nconst client = connect(account.private_key);\nexport const other = connect("SECRET_8");\nexport const all = () => client.all();\nexport const save = server(async () => client.all().length + other.all().length);\n',
    };
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(top, f, ".."), { recursive: true });
      writeFileSync(join(top, f), text);
    }
    const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
    expect(b.stderr.toString()).toBe("");
    expect(b.exitCode).toBe(0);
    const dir = join(top, "dist/client");
    expect(existsSync(dir)).toBe(true);
    const client = readdirSync(dir).filter((f) => /\.(js|map)$/.test(f)).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(client).toContain("PAGE");
    expect(client.match(/SECRET_\w+/g)).toBeNull();
    // the server has them
    const server = readFileSync(join(top, "dist/server.js"), "utf8");
    for (const s of ["SECRET_1", "SECRET_8", "SECRET_JSON"]) expect(server).toContain(s);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
}, 30_000);
