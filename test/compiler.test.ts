import { describe, expect, test } from "bun:test";
import { compile } from "../src/compiler";

/** the templates' declaration on the first line (see Codegen.finish) */
const PRELUDE = /^var _tmpl\$1 = .*?\); (?=(?:_\$delegate|const|let|async|function|export|import|\(|[a-z]))/;
const body = (out: string) => out.slice(0, out.indexOf("\n;import")).replace(PRELUDE, "");
const templates = (out: string) => [...out.matchAll(/_\$template\((".*?"), (\d), (\d+)\)/g)].map((m) => JSON.parse(m[1]!));

describe("compiler", () => {
  test("destructured props: a member after a dot with spaces or a comment (obj. title) is no prop read (#164)", () => {
    const out = body(compile("export const A = ({ title }) => { const obj = { title: 1 }; return <p>{obj. title}{obj /* c */ .title}{title}</p>; };", { warn: () => {} }));
    expect(out).toContain("(obj. title)");
    expect(out).toContain("(obj /* c */ .title)");
    expect(out).toContain("(_$p.title)");
  });

  test("a capitalized constant in parentheses (const MAX = (1 + 2)) is no component: a later arrow's ternary stays as written (#163)", () => {
    const out = body(compile("const MAX = (1 + 2);\nconst f = (x) => x ? <A /> : <B />;", { warn: () => {} }));
    expect(out).toContain("const f = (x) => x ? _$c(A, {  }) : _$c(B, {  });");
  });

  test("destructured props: a type's optional or definite key (name?:, name!:) is a key, not a read (#160)", () => {
    const warnings: string[] = [];
    const out = body(compile("function Card({ name }) { let x: { a: 1; name?: string; name!: number } = {}; return <p>{name}</p>; }", { warn: (w) => warnings.push(w) }));
    expect(out).toContain("let x: { a: 1; name?: string; name!: number } = {};");
    expect(warnings).toEqual([]);
  });

  test("a string with /*@ in JSX is text: the code compiles as written, the compiler ends (#155)", async () => {
    const a = compile('export const A = (x: string) => <p title={"src/*@(a|b)"}>{x}{"*/"}</p>;', { warn: () => {} })!;
    expect(a).toContain('"src/*@(a|b)"');
    expect(a).toContain('"*/"');
    const b = compile('export const B = (glob: (s: string) => string) => <p>{glob("**/*@(a|b)/*.ts")}</p>;', { warn: () => {} })!;
    expect(b).toContain('glob("**/*@(a|b)/*.ts")');
    // both parse
    for (const code of [a, b]) expect(() => new Bun.Transpiler({ loader: "ts" }).transformSync(code.slice(0, code.indexOf("\n;import")))).not.toThrow();
  });

  test("destructured props: a label, a method's or an accessor's name is not a read; a spread is (#41)", () => {
    const out = (code: string) => body(compile(code, { warn: () => {} }));
    // labels
    expect(out("const A = ({ n }) => { f(); n: for (;;) { if (g()) break n; continue n; } return <p>{n}</p>; };")).toContain("n: for (;;) { if (g()) break n; continue n; }");
    // methods and accessors, in an object or a class (a return type too)
    expect(out("const A = ({ close }) => { const api = { close() { return 1; } }; return <p>{close}</p>; };")).toContain("{ close() { return 1; } }");
    expect(out("const A = ({ n }) => { const o = { get n() { return 1; }, set n(v) {}, async m() {} }; return <p>{n}</p>; };")).toContain("{ get n() { return 1; }, set n(v) {}, async m() {} }");
    expect(out("const A = ({ n }) => { class K { n(): Promise<number> { return null!; } } return <p>{n}</p>; };")).toContain("class K { n(): Promise<number> { return null!; } }");
    // a spread in an object, an array or a call: a read
    expect(out("const A = ({ style }) => <p title={{ ...style }.x} />;")).toContain("{ ..._$p.style }");
    expect(out("const A = ({ list }) => <p>{f(...list, [...list])}</p>;")).toContain("f(..._$p.list, [..._$p.list])");
    // a call of the prop, followed by its block on the next statement: still a read
    expect(out("const A = ({ cb }) => { if (cb) { cb(); } return <p>{cb}</p>; };")).toContain("if (_$p.cb) { _$p.cb(); }");
  });

  test("destructured props of a default export and a function expression are kept live; a class's or an enum's member of the same name is no assignment (#42)", () => {
    const run = (code: string) => {
      const warnings: string[] = [];
      return { out: body(compile(code, { warn: (w) => warnings.push(w) })), warnings };
    };
    // the headers: rewritten, with no warning
    for (const [code, header] of [
      ["export default function ({ n }: { n: number }) { return <p>{n}</p>; }", "export default function (_$p: { n: number })"],
      ["export default async function Page({ n }) { return <p>{n}</p>; }", "export default async function Page(_$p)"],
      ["export default ({ n }: P): JSX.Element => <p>{n}</p>;", "export default (_$p: P): JSX.Element =>"],
      ["export const Item = function ({ n }: { n: number }) { return <i>{n}</i>; };", "export const Item = function (_$p: { n: number })"],
      ["const Item = async ({ n }) => <i>{n}</i>;", "const Item = async (_$p) =>"],
    ] as const) {
      const r = run(code);
      expect(r.out).toContain(header);
      expect(r.out).toContain("_$p.n");
      expect(r.warnings).toEqual([]);
    }
    // an object in parentheses is no arrow
    expect(compile("export default ({ x: 1 });")).toBe("export default ({ x: 1 });");
    // members of the same name: no warning, the prop still read where it is
    for (const code of [
      "const A = ({ n }) => { class K { n = 5; static n = 1; #n = 1; m() { return this.#n; } } return <p>{n}</p>; };",
      "const A = ({ n }) => { class K extends Base<{ a: 1 }> implements I { private n: number = 2; } return <p>{n}</p>; };",
      "const A = ({ n }) => { enum E { n = 1, m = 2 } return <p>{n}{E.n}</p>; };",
    ]) {
      const r = run(code);
      expect(r.warnings).toEqual([]);
      expect(r.out).toContain("(_$p.n)");
    }
    // an object's key named class: no class body after it
    expect(run("const A = ({ n }) => { const o = { class: 'x' }; if (o) { f(n); } return <p>{n}</p>; };").out).toContain("if (o) { f(_$p.n); }");
    // a real assignment still is one
    expect(run("const A = ({ n }) => { n = 1; return <p>{n}</p>; };").warnings[0]).toContain("assigns to");
  });

  test("names with letters past ASCII (a component, an attribute) compiled, not left as JSX for the runtime", () => {
    const out = compile(`const C = () => <div data-ü="1"><Ñandú título={1} /></div>;`);
    expect(out).toContain('_$template("<div data-ü=1>"');
    expect(out).toContain('_$c(Ñandú, { título: (1) })');
    expect(compile(`const C = () => <div data-ü="1"><Ñandú /></div>;`, { ssr: true })).not.toContain("<Ñandú");
  });

  test("an early return on a signal or the props, in a component or a row's function: a warning with the fix; a live `() => {…}` child, a constant test, a ternary: none", () => {
    const warned = (code: string) => {
      const w: string[] = [];
      compile(code, { warn: (x) => w.push(x) });
      return w.filter((x) => x.includes("returns early"));
    };
    expect(warned("const Gate = () => { if (session.value) return <App />; return <Login />; };")).toEqual([
      "fk: Gate returns early on `if (session.value)` (line 1): it runs once, so this `if` is decided once and the branch never changes. Write the branch as one expression, which stays live: `return session.value ? <A /> : <B />` (or `{() => …}` around it)",
    ]);
    expect(warned("function Dialog(props) {\n  if (!props.open) {\n    return null;\n  }\n  return <dialog />;\n}")[0]).toStartWith("fk: Dialog returns early on `if (!props.open)` (line 3)");
    expect(warned("const L = () => <ul><For each={rows}>{(r) => { if (r.done.value) return <li>done</li>; return <li>{r.text}</li>; }}</For></ul>;")[0]).toStartWith("fk: a row's function returns early on `if (r.done.value)`");
    // live, or decided by a constant: nothing to say
    expect(warned("const A = () => <div>{() => { if (s.value) return <b />; return null; }}</div>;")).toEqual([]);
    expect(warned("const B = (p) => { const wide = 1; if (wide > 0) return <b />; return <i>{p.y}</i>; };")).toEqual([]);
    expect(warned("const C = () => { return s.value ? <b /> : <i />; };")).toEqual([]);
    // a handler or a function given to a prop: the component's to call, no row (#165)
    expect(warned("const D = () => <button onClick={(e) => { if (busy.value) return; go(); }}>x</button>;")).toEqual([]);
    expect(warned("const E = () => <Form validate={(v) => { if (strict.value) return check(v); return true; }} />;")).toEqual([]);
    // the server's build: the browser's says it
    const w: string[] = [];
    compile("const Gate = () => { if (session.value) return <App />; return <Login />; };", { ssr: true, warn: (x) => w.push(x) });
    expect(w).toEqual([]);
  });

  test("prop defaults: constants inline, anything else evaluated once into a slot of its own", () => {
    const out = compile("const A = ({ n = 1, s = 'x', o = {}, id = make() }: P) => <p>{n}{s}{o.k}{id}</p>;", { warn: () => {} });
    expect(out).toContain("const A = (_$p: P, _$d0, _$d1) =>");
    expect(out).toContain("(_$p.n === undefined ? (1) : _$p.n)");
    expect(out).toContain("(_$p.s === undefined ? ('x') : _$p.s)");
    expect(out).toContain("(_$p.o === undefined ? ((_$d0 ??= [{}])[0]) : _$p.o)");
    expect(out).toContain("(_$p.id === undefined ? ((_$d1 ??= [make()])[0]) : _$p.id)");
  });

  test("a pre's or a textarea's text starting with a line feed: one more before it in the template, which the HTML parser drops (#35)", () => {
    expect(templates(compile("const a = <pre>&#10;x</pre>;"))).toEqual(["<pre>\n\nx"]);
    expect(templates(compile("const a = <textarea>&#10;x</textarea>;"))).toEqual(["<textarea>\n\nx"]);
    expect(templates(compile("const a = <pre>x&#10;</pre>;"))).toEqual(["<pre>x\n"]);
  });

  test("comments between a tag's attributes: the tag compiles, its attributes kept", () => {
    const out = compile('const a = <dialog\n  open\n  // closes on a click\n  onClick={(e) => {\n    f(e);\n  }}\n  /* a label */ title="x"\n/>;');
    expect(out).toContain('_$template("<dialog open title=x>"');
    expect(out).toContain('_$delegate("click")');
    expect(out).not.toContain("<dialog\n");
    // a component's props too
    expect(compile("const a = <C\n  // the count\n  n={1}\n/>;")).toMatch(/_\$c\(C, \{ n: \(\s*1\) \}\)/);
  });

  test("event delegation is set up where the module's code starts, after a hashbang and directives", () => {
    const T = 'var _tmpl$1 = /* @__PURE__ */ _$template("<b>x", 0, 1); ';
    expect(compile('const a = <b onClick={f}>x</b>;').startsWith(T + '_$delegate("click"); const a')).toBe(true);
    const out = compile('#!/usr/bin/env bun\n"use client";\nconst a = <b onClick={f}>x</b>;');
    expect(out.startsWith('#!/usr/bin/env bun\n"use client";\n' + T + '_$delegate("click"); const a')).toBe(true);
    // no line moves: the JSX stays on its line
    expect(out.split("\n")[2]!.startsWith(T + '_$delegate("click"); const a = _$tpl(')).toBe(true);
  });

  test("template HTML holds JSX text and attributes as JSX reads them: & escaped, references decoded", () => {
    // HTML would decode `&copy 2024` and `&notify` (no `;`), JSX does not
    expect(templates(compile('const a = <p title="&copy 2024 &amp; x">?a=1&notify=1 &copy 2024 &rarr; a &lt b</p>;'))).toEqual([
      '<p title="&amp;copy 2024 &amp; x">?a=1&amp;notify=1 &amp;copy 2024 → a &amp;lt b',
    ]);
    // a quote or a < in a value or text stays one
    expect(templates(compile("const a = <p title='say \"hi\" &lt;'>a &lt; b</p>;"))).toEqual(['<p title="say &quot;hi&quot; <">a &lt; b']);
  });

  test("JSX strings in code (component props and children) are decoded", () => {
    const out = compile('const a = <C title="a &amp; b">x &rarr; y</C>;');
    expect(out).toContain('title: "a & b"');
    expect(out).toContain('children: ("x → y")');
  });

  test("files without JSX are returned unchanged", () => {
    const src = "const a = 1 < 2 && b > c;\nconst s = signal<number[]>([]);\nexport type X = Map<string, Set<number>>;\n";
    expect(compile(src)).toBe(src);
  });

  test("JSX-looking text in strings, comments, templates and regexes is left alone", () => {
    const src = [
      'const a = "<div>x</div>";',
      "const b = '<p>';",
      "// <div>comment</div>",
      "/* <div>block</div> */",
      "const c = `<div>${x}</div>`;",
      "const d = /<div>/.test(s);",
      "const e = obj.default < limit;",
    ].join("\n");
    expect(compile(src)).toBe(src);
  });

  test("compiles static markup into one template", () => {
    const out = compile(`const el = <div class="box" id="a"><b>hi</b> there</div>;`);
    expect(templates(out)).toEqual(['<div class=box id=a><b>hi</b> there']);
    expect(body(out)).toBe("const el = _$tpl(_tmpl$1, null, null);");
  });

  test("values come from one getter; live expressions are passed by index", () => {
    const out = compile(`const el = <p title={t()} onClick={go}>{a} and {b}</p>;`);
    expect(templates(out)).toEqual(["<p><!> and <!>"]);
    expect(body(out)).toBe('_$delegate("click"); const el = _$tpl(_tmpl$1, _wire$1, (_$i) => _$i === 0 ? (t()) : _$i === 1 ? (go) : _$i === 2 ? (a) : (b));');
    // `t()` may read a signal: the runtime gets the getter and its index; the
    // others cannot, and are passed as values
    expect(out).toContain('_$attr(r, "title", v, 0, 0)');
    expect(out).toContain('_$on(r, "$$click", v(1))');
    expect(out).toContain("_$insert(r, v(2), n1, false)");
  });

  test("await and yield: evaluated before the template, which stays compiled", () => {
    const out = compile(`async function f() { return <div>{await load()}<section><p>{y.value}</p></section></div>; }`);
    expect(out).toContain("((_$a1_0) => _$tpl(_tmpl$1, _wire$1, (_$i) => _$i === 0 ? (_$a1_0) : (y)))(await load())");
    expect(body(out)).not.toContain("<section>"); // no raw JSX left in the code
    // in a component's props: only the expression moves out
    const g = compile(`async function* g() { return <p><C x={yield 1} y={z.value} /></p>; }`);
    expect(g).toContain("x: (_$a1_0), get y() { return (z.value); }");
    expect(g).toContain("((_$a1_0) => _$tpl(");
    expect(g).toContain(")(yield 1)");
    // `await`/`yield` in strings or as property names are not the keywords
    for (const src of [`const C = () => <p>{bond.yield}</p>;`, `const C = () => <p title="please await">{x.value}</p>;`, `const C = () => <p>{x.value}{" please await "}</p>;`])
      expect(compile(src)).not.toMatch(/_\$a\d+_\d/);
    expect(compile(`const C = () => <p>{bond.yield}</p>;`)).toContain("_$tpl(");
  });

  test("what stays live: anything but literals, plain names and functions", () => {
    const live = (code: string) => /, [02], 0\)/.test(compile(`const el = <p>{${code}}</p>;`));
    for (const code of ["a.b", "n.value * 2", "f(x)", "c ? a : b", "`t${x}`", "list.map((x) => x)"]) expect(live(code)).toBe(true);
    // a member path is flagged (2): a store property's text can be its sink
    expect(compile(`const el = <p>{row.label}</p>;`)).toContain(", 2, 0)");
    expect(compile(`const el = <p>{row.label || "x"}</p>;`)).toContain(", 0, 0)");
    // (not a prop: the parent's expression, maybe computed; a property of one is, #392)
    for (const c of ["({ label }: P) => <p>{label}</p>", "(p: P) => <p>{p.label}</p>"]) expect(compile(`const Row = ${c};`)).toContain(", 0, 0)");
    for (const c of ["({ row }: P) => <p>{row.label}</p>", "(p: P) => <p>{p.row.label}</p>"]) expect(compile(`const Row = ${c};`)).toContain(", 2, 0)");
    // its object at ~i, once for all its paths, for the store to know the property is the path's own (#400)
    expect(compile(`const el = <p>{row.label}</p>;`)).toContain("_$i === 0 ? (row.label) : (row)");
    expect(compile(`const el = <p>{a.x} {a.y} {n.value} {b.c.z}</p>;`)).toContain("_$i === -1 || _$i === -2 ? (a) : (b.c)");
    // (the build writes process.env.NAME in, never process.env)
    expect(compile(`const el = <p title={row.title}>{process.env.PUBLIC_NAME}</p>;`)).toContain("_$i === 0 ? (row.title) : (process.env.PUBLIC_NAME))");
    for (const code of ["a", "1", '"s"', "() => x", "(e) => go(e)", "function () {}"]) expect(live(code)).toBe(false);
    // `x.value` is passed as `x` (deref flag): a signal is then bound directly
    expect(compile(`const el = <p>{row.label.value}</p>;`)).toContain("_$i) => (row.label)");
    expect(compile(`const el = <p>{row.label.value}</p>;`)).toContain("_$child(r, v, false, 1, 0)");
  });

  test("component props: live ones become getters, children too", () => {
    const out = compile(`const el = <Panel when={user.value} fallback={<p>no</p>}><div>yes</div></Panel>;`);
    expect(body(out)).toBe(
      "const el = _$c(Panel, { get when() { return (user.value); }, get fallback() { return (_$tpl(_tmpl$1, null, null)); }, children: (_$tpl(_tmpl$2, null, null)) });",
    );
    // (a JSX prop is a getter too: the fallback is only created when shown)
    const kids = compile(`const el = <Title text="a" big>{n.value} items</Title>;`);
    expect(body(kids)).toBe('const el = _$c(Title, { text: "a", big: true, get children() { return ([n.value, " items"]); } });');
  });

  test("each JSX expression at its line and column in the source, the code after at its own lines (a stack names them: Bun takes no source map from a plugin)", () => {
    const src = `const user: any = undefined;
export default () => (
  <main>
    <h1 class="title">
      Hello
    </h1>
    <p title={user.title}>{user.name}</p>
    <Card label={user.label}>
      {user.bio}
    </Card>
  </main>
);
export const after = 1;
`;
    for (const ssr of [false, true]) {
      const lines = compile(src, { ssr }).split("\n");
      const at = (text: string) => {
        const n = lines.findIndex((l) => l.includes(text));
        return [n + 1, lines[n]!.indexOf(text)];
      };
      const source = src.split("\n");
      const want = (text: string) => {
        const n = source.findIndex((l) => l.includes(text));
        return [n + 1, source[n]!.indexOf(text)];
      };
      // the first on its line at its column too; a later one on the same line, its line (the code before it may be longer)
      for (const x of ["user.title", "user.label", "user.bio", "export const after"]) expect(at(x)).toEqual(want(x));
      expect(at("user.name")[0]).toBe(want("user.name")[0]);
    }
  });

  test("fragments are their children; live ones become getters", () => {
    // (`a` at its column in the source: see "each JSX expression at its line")
    expect(body(compile(`const el = <>{a}{n.value}</>;`))).toBe("const el = [  a, () => (n.value)];");
    expect(body(compile(`const el = <>{n.value}</>;`))).toBe("const el = (() => (n.value));");
  });

  test("spread props: the template holds the tag and children, props are applied in order", () => {
    const out = compile(`const el = <div {...props} class="a" title={t.value}>x</div>;`);
    expect(templates(out)).toEqual(["<div>x"]);
    expect(out).toContain("_$spread(r, v(0), false, true)");
    expect(out).toContain('_$merge((props), { class: "a", get title() { return (t.value); } })');
    const one = compile(`const el = <input {...props} />;`);
    expect(one).toContain("_$spread(r, v(0), false, false)");
    expect(one).toContain("(_$i) => ((props))");
    const comp = compile(`const el = <Button {...props} size="s">{label.value}</Button>;`);
    expect(comp).toContain('_$c(Button, _$merge((props), { size: "s", get children() { return (label.value); } }))');
  });

  test("a spread that may read a signal goes through $live in the browser; a plain name, and the server's, as written (#422)", () => {
    const out = compile(`const el = <a title="t" {...(on.value ? { id } : {})} {...rest}>x</a>;`);
    expect(out).toContain('_$merge({ title: "t" }, _$live(() => ((on.value ? { id } : {}))), (rest))');
    expect(compile(`const el = <Button {...p.attrs} />;`)).toContain("_$c(Button, _$merge(_$live(() => (p.attrs))))");
    expect(compile(`const C = ({ attrs, ...rest }) => <i {...attrs}><b {...rest} /></i>;`)).toMatch(/_\$live\(\(\) => \(_\$p\.attrs\)\)[^]*\(rest\)/);
    // what waits is evaluated first, once
    expect(compile(`const C = async () => <i {...(await load())} />;`)).not.toContain("_$live(() => ((await");
    expect(compile(`const el = <><a {...on.value} /><B {...on.value} /></>;`, { ssr: true })).not.toContain("$live");
  });

  test("text-only tags and an empty iframe are templates; script stays JSX", () => {
    // a <title> outside an <svg> is the document's (src/head.ts); inside one, the svg's own
    const title = compile(`const el = <title>App - {page.value}</title>;`);
    expect(templates(title)).toEqual([]);
    expect(title).toContain("_$c(_$Title, { get children() {");
    expect(templates(compile(`const el = <svg><title>circle</title></svg>;`))).toEqual(["<title>circle", "<svg></svg>"]);
    expect(compile(`const el = <div><meta name="a" content={x} /><p>b</p></div>;`)).toContain('_$c(_$Meta, { name: "a", content: (x) })');
    expect(templates(compile(`const el = <textarea value={t.value} rows={3} />;`))).toEqual(["<textarea>"]);
    expect(templates(compile(`const el = <style>{css}</style>;`))).toEqual(["<style>"]);
    expect(compile(`const el = <style>a > b {"{"}x{"}"}</style>;`)).toContain('_$text(["a > b ", ("{"), "x", ("}")])');
    expect(templates(compile(`const el = <iframe src={u} />;`))).toEqual(["<iframe>"]);
    const script = `const el = <script src={u} />;`;
    expect(compile(script)).toBe(script);
    // inside another element: a template of its own, inserted at runtime
    expect(templates(compile(`const el = <div><textarea>hi</textarea></div>;`))).toEqual(["<textarea>hi", "<div>"]);
  });

  test("nesting HTML does not keep is a build error naming what to write: the server's HTML would be another tree (#36, #158)", () => {
    const err = (code: string) => {
      try {
        compile(`const el = ${code};`);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    };
    expect(err("<table>\n  <tr><td>a</td></tr>\n</table>")).toBe(
      "fk: a <tr> in a <table> (line 2): put the rows in a <tbody> (or a <thead>, a <tfoot>): HTML adds a <tbody> around a <tr> written right in a <table>",
    );
    expect(err("<p>text<div>block</div></p>")).toBe("fk: a <div> in a <p> (line 1): HTML ends the <p> where a <div> starts: make the <p> a <div>");
    expect(err(`<a href="#"><span><a href="#2">inner</a></span></a>`)).toContain("an <a> cannot hold another");
    expect(err("<ul><li>a<li>b</li></li></ul>")).toContain("put the inner items in a <ul> or an <ol>");
    expect(err("<table><div /></table>")).toContain("HTML moves a <div> written in a <table> before the table");
    expect(err("<tbody><td /></tbody>")).toContain("put it in a <tr>");
    expect(err("<div><td /></div>")).toContain("a <td> goes in a <tr>");
    expect(err("<form><div><form /></div></form>")).toContain("a <form> cannot hold another");
    // past the direct parent, as the parser looks (#158)
    expect(err("<p><span><div>x</div></span>{y}</p>")).toBe("fk: a <div> in a <span> (line 1): HTML ends the <p> around it where a <div> starts: make the <p> a <div>");
    expect(err("<p><b><ul><li>x</li></ul></b></p>")).toContain("HTML ends the <p> around it where a <ul> starts");
    expect(err("<h1><h2>x</h2>{y}</h1>")).toContain("a heading cannot hold another");
    expect(err("<ul><li><div><li>x</li></div></li></ul>")).toContain("HTML ends a <li> around it where another starts");
    // what HTML keeps: no error
    for (const ok of [
      "<table><caption>c</caption><colgroup><col /></colgroup><thead><tr><th>h</th></tr></thead><tbody><tr><td>a</td></tr></tbody></table>",
      "<p><span>a</span><b>b</b></p>",
      "<svg><a href=\"#\"><a href=\"#2\"><text>x</text></a></a></svg>",
      "<select><option>a</option></select>",
      "<p><Block /></p>",
      "<ul><li><ul><li>x</li></ul></li></ul>",
      "<p><button><div>x</div></button></p>",
      "<dl><dd><dl><dt>x</dt></dl></dd></dl>",
    ])
      expect(err(ok)).toBe(null);
  });

  test("JSX text whitespace follows the JSX rules", () => {
    const out = compile("const el = <p>\n  hello\n  world   \n  <b>!</b>\n</p>;");
    expect(templates(out)).toEqual(["<p>hello world<b>!"]);
    const merged = compile("const el = <p>a{/* note */}b</p>;");
    expect(templates(merged)).toEqual(["<p>ab"]);
    // whitespace on one line between expressions is kept as it is
    expect(templates(compile("const el = <p>{a} {b}</p>;"))).toEqual(["<p><!> <!>"]);
  });

  test("JSX text: the whitespace and line breaks Bun's JSX takes (a no-break space, \\v, U+2028) give the same text (#166)", () => {
    const bun = new Bun.Transpiler({ loader: "tsx" });
    for (const text of ["a\u00a0\n b", "a\u2028b", "a\v\n b", "a\n\u3000b", "a\n\u00a0\nb", "a \u00a0b", "\u00a0a\u00a0", "a\u200b\n b", "a\tb"]) {
      const theirs = bun.transformSync(`const x = <p>${text}</p>;`);
      const lit = /("(?:[^"\\]|\\.)*")/.exec(theirs.slice(theirs.indexOf('"p"') + 3))![1]!;
      const expected = new Function(`return ${lit}`)() as string;
      const html = templates(compile(`const el = <p>${text}</p>;`))[0]!;
      expect([text, html]).toEqual([text, `<p>${expected}`]);
    }
  });

  test("static attributes: boolean, class/for and quoting", () => {
    const out = compile(`const el = <label class="x" for="i"><input disabled title='say "hi"' /></label>;`);
    expect(templates(out)).toEqual(['<label class=x for=i><input disabled title="say &quot;hi&quot;">']);
  });

  test("on: with a DOM event's name is a build error naming its prop; an app's own event stays", () => {
    expect(() => compile(`const el = <input on:focus={f} />;`)).toThrow("fk: <input on:focus>: use onFocus instead of on:focus (line 1)");
    expect(() => compile(`const el = <a on:keydown={f} />;`)).toThrow("use onKeyDown instead of on:keydown");
    const out = compile(`const el = <div on:cart-add={f} on:custom={g} />;`);
    expect(out).toContain('_$listen(r, "cart-add", v(0))');
    expect(out).toContain('_$listen(r, "custom", v(1))');
  });

  test("className, classList and htmlFor on an element are build errors naming HTML's name; a component's prop is its own", () => {
    expect(() => compile(`const el = <label\n  className="x" />;`)).toThrow("fk: <label className>: use class instead of className (line 2)");
    expect(() => compile(`const el = <p classList={{ a: b }} />;`)).toThrow("use class (it takes an object: class={{ active: on.value }}) instead of classList");
    expect(() => compile(`const el = <label htmlFor="i" />;`)).toThrow("use for instead of htmlFor");
    expect(() => compile(`const el = <Button className="x" />;`)).not.toThrow();
  });

  test("a component's setting with a value fk does not read, or on an element where it does nothing, is a build error with the fix", () => {
    const fails = (jsx: string, fix: string) => expect(() => compile(`const el = ${jsx};`)).toThrow(fix);
    fails(`<div popover={p} data-popover="manul" />`, `fk: <div> (line 1): data-popover takes "manual" (HTML's popover="manual": a click outside and Esc leave it open), and got "manul"`);
    fails(`<div popover="auto" data-popover="manual" />`, `write popover="manual" alone`);
    fails(`<div data-popover="manual" />`, "data-popover goes on the popover or the menu (popover={…} or menu={…}) it keeps open");
    fails(`<button shows={t} data-delay="200">B</button>`, "data-delay goes on the tip (tooltip={…}), not on what it describes (shows={…})");
    fails(`<span tooltip={t} data-delay="2s" />`, `data-delay is the tip's wait on hover in ms (a number, 0 or more, under 2³¹: about 24 days; data-delay="200"), and got "2s"`);
    fails(`<span tooltip={t} data-delay="" />`, `and got ""`);
    fails(`<span tooltip={t} data-delay="Infinity" />`, `and got "Infinity"`);
    fails(`<span tooltip={t} data-delay="3000000000" />`, `and got "3000000000"`);
    fails(`<span tooltip={t} data-delay />`, `and got ""`);
    fails(`<div>\n<button tab={v} value="a" data-activation="manual">A</button></div>`, `fk: <button> (line 2): data-activation goes on the list that holds the tabs (the element around the tab={…} buttons), not on a tab`);
    fails(`<div data-activation="on"><button tab={v} value="a">A</button></div>`, `data-activation takes "manual" (the arrows move the focus, Enter or Space selects), and got "on"`);
    fails(`<li option={c} value="a" aria-orientation="horizontal">A</li>`, "aria-orientation goes on the list (listbox={…}, or the element around the tab={…} buttons), not on an option");
    fails(`<div popover={p} data-popover={m} />`, `data-popover is read once, as the popover is made (the server writes popover="manual"): write it as a string, data-popover="manual"`);
    // with a spread, where the component's attribute is cannot be known: only the value is checked
    fails(`<span {...tip} data-delay="2s" />`, `and got "2s"`);
    // where they belong, and as expressions (read at runtime): fine; a component's props are its own
    for (const ok of [
      `<div popover={p} data-popover="manual" />`,
      `<div menu={m} data-popover="manual" />`,
      `<span tooltip={t} data-delay="0" />`,
      `<span tooltip={t} data-delay={ms} />`,
      `<div data-activation="manual"><button tab={v} value="a">A</button></div>`,
      `<ul listbox={c} aria-orientation="horizontal" />`,
      `<div role="toolbar" aria-orientation="vertical" />`,
      `<Tip data-delay="soon" />`,
      `<span {...tip} data-delay="200" />`,
      `<div {...pop} data-popover="manual" />`,
      `<button {...t} data-activation="manual" />`,
    ])
      expect(() => compile(`const el = ${ok};`)).not.toThrow();
  });

  test("DOM properties are always set at runtime", () => {
    const out = compile(`const el = <input value="x" />;`);
    expect(templates(out)).toEqual(["<input>"]);
    expect(out).toContain('_$property(r, "value", v(0))');
  });

  test("prop kinds are resolved at compile time", () => {
    const out = compile(`const el = <a class={c} title={t} onClick={f} onMouseEnter={g} on:custom={h} style={s}>x</a>;`);
    expect(out).toContain('_$attr(r, "title", v(1))');
    expect(out).toContain('_$on(r, "$$click", v(2))');
    expect(out).toContain('_$listen(r, "mouseenter", v(3))');
    expect(out).toContain('_$listen(r, "custom", v(4))');
    expect(out).toContain("_$delegate(\"click\");");
    // <a> can be SVG: only `class` depends on the namespace, so only it stays generic
    expect(out).toContain('_$prop(r, "class", v(0), _s)');
    expect(out).toContain('_$prop(r, "style", v(5), _s)');
    const div = compile(`const el = <div class={c} style={s} />;`);
    expect(div).toContain("_$class(r, v(0))");
    expect(div).toContain('_$prop(r, "style", v(1), false)');
    const svg = compile(`const el = <svg class={c} />;`);
    expect(svg).toContain('_$attr(r, "class", v(0))');
  });

  test("destructured component props are rewritten as reads of the props object", () => {
    const out = compile(`function User({ name, age = 18, id: uid }: P) { const o = { name }; return <p title={name}>{age} {uid}</p>; }`);
    expect(out).toContain("function User(_$p: P) { const o = { name: _$p.name };");
    expect(out).toContain("_$i === 0 ? (_$p.name) : _$i === 1 ? ((_$p.age === undefined ? (18) : _$p.age)) : (_$p.id)");
    // arrow components, with an expression body that ends where the expression ends
    const arrow = compile(`const Card = ({ title }) => <h2>{title}</h2>;\nconst t = title;`);
    expect(arrow).toContain("const Card = (_$p) => _$tpl(");
    expect(arrow).toContain("const t = title;");
    // properties, object keys and other functions' names are left alone
    const keys = compile(`const A = ({ x }) => { const o = { x: 1 }; return <i>{o.x + x}</i>; };`);
    expect(keys).toContain("const o = { x: 1 }");
    expect(keys).toContain("(o.x + _$p.x)");
    expect(compile(`function lower({ a }) { return a; }`)).toBe(`function lower({ a }) { return a; }`);
  });

  test("the helpers come from fk/internal (the server's from fk/internal/server-dom), never fk's API", () => {
    expect(compile(`const a = <p>{x.value}</p>;`)).toMatch(/;import \{ [^}]*\$tpl as _\$tpl[^}]* \} from "fk\/internal";/);
    expect(compile(`const a = <p>{x.value}</p>;`, { ssr: true })).toMatch(/;import \{ [^}]*\} from "fk\/internal\/server-dom";/);
  });

  test("fk's control flow components get live props as thunks, not getters", () => {
    const out = compile(`import { Match, For as Each } from "fk";\nconst a = <Match when={x.value}>{y.value}</Match>;\nconst b = <Each each={list.value} by={k.f}>{(r) => r}</Each>;`);
    expect(out).toContain("$$: { children: () => (y.value), when: () => (x.value) }");
    expect(out).toContain("$$: { each: () => (list.value), by: () => (k.f) }");
    expect(out).not.toContain("get when()");
    // the same names from elsewhere, or with a spread (its `when` must win), keep getters
    expect(compile(`import { Match } from "./ui";\nconst a = <Match when={x.value} />;`)).toContain("get when()");
    expect(compile(`const Match = (p) => p.when;\nconst a = <Match when={x.value} />;`)).toContain("get when()");
    expect(compile(`import { Match } from "fk";\nconst a = <Match {...p} when={x.value} />;`)).toContain("get when()");
    // static props stay plain
    expect(compile(`import { Match } from "fk";\nconst a = <Match when={true}>x</Match>;`)).not.toContain("$$");
  });

  test("<For by=\"index\"> is the index list, compiled; a key function or another For stays For", () => {
    const out = compile(`import { For } from "fk";\nconst a = <For each={names.value} by="index">{(n) => <li>{n.value}</li>}</For>;`);
    expect(out).toContain("_$c(_$Index, {");
    expect(out).not.toContain('by: "index"');
    expect(compile(`import { For } from "fk";\nconst a = <For each={names.value} by="index">{(n) => n}</For>;`, { ssr: true })).toContain("_$c(_$Index, {");
    expect(compile(`import { For } from "fk";\nconst a = <For each={rows.value} by={(r) => r.id}>{(r) => r}</For>;`)).toContain("_$c(For, {");
    expect(compile(`import { For } from "./ui";\nconst a = <For each={x} by="index">{(n) => n}</For>;`)).toContain("_$c(For, {");
  });

  test("...rest: a second parameter with the other props, getters kept", () => {
    const out = compile(`const A = ({ a, b: c, ...rest }) => <i {...rest}>{a}{c}</i>;`);
    expect(out).toContain('const A = (_$p, rest = _$rest(_$p, ["a","b"])) =>');
    expect(out).not.toContain("({ a");
    const typed = compile(`function B({ x, ...others }: Props) { return <i>{x}</i>; }`);
    expect(typed).toContain('function B(_$p: Props, others = _$rest(_$p, ["x"]))');
    // rest must be last, and once
    const warnings: string[] = [];
    compile(`const C = ({ ...r, a }) => <i>{a}</i>;`, { warn: (m) => warnings.push(m) });
    expect(warnings.length).toBe(1);
  });

  test("destructuring it cannot keep live is left as written, with a warning", () => {
    const cases = [
      `const A = ({ a: { b } }) => <i>{b}</i>;`,
      `const A = ({ a }) => { let a2 = a; const a = 1; return <i>{a}</i>; };`,
      `const A = ({ a }) => <i>{[1].map((a) => a)}</i>;`,
      `const A = ({ a }) => { a = a + 1; return <i>{a}</i>; };`,
    ];
    for (const src of cases) {
      const warnings: string[] = [];
      const out = compile(src, { warn: (m) => warnings.push(m) });
      expect(out).toContain("({ a");
      expect(warnings.length).toBe(1);
      expect(warnings[0]).toContain("fk: A destructures props");
    }
  });

  test("warns about a destructured prop read once, outside JSX and functions", () => {
    const once = (src: string) => {
      const warnings: string[] = [];
      compile(src, { warn: (m) => warnings.push(m) });
      return warnings.filter((w) => w.includes("once, outside JSX")).length;
    };
    for (const src of [
      `function U({ name }) { const up = name.toUpperCase(); return <p>{up}</p>; }`,
      `const U = ({ name }) => { const up = name.toUpperCase(); return <p>{up}</p>; };`,
      `function U({ name }: P): any { if (name) log(); return <p/>; }`,
      `function U({ name }) { const s = signal(name); return <p>{s}</p>; }`,
      `function U({ name }) { const f = () => 1; const up = name.x; return <p>{up + name}</p>; }`,
    ])
      expect(once(src)).toBe(1); // once per prop
    for (const src of [
      `function U({ name }) { return <p>{name.toUpperCase()}</p>; }`,
      `function U({ name }) { const up = () => name.toUpperCase(); return <p>{up()}</p>; }`,
      `function U({ name }) { const up = memo(() => name.toUpperCase()); return <p>{up}</p>; }`,
      `function U({ name }) { function f(): string { return name; } return <p onClick={f}/>; }`,
      `function U({ name }) { const o = { get x() { return name; } }; return <p/>; }`,
      `function U({ name }) { onMount(() => { log(name); }); return <p/>; }`,
      `function U({ name }) { const l = items.map((i) => i + name); return <p/>; }`,
      `function U({ name }) { const s = untrack(() => name); return <p/>; }`,
      `function U({ id }) { const r = resource(version, (v) => api(id, v)); return <p>{r}</p>; }`,
      `const U = ({ name }) => <p>{name}</p>;`,
    ])
      expect(once(src)).toBe(0);
  });

  test("svg: roots, svg-only fragments and ambiguous tags", () => {
    expect(compile(`const a = <svg><circle r="1" /></svg>;`)).toContain(`_$template("<svg><circle r=1></circle></svg>", 0, 2)`);
    expect(compile(`const b = <g><rect /></g>;`)).toContain(`_$template("<g><rect></rect></g>", 1, 2)`);
    expect(compile(`const c = <a href="#">x</a>;`)).toContain(`, 2, 1)`);
  });

  test("keeps the line numbers of the original code", () => {
    const src = "const a = (\n  <div>\n    <b>{x}</b>\n  </div>\n);\nconst after = 1;\n";
    const out = body(compile(src));
    expect(out.split("\n").length).toBe(src.split("\n").length);
    expect(out.split("\n").findIndex((l) => l.includes("const after"))).toBe(5);
  });

  test("without semicolons, an arrow component's expression ends at its line: the code after it is not its body (#276)", () => {
    const parses = (code: string) => new Bun.Transpiler({ loader: "tsx" }).transformSync(code);
    const warnings: string[] = [];
    const out = (src: string) => {
      const c = compile(src, { warn: (w) => warnings.push(w) });
      expect(() => parses(c)).not.toThrow();
      return body(c);
    };
    const badge = "const Badge = ({ label }) => <span>{label}</span>\n";
    expect(out(`let label = "x"\n${badge}console.log(label)\n`)).toContain("\nconsole.log(label)\n");
    expect(out(`let label = "x"\n${badge}if (label) go(label)\n`)).toContain("\nif (label) go(label)\n");
    expect(out(`${badge}type X = { a: 1\n label: 2 }\n`)).toContain("\n label: 2 }");
    expect(out(`${badge}interface Props { size: number\n label: string }\n`)).toContain("\n label: string }");
    expect(out(`${badge}list.forEach((label) => go(label))\n`)).toContain("list.forEach((label) => go(label))");
    expect(out(`${badge}!label && go()\n`)).toContain("\n!label && go()");
    // past a comment too
    expect(out(`${badge}/* next */ go(label) // it\ngo(label)\n`)).toContain("/* next */ go(label) // it\ngo(label)");
    // a ternary's last branch ends there, the call after it is the module's
    const ternary = out("const A = ({ x }) => x ? <a>1</a> : <b>2</b>\ngo(1)\n");
    expect(ternary).toContain("_$if(() => ( _$p.x )");
    expect(ternary).toMatch(/\)\)\n?go\(1\)\n$/);
    // a comment after it (or at the module's end) leaves it live; so does one inside it (#421)
    for (const end of ["// next\ngo(1)\n", " // it\ngo(1)", "// last", "/* last\n*/\ngo(1)"]) expect(out(`const A = ({ x }) => x ? <a>1</a> : <b>2</b>${end.startsWith(" ") ? "" : "\n"}${end}`)).toContain("_$if(() => ( _$p.x )");
    expect(out("const A = ({ x }) => x // why\n ? <a>1</a> : <b>2</b>\n")).toContain("_$if(() => ( _$p.x // why\n )");
    // one going on past the line: still its body
    expect(out("const A = ({ a, b }) =>\n  a\n    ? <i>{b}</i>\n    : typeof\n b\n")).not.toMatch(/[^.$\w]b\n/);
    expect(out("const A = ({ a, b }) => a\n  && b\n;const K = () => <i />;\n")).toContain("&& _$p.b");
    expect(out("const A = ({ a, b }) => a\n  in b\n;const K = () => <i />;\n")).toContain("in _$p.b");
    expect(out("const A = ({ a, b }) => a\n  .map(b)\n;const K = () => <i />;\n")).toContain(".map(_$p.b)");
    expect(out("const A = ({ a, b }) => a\n  != b\n;const K = () => <i />;\n")).toContain("!= _$p.b");
    expect(warnings).toEqual([]);
  });

  test("a comment or a second pair of parentheses changes nothing: a returned ternary is live, its lines kept (#421)", () => {
    const parses = (code: string) => new Bun.Transpiler({ loader: "tsx" }).transformSync(code);
    const ifs = (src: string) => {
      const [dom, ssr] = [false, true].map((ssr) => {
        const c = compile(`${src}\nconst after = 1;`, { ssr });
        expect(() => parses(c)).not.toThrow();
        expect(body(c).split("\n").findIndex((l) => l.includes("const after"))).toBe(src.split("\n").length);
        return body(c).split("_$if(").length - 1;
      });
      // (the browser and the server alike, or hydration finds other regions)
      expect(ssr).toBe(dom!);
      return dom;
    };
    const t = "p.a ? <b/> : <i/>";
    for (const e of [
      `(\n// c\n${t})`,
      `/* c */ (${t})`,
      "p.a // c, d = (\n ? <b/> : <i/>",
      "p.a ? <b/> // it's\n : <i/>",
      "p.a ? ( // c\n <b/>) : <i/>",
      `(${t} // c\n)`,
      `${t} // c\n`,
      "p.list.some((x) => // c\n x.on) ? <b/> : <i/>",
      `((${t}))`,
      `(( // c\n (${t}) /* d */ ) // e\n)`,
      `((${t}) as any)`,
      `((${t})) as unknown as Map<string, X<1>[]> | null`,
    ]) {
      expect(ifs(`const A = (p) => { return ${e}; };`)).toBe(1);
      expect(ifs(`function A(p) { return ${e}\n}`)).toBe(1);
      expect(ifs(`const A = (p) => ${e};`)).toBe(1);
      expect(ifs(`const A = () => <For each={x}>{(p) => ${e}}</For>;`)).toBe(1);
      expect(ifs(`const A = (p) => <p>{${e}}</p>;`)).toBe(1);
    }
    expect(ifs(`const A = (p) => // c\n (${t});`)).toBe(1);
    expect(ifs(`const A = (p) => /* c */ { return ${t}; };`)).toBe(1);
    // an operator after the parentheses reads what they give, which a $if's function is not
    for (const e of ["((p.a && <b/>)) || <i/>", "((p.a && <b/>) as any) || <i/>", "((p.a && <b/>)) as any ?? <i/>", "((p.a && <b/>) || <i/>)", "((p.a && <b/>)) ? 1 : 2", "((p.a && <b/>)) in x"]) {
      expect(ifs(`const A = (p) => { return ${e}; };`)).toBe(0);
      expect(ifs(`const A = (p) => <p>{${e}}</p>;`)).toBe(0);
    }
    // a `return` alone on its line returns nothing: the next line is no part of it
    expect(ifs("const A = (p) => { if (p.x) return // c\n p.a && show(<b/>)\n return <i/>; };")).toBe(0);
  });

  test("a .map over a live list with // comments in it is a For (#421)", () => {
    const list = (e: string) => {
      const c = compile(`const A = (p) => <p>{${e}}</p>;`);
      expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(c)).not.toThrow();
      return c.includes("_$c(_For, {");
    };
    expect(list("// the rows\n p.items.map((t) => <b>{t}</b>)")).toBe(true);
    expect(list("p.items // any?\n .map((t) => <b>{t}</b>)")).toBe(true);
    expect(list("p.items.map((t // one, (two\n ) => // t.value\n <b>{t}</b> // it\n)")).toBe(true);
    // what is said in a comment does not hide an index parameter
    expect(list("p.items.map((t // one (\n , i) => <b>{t}{i}</b>)")).toBe(false);
    expect(list("ITEMS // .value\n .map((t) => <b>{t}</b>)")).toBe(false);
  });

  test("a root left as JSX (<noscript>, <template>, an <iframe> or a void element with children): no position mark left in it (#277)", () => {
    for (const src of [
      "const A = () => <noscript><Comp x={a} /></noscript>;",
      "const A = () => <template><p>{x}</p></template>;",
      "const A = () => <iframe><b>{x}</b></iframe>;",
      "const A = () => <div children={y}><Comp x={a}>{b}</Comp></div>;",
      "const A = () => (\n  <noscript>\n    <Comp\n      x={a}\n    />\n  </noscript>\n);\nconst after = 1;",
    ])
      for (const ssr of [false, true]) {
        const out = compile(src, { ssr });
        expect(out).not.toMatch(/[\uE000\uE001]/);
        expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(out)).not.toThrow();
        // the code after it at its line
        if (src.includes("after")) expect(out.split("\n")[7]).toContain("const after = 1;");
      }
  });

  test("a generic's <T> read as an element first: what comes after it is no error, its warnings said once (#279)", () => {
    const warnings: string[] = [];
    const c = (src: string) => compile(src, { warn: (w) => warnings.push(w) });
    expect(c('type F = <T>(x: T) => T;\n// React writes <label htmlFor="x"> here\nexport const A = () => <p />;\n')).toContain("_$tpl(");
    expect(c("const id = <T extends object>(x: T) => x; // <div className='a'>\nexport const A = () => <p />;\n")).toContain("_$tpl(");
    expect(c("type F = <T>(x: T) => T;\n// <button on:click={x}> <p data-popover='x'>\nexport const A = () => <p />;\n")).toContain("_$tpl(");
    // a build error in JSX inside the guess
    expect(c("type F = <T>(x: T) => T;\nconst s = '{<p><div>x</div></p>}';\nexport const A = () => <p />;\n")).toContain("_$tpl(");
    expect(warnings).toEqual([]);
    c("type F = <T>(x: T) => T;\nexport function A() { if (on.value) return <a />; return <b />; }\n");
    expect(warnings.length).toBe(1);
    // in JSX, still errors, at any depth
    expect(() => c('const A = () => <label htmlFor="x" />;')).toThrow("use for instead of htmlFor (line 1)");
    expect(() => c('const A = () => <div>{a ? <p className="x">1</p> : null}</div>;')).toThrow("use class instead of className");
    expect(() => c("const A = () => <div>{a ? <p><div>x</div></p> : null}</div>;")).toThrow("<div> in a <p>");
  });

  test("destructured props: a type's keys on lines of their own (no `;`), a readonly one, are keys, not reads (#293)", () => {
    const warnings: string[] = [];
    const out = (src: string) => {
      const c = compile(src, { warn: (w) => warnings.push(w) });
      expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(c)).not.toThrow();
      return body(c);
    };
    const card = (inside: string) => out(`function Card({ title }) {\n  ${inside}\n  return <p>{title}</p>;\n}`);
    expect(card("let x: { a: number\n    title: string } = null!;")).toContain("\n    title: string }");
    expect(card("interface X {\n    a: Array<string>\n    title: string\n  }")).toContain("\n    title: string\n");
    expect(card("type X = {\n    a: { b: 1 } // why\n    title?: string\n  };")).toContain("\n    title?: string\n");
    expect(card("type X = { readonly title: string };")).toContain("{ readonly title: string }");
    expect(card("type X = {\n    a: 1\n    readonly title: string\n  };")).toContain("\n    readonly title: string\n");
    expect(warnings).toEqual([]);
    // a ternary's branch on its line is a read
    const read = (e: string) => out(`function Card({ title, a }) { return <p>{() => ${e}}</p>; }`);
    expect(read("a ?\n title : 1")).toContain("_$p.title : 1");
    expect(read("a ? 1 >\n title : 1")).toContain("_$p.title : 1");
    expect(read("a ? typeof\n title : 1")).toContain("_$p.title : 1");
  });

  test("destructured props of a generic component, or with a default object: live as any other's (#294)", () => {
    const warnings: string[] = [];
    const out = (src: string) => {
      const c = compile(src, { warn: (w) => warnings.push(w) });
      expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(c)).not.toThrow();
      return body(c);
    };
    expect(out("function Card<T>({ title }: { title: T }) { return <p>{title}</p>; }")).toContain("function Card<T>(_$p: { title: T })");
    expect(out("export default function Card<T extends { a: 1 }>({ title }: P<T>) { return <p>{title}</p>; }")).toContain("(_$p.title)");
    expect(out("export default function <T>({ title }: P<T>) { return <p>{title}</p>; }")).toContain("(_$p.title)");
    expect(out("const List = <T,>({ items }: P<T>) => <p>{items}</p>;")).toContain("const List = <T,>(_$p: P<T>) =>");
    expect(out("export const List = <T extends Map<string, 1>>({ items }: P<T>) => <p>{items}</p>;")).toContain("(_$p.items)");
    expect(out("function Card({ title } = {}) { return <p>{title}</p>; }")).toMatch(/function Card\(_\$p\s*= \{\}\)/);
    expect(out("const Card = ({ title, ...rest } = {}) => <p {...rest}>{title}</p>;")).toContain("(_$p.title)");
    // its ternary live too, its props by their name as well
    expect(body(compile("function Gate<T>({ on }: P<T>) { return on ? <a /> : <b />; }"))).toContain("_$if(() => ( _$p.on )");
    expect(out("const Gate = <T,>(p: P<T>) => p.on ? <a /> : <b />;")).toContain("_$if(() => ( p.on )");
    expect(warnings).toEqual([]);
    // a pattern fk cannot rewrite: said, as for any other
    out("function Card<T>({ a: { b } }: P<T>) { return <p>{b}</p>; }");
    expect(warnings.length).toBe(1);
    // no component: a comparison, JSX with parentheses in it
    expect(out("const A = <b>({'x'})</b>;\nconst B = () => <i />;")).toContain("const A = _$tpl(");
  });

  test("every element HTML ends a <p> at is a build error in one (<search>, <center>, <summary>…) (#295)", () => {
    for (const tag of ["search", "center", "dir", "summary", "listing"])
      expect(() => compile(`const A = () => <p><${tag}>{x}</${tag}>{y}</p>;`)).toThrow(`HTML ends the <p> where a <${tag}> starts`);
    expect(compile("const A = () => <div><search>{x}</search>{y}</div>;")).toContain("<search></search>");
  });

  test("a carriage return written `&#13;` stays one: HTML reads a raw one as a line break (#296)", () => {
    const src = 'const A = () => <p title="a&#13;b" class="&#xD;">x&#13;y</p>;';
    const html = '<p title="a&#13;b" class="&#13;">x&#13;y';
    expect(templates(compile(src))).toEqual([html]);
    expect(compile(src, { ssr: true })).toContain("x&#13;y");
    // a file's own CRLF is a line break, as before
    expect(templates(compile('const A = () => <p title="a\r\nb">x</p>;'))).toEqual(['<p title="a\r\nb">x']);
  });

  test("a string of the app's that looks like fk's position marks stays as written (#297)", () => {
    for (const text of ["\uE0001:9\uE001 hi", "\uE000", "\uE000\uE0001:9\uE001"]) {
      const out = compile(`const A = () => <p>{"${text}" + a}{b}</p>;`);
      expect(out).toContain(`("${text}" + a)`);
      expect(out).toContain("(b)");
    }
  });

  test("a branch in parentheses whose value is read (`(a && <X />) || <Y />`) stays as written; one that is all of its body is kept (#424)", () => {
    const branch = "(p.a && <b />)";
    // where the scanner opens parentheses: a child, a function in one, a row, a render prop, a component's body and its return
    const places: ((code: string) => string)[] = [
      (code) => `const A = (p) => <p>{${code}\n}</p>;`,
      (code) => `const A = (p) => <p>{() => ${code}\n}</p>;`,
      (code) => `const A = (p) => <p>{p.l.map((t) => ${code}\n)}</p>;`,
      (code) => `const A = (p) => <For each={p.l}>{(t) => ${code}\n}</For>;`,
      (code) => `const A = (p) => <Show row={(t) => ${code}\n} />;`,
      (code) => `const A = (p) => ${code}\n`,
      (code) => `function A(p) { return ${code}\n}`,
    ];
    const kept = (code: string) =>
      places.flatMap((place) => [false, true].map((ssr) => body(compile(place(code), { ssr })))).map((out) => /_\$if\(\(\) => \(\s*p\.a\s*\)/.test(out));
    const all = (v: boolean) => Array(places.length * 2).fill(v);
    const read = [
      "|| <i />", "?? <i />", "&& 1", "? 1 : 2", "=== null", "!== null", "!= null", "== null", "+ 1", "instanceof X", "in x", ".x", "?.x", "[0]", "(1)", "`x`",
      // past comments, lines and types
      "/* c */ || <i />", "// c\n || <i />", "\n || <i />", "! || <i />", "as any || <i />", "as A | B ?? <i />", "satisfies A & B && 1", "as A.B<C>[] ? 1 : 2",
      "as { a: 1; b: 2 } === null", "as () => void || <i />", "as unknown as T\n || <i />",
    ];
    for (const after of read) expect([after, kept(`${branch} ${after}`)]).toEqual([after, all(false)]);
    const whole = [
      "", "/* c */", "// c", "!", "as any", "as A | B", "as\n | A\n | B", "as JSX.Element[] | null", "as { a: 1; b: 2 }", "as (x: X) => T", "as <T>(x: T) => T", `as "a" | 'b'`,
      "as typeof x[number]", `as import("fk").Child`, "satisfies Map<string, X[]>", "as unknown as T", "! as T // c",
    ];
    for (const after of whole) expect([after, kept(`${branch} ${after}`)]).toEqual([after, all(true)]);
    // ended by what is around it: the next statement, a `;`, another argument, a ternary's `:`
    const out = (src: string) => body(compile(src));
    for (const end of ["\ngo(1)", " as T\ngo(1)", " as T\nnew Go()", " // c\nconst b = 1", ";[1].at(0)"]) expect(out(`const A = (p) => ${branch}${end}`)).toContain("_$if(() => (p.a )");
    expect(out("const A = (p) => <p>{p.l.map((u) => (u.a && <b />), this)}</p>;")).toContain("_$if(() => (u.a )");
    expect(out("const A = (p) => <p>{p.c ? (u) => (u ? <b /> : <i />) : d}</p>;")).toContain("_$if(() => (u )");
    // as a test, its own branch is the one kept
    expect(out(`const A = (p) => <p>{${branch} && <i />}</p>;`)).toContain("_$if(() => ((p.a && ");
    expect(out(`function A(p) { return ${branch} ? <i /> : <u />; }`)).toMatch(/return _\$if\(\(\) => \( \(p\.a && /);
    // parentheses around the whole
    expect(out(`const A = (p) => <p>{(${branch} || <i />)}</p>;`)).not.toContain("_$if(");
  });

  test("a prop read by a returned branch whose value is read (`(a && <X />) || <Y />`) is read once: a warning (#424)", () => {
    const warned = (src: string) => {
      const w: string[] = [];
      compile(src, { warn: (x) => w.push(x) });
      return w.length;
    };
    expect(warned("function A({ on }) { return (on && <b />) || <i />; }")).toBe(1);
    expect(warned("function A({ on }) { return (on && <b />) ? <i /> : <u />; }")).toBe(0);
    expect(warned("function A({ on }) { return (on && <b />); }")).toBe(0);
  });

  test("a prop read in a returned ternary or `&&` of JSX is live: no warning that it is read once (#303)", () => {
    const warned = (src: string) => {
      const w: string[] = [];
      compile(src, { warn: (m) => w.push(m) });
      return w.length;
    };
    expect(warned("function Gate({ on }) { return on ? <a /> : <b />; }")).toBe(0);
    expect(warned("const Gate = ({ on, off }) => { return on && !off && <b />; };")).toBe(0);
    expect(warned("function Gate({ on }) { return (on ? <a /> : <b />); }")).toBe(0);
    // read once: before the return (the same prop, live in it), or returned with no JSX to keep
    expect(warned("function Gate({ on }) { const x = on ? 1 : 2; return on ? <a>{x}</a> : <b />; }")).toBe(1);
    expect(warned("function Gate({ on }) { return on ? 1 : 2; }; const A = () => <i />;")).toBe(1);
    expect(warned("function Gate({ on }) { if (a) { return on ? <a /> : <b />; } const x = on; return <b>{x}</b>; }")).toBeGreaterThan(0);
  });

  test("destructured props with comments, or a bracket or a quote in one, in their type or in a string of it: live (#320)", () => {
    const warnings: string[] = [];
    const out = (src: string) => {
      const c = compile(src, { warn: (w) => warnings.push(w) });
      expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(c)).not.toThrow();
      return body(c);
    };
    const both = out("function User({\n  name, // the user's name\n  /* its size, (in px */ size = 2, // }\n}: P) {\n  return <p>{name}{size}</p>;\n}");
    expect(both).toContain("(_$p.name)");
    expect(both).toContain("_$p.size === undefined ? (2) : _$p.size");
    for (const header of [
      "{ name /* shown */ }",
      "{ name // shown\n }",
      "/* the props */ { name }",
      "// the user's\n { name }",
      "{ name } /* ) */ : P",
      "{ name }: { /** 1) the name */ name: string }",
      "{ name }: { name: string // it's\n }",
      "{ name }: { name: 'a)' | \"(\" }",
      "{ name, url = 'http://x' }: P",
      "{ name, re = /[/]\\/\\/'/ }: P",
    ]) {
      expect(out(`function User(${header}) { return <p>{name}</p>; }`)).toContain("(_$p.name)");
      expect(out(`const User = (${header}) => <p>{name}</p>;`)).toContain("(_$p.name)");
      // its ternary live too
      expect(out(`const User = (${header}) => name ? <a /> : <b />;`)).toContain("_$if(() => ( _$p.name )");
    }
    expect(out("function User({ name, url = 'http://x' }) { return <p>{url}</p>; }")).toContain("('http://x')");
    expect(out("function User({ /* a */ name, ...rest /* b */ }) { return <p {...rest}>{name}</p>; }")).toContain('_$rest(_$p, ["name"])');
    expect(warnings).toEqual([]);
  });

  test("invalid or ambiguous JSX is left for Bun to handle", () => {
    const generic = "const f = <T,>(x: T) => x;";
    expect(compile(generic)).toBe(generic);
    const unclosed = "const el = <div>oops;";
    expect(compile(unclosed)).toBe(unclosed);
  });

  test("a regex right after the condition of if/while is a regex", () => {
    for (const re of ["/<b>/", '/"/', "/[{]/", "/'/"]) {
      const src = `function g(x, s) { if (x) ${re}.test(s); while (x) ${re}.test(s); return <p>{s}</p>; }`;
      const out = compile(src);
      expect(out).toContain(`if (x) ${re}.test(s); while (x) ${re}.test(s); return _$tpl(`);
    }
  });

  test("a non-null assertion before `/` is a division, a prefix `!` before `/` a regex", () => {
    for (const expr of ["`x(${a! / b})`", "a! / b", "a!.b! / c", "r[0]! / m", "f()! / m", "!/<b>/.test(s)", "a != /<b>/"]) {
      const src = `const f = (a, b, c, r, m, s) => ${expr};\nexport const A = () => <p>{1}</p>;`;
      const out = compile(src);
      expect(out).toContain(`=> ${expr};`);
      expect(out).toContain("_$template(");
    }
  });

  test("a postfix `++`/`--` before `/` is a division, a prefix one before a regex", () => {
    for (const expr of ["`${i++ / 2}`", "`${i-- / 2}`", "i++ / 2", "a.b-- / c", "a + +/<b>/.source.length", "++i / 2"]) {
      const src = `const f = (a, c, i) => ${expr};\nexport const A = () => <p>{1}</p>;`;
      const out = compile(src);
      expect(out).toContain(`=> ${expr};`);
      expect(out).toContain("_$template(");
    }
    expect(compile("export const B = (p: any) => <p>{p.a++ / 2}</p>;")).toContain("_$template(");
  });
});

describe("a form posted with a file and no enctype: a warning", () => {
  const warned = (src: string) => {
    const w: string[] = [];
    compile(src, { warn: (m) => w.push(m) });
    return w;
  };
  test("said for a form the browser posts, with its line; not for one with enctype, sent from code, or with no file", () => {
    expect(warned(`const A = () => (\n<form method="post" action={up.url} onSubmit={(e) => { if (x) { y(); } }}>\n  <input name="f" type="file" />\n</form>);`)).toEqual([
      `fk: a <form method="post"> with a file input and no enctype (line 2): posted by the browser, it sends the file's name, not its bytes. Add enctype="multipart/form-data" to the <form>`,
    ]);
    for (const src of [
      `const A = () => <form method="post" action={up.url} enctype="multipart/form-data"><input type="file" name="f" /></form>;`,
      `const A = () => <form onSubmit={(e) => { e.preventDefault(); up(new FormData(e.currentTarget)); }}><input type="file" name="f" /></form>;`,
      `const A = () => <form method="post" action={a.url}><input name="t" /></form>;`,
    ])
      expect(warned(src)).toEqual([]);
    // once, for the browser's build: not again for the server's
    const w: string[] = [];
    compile(`const A = () => <form method="post"><input type="file" /></form>;`, { ssr: true, warn: (m) => w.push(m) });
    expect(w).toEqual([]);
  });
});

test("a parameter named as a destructured prop, with a type or a return type: redeclared, the build goes on (#326)", () => {
  const inner = [
    "const f = (title: string): string => title;",
    "function f(a: number, title?: string): string { return title! }",
    "const f = ({ title }: Q): string => title;",
    "const f = (...title: string[]): string => title[0]!;",
    "const o = { f(title: string): string { return title } };",
    "const f = xs.map((title): string => title);",
  ];
  for (const code of inner) {
    const warnings: string[] = [];
    const out = compile(`export function Card({ title }: P) { ${code} return <p>{title}</p>; }`, { warn: (w) => warnings.push(w) });
    expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(out)).not.toThrow();
    expect(out).toContain("{ title }: P");
    expect(warnings.join()).toContain("redeclares as a parameter");
  }
  // no parameter: a ternary's middle, live
  for (const code of ["a ? (title) : { x: 1 }", "a ? (title) : () => 1", "a ? g({ title }) : (x) => 1", "g(b, a ? title : 1)"])
    expect(compile(`export function Card({ title }: P) { const f = () => ${code}; return <p>{title}</p>; }`)).toContain("(_$p.title)");
});

test("a component typed with a function type or a ; in braces, or a generic's: its destructured props are live (#328)", () => {
  const heads = [
    "const Card: Component<{ onX: () => void; title: string }> = ({ title }) =>",
    "export const Card: (p: { title: string }) => unknown = ({ title }) =>",
    "const Card = <T extends (x: number) => void,>({ title }: P<T>) =>",
    "export default <T extends { a: () => void }>({ title }: P<T>) =>",
  ];
  for (const head of heads) expect(compile(`${head} <p>{title}</p>;`)).toContain("(_$p.title)");
  expect(compile("export function Card<T extends { a: () => void }>({ title }: P<T>) { return <p>{title}</p>; }")).toContain("(_$p.title)");
  expect(compile("const Card: Component<{ onX: () => void }> = async function ({ title }) { return <p>{title}</p>; };")).toContain("(_$p.title)");
  // no component: a value after another declaration
  expect(compile("let Size: number;\nconst f = ({ title }) => <p>{title}</p>;")).toContain("({ title })");
});

test("a <select> asks for the browser's choice again only when its template's options are not all of them, or not as they will be (#789)", () => {
  const asks = (jsx: string) => compile(`const A = (p) => ${jsx};`).includes("_$pick(");
  for (const jsx of [
    "<select>{p.list}<option>o</option></select>",
    "<select><Opt /><option>o</option></select>",
    '<select><optgroup label="g">{p.list}</optgroup><option>o</option></select>',
    '<select>{p.list}<optgroup label="g"><option>o</option></optgroup></select>',
    "<select><option disabled={p.off}>a</option><option>b</option></select>",
    '<select><optgroup label="g" disabled={p.off}><option>a</option></optgroup><option>b</option></select>',
    "<select><option {...p.a}>a</option><option>b</option></select>",
    "<div><select>{p.list}<option>o</option></select><p>{p.text}</p></div>",
  ])
    expect([jsx, asks(jsx)]).toEqual([jsx, true]);
  for (const jsx of [
    "<select><option>a</option>{p.list}</select>",
    "<select>{p.list}</select>",
    "<select><option>{p.text}</option><option>b</option></select>",
    "<select><option selected={p.on} value={p.v}>a</option><option>b</option></select>",
    "<div>{p.list}<select><option>a</option><option>b</option></select></div>",
    "<div><select>{p.list}</select><select><option>a</option><option>b</option></select></div>",
    '<div><input list="l" /><datalist id="l">{p.list}<option>o</option></datalist></div>',
  ])
    expect([jsx, asks(jsx)]).toEqual([jsx, false]);
});
