// Which `value`s of an element (what it stands for in its component's signal) the compiler follows (`$val`, #640), and
// which it passes as they are: those that cannot change while the element is there cost nothing.
import { describe, expect, test } from "bun:test";
import { compile } from "../src/compiler";

const head = `import { For, signal, store } from "fk";
import { tabs as far } from "./tabs";
const s = signal(null);
const users = signal([{ id: 1 }]);
const TABS = [{ id: "code", kids: [{ id: 1 }] }, { id: "preview", kids: [] }];
const TYPED: readonly { id: string }[] = [{ id: "a" }];
const SIZES = [{ value: "s", label: "Small" }, { value: "l", label: 'Large (new)' }];
const KINDS = { code: "code", preview: "preview" };
const LIVE = { get id() { return users.value[0].id; } };
const rows = store([{ id: 1 }]);
const made = makeTabs();
`;
const B = (value: string) => `<button opens={s} value={${value}}>x</button>`;
/** Whether the value is followed, in the code compiled. */
const followed = (code: string) => /_\$val\(/.test(compile(head + code));

describe("a component's value: followed only where it may change (#640)", () => {
  const still: Record<string, string> = {
    "a text": `export const A = () => <button opens={s} value="code">x</button>;`,
    "a literal": `export const A = () => ${B(`"code"`)};`,
    "a name": `export const A = () => <ul>{users.value.map((u) => ${B("u")})}</ul>;`,
    "a signal's list, .map()": `export const A = () => <ul>{users.value.map((u) => ${B("u.id")})}</ul>;`,
    "a signal's list, .map() in a component's row": `export const A = (p) => <ul class={p.c}>{users.value.map((u) => <li>${B("u.id")}</li>)}</ul>;`,
    "a signal's list, filtered": `export const A = () => <ul>{users.value.filter((u) => u.id > 1).map((u) => ${B("u.id")})}</ul>;`,
    "a signal's list, <For>": `export const A = () => <For each={users.value}>{(u) => ${B("u.id")}}</For>;`,
    "an array of the module": `export const A = () => <div>{TABS.map((t) => ${B("t.id")})}</div>;`,
    "an array of the module, with a type": `export const A = () => <div>{TYPED.map((t) => ${B("t.id")})}</div>;`,
    "an array of the module, a slice of it": `export const A = () => <div>{TABS.slice(1).map((t, i) => ${B("t.id")})}</div>;`,
    "a list in a list's item": `export const A = () => <div>{TABS.map((t) => <p>{t.kids.map((k) => ${B("k.id")})}</p>)}</div>;`,
    "an array written in place": `export const A = () => <div>{[{ id: 1 }, { id: 2 }].map((t) => ${B("t.id")})}</div>;`,
    "an array of the component": `export const A = () => { const own = [{ id: 1 }]; return <div>{own.map((t) => ${B("t.id")})}</div>; };`,
    "an object of the module": `export const A = () => ${B("KINDS.code")};`,
    "an item of an array of the module": `export const A = () => ${B("TABS[0].id")};`,
    "a text with an item's": `export const A = () => <ul>{users.value.map((u) => ${B("`user-${u.id}`")})}</ul>;`,
    "an item's own `value`, all written out": `export const A = () => <ul>{SIZES.map((o) => <li option={s} value={o.value}>{o.label}</li>)}</ul>;`,
    "beside a text with an apostrophe": `export const T = () => <p>Don't (it's the users' own)</p>;\nexport const A = () => <p>Don't{TABS.map((t) => <b>it's ${B("t.id")}</b>)}</p>;`,
    "a name that a function before had": `const f = (t, g = (x) => x(1)) => t.x;\nexport const A = () => <p>{TABS.map((t) => ${B("t.id")})}</p>;`,
    "a component given an item's": `const Btn = (p) => <button {...p} />;\nexport const A = () => <ul>{users.value.map((u) => <Btn opens={s} value={u.id} />)}</ul>;`,
  };
  for (const [what, code] of Object.entries(still)) test(`as it is: ${what}`, () => expect(followed(code)).toBe(false));

  const live: Record<string, string> = {
    "a prop": `export const A = (p) => ${B("p.id")};`,
    "a prop's": `export const A = (p) => ${B("p.user.id")};`,
    "a prop taken apart": `export const A = ({ user }) => ${B("user.id")};`,
    "a prop with a default": `export const A = ({ id = 1 }) => ${B("id")};`,
    "a text with a prop": `export const A = (p) => ${B("`user-${p.id}`")};`,
    "a call": `export const A = (p) => { const id = () => p.id; return ${B("id()")}; };`,
    "a prop's list": `export const A = (p) => <ul>{p.users.map((u) => ${B("u.id")})}</ul>;`,
    "a store's list": `export const A = () => <ul>{rows.map((r) => ${B("r.id")})}</ul>;`,
    "a store's": `export const A = () => ${B("rows[0].id")};`,
    "an import's list": `export const A = () => <div>{far.map((t) => ${B("t.id")})}</div>;`,
    "an array a call made": `export const A = () => <div>{made.map((t) => ${B("t.id")})}</div>;`,
    "an object with a getter": `export const A = () => ${B("LIVE.id")};`,
    "a prop named as an array of the module is": `export const A = ({ TABS }) => <div>{TABS.map((t) => ${B("t.id")})}</div>;`,
    "a name of the component's over the module's": `export const A = (p) => { const TABS = p.tabs; return <div>{TABS.map((t) => ${B("t.id")})}</div>; };`,
    "another function's parameter": `const row = (t) => ${B("t.id")};\nexport const A = () => <div>{TABS.map(row)}</div>;`,
    "an item's `value`, of a signal's list (it may be a signal)": `export const A = () => <ul>{users.value.map((o) => ${B("o.value")})}</ul>;`,
    "a signal of an array": `const all = [signal(1), signal(2)];\nexport const A = () => <ul>{all.map((c) => ${B("c.value")})}</ul>;`,
    "a signal in an array's item": `const one = signal(1);\nconst all = [{ value: one }];\nexport const A = () => <ul>{all.map((c) => ${B("c.value")})}</ul>;`,
    "a prop named as the module's array, with a default": `const f = (t) => t;\nexport const A = (p) => { const row = (t = f(1)) => ${B("t.id")}; return <div>{TABS.map((t) => t.id)}{row(p.tab)}</div>; };`,
    "a function of the page's, its parameter named so": `const t = [{ id: 1 }];\nfunction row(t) { return ${B("t.id")}; }\nexport const A = (p) => row(p.tab);`,
    "a loop's name": `const t = { id: 1 };\nexport const A = (p) => { const out = []; for (const t of p.tabs) out.push(${B("t.id")}); return <p>{out}</p>; };`,
    "in a file whose brackets do not match (a text's)": `export const T = () => <p>:)</p>;\nexport const A = () => <p>{TABS.map((t) => ${B("t.id")})}</p>;`,
    "a component given a prop's": `const Btn = (p) => <button {...p} />;\nexport const A = (p) => <Btn opens={s} value={p.user.id} />;`,
  };
  for (const [what, code] of Object.entries(live)) test(`followed: ${what}`, () => expect(followed(code)).toBe(true));
});
