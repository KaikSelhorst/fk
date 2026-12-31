// What HTML does not keep in a page as sent (src/dev/nesting.ts), found by fk dev (#771).
import { describe, expect, test } from "bun:test";
import { nesting } from "../src/dev/nesting";

describe("nesting: what HTML moves in a page", () => {
  /** The elements of each line, by name. */
  const pairs = (html: string, raw?: string[]) => nesting(html, raw).map((l) => /\(([^)]*)\)/.exec(l)![1]);

  test("an element that ends another, or that a table does not take: named, with where it is and what to write", () => {
    expect(nesting('<body><main><p class="x"><!--[--><div class="card">Ada</div><!----></p></main></body>')).toEqual([
      '<div class="card"> in <p class="x"> (body > main > p > div): HTML ends the <p> where a <div> starts: make the <p> a <div>',
    ]);
    expect(pairs("<p><span><div>a</div></span></p>")).toEqual(["p > span > div"]);
    expect(pairs('<a href="/x"><b><a href="/y">y</a></b></a>')).toEqual(["a > b > a"]);
    expect(pairs('<form><dialog><form method="dialog"></form></dialog></form>')).toEqual(["form > dialog > form"]);
    expect(pairs("<button><button>x</button></button>")).toEqual(["button > button"]);
    expect(pairs("<table><!--[--><tr><td>a</td></tr><!----></table>")).toEqual(["table > tr"]);
    expect(pairs("<ul><li><li>a</li></li></ul>")).toEqual(["ul > li > li"]);
  });

  test("each two elements once, the first in each that HTML ends, five at most", () => {
    expect(pairs(`<p>${"<div>x</div>".repeat(100)}</p>`)).toEqual(["p > div"]);
    expect(pairs(`<p><div><h2>a</h2><p>b</p></div></p>`)).toEqual(["p > div"]);
    expect(pairs(`<div>${"<p><div>x</div></p>".repeat(100)}</div>`)).toEqual(["div > p > div"]);
    expect(nesting(Array.from({ length: 9 }, (_, i) => `<p id="${i}"><div>x</div></p>`).join("")).length).toBe(5);
  });

  test("what HTML keeps: none", () => {
    expect(nesting('<ul><li><ul><li>a</li></ul></li></ul><p>a<br>b<img src="x>y" alt="<div>"><input value=\'<p>\'></p>')).toEqual([]);
    expect(nesting('<svg><a><path d=""/><a></a></a></svg><p><button><i></i></button></p><P>x</P><div><p>a</p></div>')).toEqual([]);
    // text, whatever it says
    expect(nesting('<p><script>"<p><div>"</script></p><p><textarea><div></textarea><!--<div>--></p><style>a>b{}</style>')).toEqual([]);
    // a <template>'s content: put in its place by a script
    expect(nesting('<p><template id="fk-b1"><div>x</div></template></p><table><tbody><template><tr><td></td></tr></template></tbody></table>')).toEqual([]);
  });

  test("the app's own HTML (innerHTML): the parser's to read, but what ends the element it is in", () => {
    const own = "<p>one<p>two<ul><li>a<li>b</ul><table><tr><td>x</table>";
    expect(nesting(`<div>${own}</div><p>z</p>`, [own])).toEqual([]);
    expect(nesting("<table><tr><td>x</td></tr></table>", ["<tr><td>x</td></tr>"])).toEqual([]);
    expect(nesting("<li><ul><li>x</ul></li>", ["<ul><li>x</ul>"])).toEqual([]);
    expect(pairs("<p><div>x</div></p>", ["<div>x</div>"])).toEqual(["p > div"]);
    expect(pairs('<a href="/p"><b>x</b> <a href="/q">q</a></a>', ['<b>x</b> <a href="/q">q</a>'])).toEqual(["a > a"]);
    // the same markup twice, and one that is not in the page
    expect(pairs("<div><b>x<p></div><p><b>x<p></p>", ["<b>x<p>", "<i>gone</i>", "<b>x<p>"])).toEqual([]);
  });
});
