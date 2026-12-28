// Names with letters outside ASCII (`ação`, `Título`): JavaScript has them, so the compiler and the build read them as any other.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "../src/compiler";

const app = mkdtempSync(join(import.meta.dir, ".fk-accents-"));
afterAll(() => rmSync(app, { recursive: true, force: true }));

test("the compiler gives a name with an accent what it gives one without", () => {
  for (const source of [
    "export default function PaginaQ({ tituloQ, QacQao = 1, b: QbQ, ...restoQ }: { tituloQ: string }) { return <p class={restoQ.x}>{tituloQ}{QacQao}{QbQ}</p>; }",
    "const QndiceQ = ({ acQao, onQlique }: any) => <button onClick={onQlique}>{acQao}</button>;\nfunction QguaQ({ QvQ }: any) { return <i>{QvQ}</i>; }\nexport default () => <main><QndiceQ acQao=\"x\" onQlique={() => 1} /><QguaQ QvQ={1}>a</QguaQ></main>;",
    'import { signal, For, store } from "fk";\nconst contagemQ = signal(0);\nconst estadoQ = store({ QnomeQ: "a", listaQ: [{ idQ: 1 }] });\nexport default () => <main title={contagemQ.value}>{contagemQ.value}{estadoQ.QnomeQ}<For each={estadoQ.listaQ} key={(itemQ: any) => itemQ.idQ}>{(itemQ: any) => <b>{itemQ.idQ}</b>}</For>{contagemQ.value > 1 && <i>{estadoQ.QnomeQ}</i>}</main>;',
    "export default ({ data: dadosQ }: any) => <ul>{dadosQ.itensQ.map((QitemQ: any) => <li key={QitemQ.idQ} class={QitemQ.classeQ}>{QitemQ.nomeQ}</li>)}</ul>;",
    "function ajudaQ(xQ: any) { return xQ.valorQ ?? 1; }\nexport default (propsQ: any) => { const QlocalQ = propsQ.a; return <p id={ajudaQ(propsQ)}>{QlocalQ}{propsQ.nomeQ}{ajudaQ(propsQ.b)}</p>; };",
  ])
    for (const ssr of [false, true]) {
      const out = (text: string) => {
        const warned: string[] = [];
        return [compile(text, { ssr, warn: (message) => warned.push(message) }), ...warned].join("\n");
      };
      expect(out(source.replaceAll("Q", "Ç")).replaceAll("Ç", "Q")).toBe(out(source));
    }
});

test("fk build: a module's names with accents are found, and what only the server uses still goes", () => {
  const page = (x: string) => `export default ({ data }: any) => <main>{data}{${x}}</main>;\n`;
  const files: Record<string, string> = {
    "package.json": '{ "name": "app", "type": "module" }',
    "lib/connect.ts": "export const connect = (key: string) => ({ posts: () => [key.length] });\n",
    "lib/m.tsx": [
      'import { connect } from "./connect";',
      'export default { nome: "KEEP_A" };',
      'export const título = "KEEP_B", outra = "KEEP_C";',
      'export function olá() { return "KEEP_D"; }',
      'export class Sessão { v = "KEEP_E"; }',
      'export const Índice = ({ ação }: any) => <b title="KEEP_F">{ação}</b>;',
      'export const conexão = connect("SECRET_A");',
      "",
    ].join("\n"),
    "lib/todos.ts": 'export * as módulo from "./m";\n',
    "routes/a.tsx": 'import configuração, { título, outra as ação, olá, Sessão, Índice, conexão } from "../lib/m";\nexport const load = () => conexão.posts().length;\n' + page("configuração.nome}{título}{ação}{olá()}{new Sessão().v}<Índice ação={1} />{1"),
    "routes/b.tsx": 'import * as módulo from "../lib/m";\nexport const load = () => módulo.conexão.posts().length;\n' + page("módulo.título"),
    "routes/c.tsx": 'import { server } from "fk/routes";\nconst salvarAção = server(async () => "SECRET_B");\nexport default () => <main onClick={() => salvarAção()}>c</main>;\n',
    "routes/d.tsx": 'const criação = (x: string) => x;\nconst t = /* @__PURE__ */ criação("KEEP_G");\nif (typeof window === "undefined") console.log("SECRET_C");\nexport default () => <main>{t}</main>;\n',
  };
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(app, f, ".."), { recursive: true });
    writeFileSync(join(app, f), text);
  }
  const b = Bun.spawnSync([process.execPath, join(import.meta.dir, "../bin/fk.ts"), "build"], { cwd: app, env: { ...process.env, FK_COMPILE: undefined }, stdout: "pipe", stderr: "pipe" });
  expect([b.exitCode, b.stderr.toString()]).toEqual([0, ""]);
  const client = join(app, "dist/client");
  const js = readdirSync(client).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(client, f), "utf8")).join("\n");
  expect([...new Set(js.match(/(?:SECRET|KEEP)_\w/g))].sort()).toEqual(["KEEP_A", "KEEP_B", "KEEP_C", "KEEP_D", "KEEP_E", "KEEP_F", "KEEP_G"]);
}, 30_000);
