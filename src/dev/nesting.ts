// The markup of a page as fk dev sends it: whether HTML keeps each element where it is (#771).
//
// The build refuses a <div> in a <p> written in one file (misnested, src/compiler/html.ts). It does not see one that
// comes through a component (`<p><Card /></p>`): the server writes it, the browser's parser ends the <p> there, and the
// page is another tree than the one its code takes over: its buttons do nothing. Here the page is whole.
import { misnested, VOID } from "../compiler/html";

/** What the HTML has that is not text: a comment, an element whose content is text (its end with it), a tag. */
const TAGS = /<!--[^]*?-->|<(script|style|textarea|title)(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>[^]*?<\/\1>|<(\/?)([a-z][^\s/>]*)(?:[^>"']|"[^"]*"|'[^']*')*>/gi;

/** An element open where the reading is: its name, its tag as written, whether HTML ended it already (said once: what follows is out of it). */
type Open = { name: string; tag: string; ended?: true };

/** `tag` for a message: `<div class="card">`, cut when long. */
const short = (tag: string) => (tag.length > 80 ? `${tag.slice(0, 76)}…>` : tag);

/**
 * What HTML moves in a page fk rendered, one line for each (the same two elements once), at most five. `raw`: what the
 * app gave as `innerHTML`, in the order it was rendered. It is the parser's to read (a <li> with no end is right
 * there), so only its own outer elements are looked at, in the element it fills.
 */
export function nesting(html: string, raw: string[] = []): string[] {
  const found = new Map<string, string>();
  const open: Open[] = [];
  // where each raw markup is, found from the last one's end on
  const ranges: [number, number][] = [];
  let from = 0;
  for (const r of raw) {
    let at = html.indexOf(r, from);
    if (at < 0) at = html.indexOf(r);
    if (at < 0) continue;
    ranges.push([at, at + r.length]);
    from = at + r.length;
  }
  ranges.sort((a, b) => a[0] - b[0]);
  let k = 0;
  // the elements open in the raw markup being read
  let inner: string[] = [];
  let range: [number, number] | undefined;
  for (const m of html.matchAll(TAGS)) {
    const name = (m[1] ?? m[3])?.toLowerCase();
    if (name === undefined) continue;
    while (k < ranges.length && ranges[k]![1] <= m.index) k++;
    const now = k < ranges.length && ranges[k]![0] <= m.index ? ranges[k] : undefined;
    if (now !== range) (range = now), (inner = []);
    if (m[2] === "/") {
      if (range !== undefined) {
        const i = inner.lastIndexOf(name);
        if (i >= 0) inner.length = i;
      } else {
        const i = open.findLastIndex((o) => o.name === name);
        if (i >= 0) open.length = i;
      }
      continue;
    }
    const parent = open.at(-1);
    if (parent !== undefined && parent.name !== "template" && inner.length === 0 && found.size < 5) {
      // (a <template>'s content is on its own: a Suspense's, streamed, which a script puts in its place)
      const around = open.slice(open.findLastIndex((o) => o.name === "template") + 1);
      const names = around.map((o) => o.name);
      const why = misnested(parent.name, name, names, names.includes("svg"));
      // (rows right in a <table>, in raw markup: HTML adds the <tbody>, and nothing takes them over)
      if (why !== null && (range === undefined || (name !== "tr" && name !== "col"))) {
        const tag = short(m[0].slice(0, m[1] === undefined ? undefined : m[0].indexOf(">") + 1));
        // the element HTML ends there, when it is not the one right around
        const outer = around.findLast((o) => why.startsWith(`HTML ends the <${o.name}>`) || why.startsWith(`HTML ends a <${o.name}>`) || why.startsWith(`HTML ends the outer <${o.name}>`)) ?? parent;
        if (!outer.ended) found.set(`${tag} ${outer.tag}`, `${tag} in ${short(outer.tag)} (${[...names.slice(-6), name].join(" > ")}): ${why}`);
        outer.ended = true;
      }
    }
    // (`/>` closes one in an <svg> only: in HTML it says nothing)
    if (m[1] !== undefined || VOID.has(name) || (m[0].endsWith("/>") && open.some((o) => o.name === "svg"))) continue;
    if (range !== undefined) inner.push(name);
    else open.push({ name, tag: m[0] });
  }
  return [...found.values()];
}
