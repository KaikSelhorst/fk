import { describe, expect, test } from "bun:test";
import { compile } from "../src/compiler";

const body = (out: string) => out.slice(0, out.indexOf("\n;import"));
const templates = (out: string) => [...out.matchAll(/_\$template\((".*?"), (\d), (\d+)\)/g)].map((m) => JSON.parse(m[1]!));

describe("compiler", () => {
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
    expect(templates(out)).toEqual(['<div class="box" id="a"><b>hi</b> there</div>']);
    expect(body(out)).toBe("const el = _$tpl(_tmpl$1, null, null);");
  });

  test("dynamic parts become values evaluated in place", () => {
    const out = compile(`const el = <p title={t()} onClick={go}>{a} and {b}</p>;`);
    expect(templates(out)).toEqual(["<p><!> and <!></p>"]);
    expect(body(out)).toBe("const el = _$tpl(_tmpl$1, _wire$1, [t(), go, a, b]);");
  });

  test("components stay JSX, their intrinsic children are compiled", () => {
    const out = compile(`const el = <Show when={x}><div>yes</div></Show>;`);
    expect(body(out)).toBe("const el = <Show when={x}>{_$tpl(_tmpl$1, null, null)}</Show>;");
  });

  test("spread props are not compiled", () => {
    const src = `const el = <div {...props} class="a">x</div>;`;
    expect(compile(src)).toBe(src);
  });

  test("nesting the HTML parser would restructure is inserted at runtime", () => {
    const out = compile(`const el = <table><tr><td>a</td></tr></table>;`);
    expect(templates(out)).toEqual(["<tr><td>a</td></tr>", "<table></table>"]);
    const p = compile(`const el = <p>text<div>block</div></p>;`);
    expect(templates(p)).toEqual(["<div>block</div>", "<p>text<!></p>"]);
    const a = compile(`const el = <a href="#"><span><a href="#2">inner</a></span></a>;`);
    expect(templates(a)).toEqual(['<a href="#2">inner</a>', '<a href="#"><span></span></a>']);
  });

  test("JSX text whitespace follows the JSX rules", () => {
    const out = compile("const el = <p>\n  hello\n  world   \n  <b>!</b>\n</p>;");
    expect(templates(out)).toEqual(["<p>hello world<b>!</b></p>"]);
    const merged = compile("const el = <p>a{/* note */}b</p>;");
    expect(templates(merged)).toEqual(["<p>ab</p>"]);
    // whitespace on one line between expressions is kept as it is
    expect(templates(compile("const el = <p>{a} {b}</p>;"))).toEqual(["<p><!> <!></p>"]);
  });

  test("static attributes: boolean, className/htmlFor and quoting", () => {
    const out = compile(`const el = <label className="x" htmlFor="i"><input disabled title='say "hi"' /></label>;`);
    expect(templates(out)).toEqual(['<label class="x" for="i"><input disabled="" title="say &quot;hi&quot;"></label>']);
  });

  test("DOM properties are always set at runtime", () => {
    const out = compile(`const el = <input value="x" />;`);
    expect(templates(out)).toEqual(["<input>"]);
    expect(out).toContain('_$property(r, "value", v[0])');
  });

  test("prop kinds are resolved at compile time", () => {
    const out = compile(`const el = <a class={c} title={t} onClick={f} onMouseEnter={g} on:custom={h} style={s}>x</a>;`);
    expect(out).toContain('_$attr(r, "title", v[1])');
    expect(out).toContain('_$on(r, "$$click", v[2], "onClick")');
    expect(out).toContain('_$listen(r, "mouseenter", v[3], "onMouseEnter")');
    expect(out).toContain('_$listen(r, "custom", v[4], "on:custom")');
    expect(out).toContain("_$delegate(\"click\");");
    // <a> can be SVG: only `class` depends on the namespace, so only it stays generic
    expect(out).toContain('_$prop(r, "class", v[0], _s)');
    expect(out).toContain('_$prop(r, "style", v[5], _s)');
    const div = compile(`const el = <div class={c} style={s} />;`);
    expect(div).toContain("_$class(r, v[0])");
    expect(div).toContain('_$prop(r, "style", v[1], false)');
    const svg = compile(`const el = <svg class={c} />;`);
    expect(svg).toContain('_$attr(r, "class", v[0])');
  });

  test("svg: roots, svg-only fragments and ambiguous tags", () => {
    expect(compile(`const a = <svg><circle r="1" /></svg>;`)).toContain(`_$template("<svg><circle r=\\"1\\"></circle></svg>", 0, 2)`);
    expect(compile(`const b = <g><rect /></g>;`)).toContain(`_$template("<g><rect></rect></g>", 1, 2)`);
    expect(compile(`const c = <a href="#">x</a>;`)).toContain(`, 2, 1)`);
  });

  test("keeps the line numbers of the original code", () => {
    const src = "const a = (\n  <div>\n    <b>{x}</b>\n  </div>\n);\nconst after = 1;\n";
    const out = body(compile(src));
    expect(out.split("\n").length).toBe(src.split("\n").length);
    expect(out.split("\n").findIndex((l) => l.includes("const after"))).toBe(5);
  });

  test("invalid or ambiguous JSX is left for Bun to handle", () => {
    const generic = "const f = <T,>(x: T) => x;";
    expect(compile(generic)).toBe(generic);
    const unclosed = "const el = <div>oops;";
    expect(compile(unclosed)).toBe(unclosed);
  });
});
