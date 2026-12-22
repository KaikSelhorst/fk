// What the HTML parser does with markup: which elements a template can hold
// as written, namespaces, and how JSX text becomes DOM text.

export const SVG_NS = "http://www.w3.org/2000/svg";

export { PROPERTIES, VOID } from "../elements";

/** Tags whose content the HTML parser does not treat as markup, or that it handles specially. */
export const UNSAFE_TAGS = new Set([
  "script", "style", "template", "textarea", "title", "xmp", "iframe", "noscript", "noembed",
  "noframes", "plaintext", "html", "head", "body", "frameset", "frame",
]);

/**
 * Unsafe tags a template can still hold: text-only ones (their content is
 * one text node, built from the JSX children) and an iframe with no children.
 * Not script: a cloned script would not run.
 */
export const TEXT_TAGS = new Set(["textarea", "title", "style"]);

export const SVG_TAGS = new Set([
  "svg", "g", "defs", "symbol", "use", "image", "switch", "foreignObject", "circle", "ellipse", "line",
  "path", "polygon", "polyline", "rect", "text", "tspan", "textPath", "marker", "mask", "pattern",
  "clipPath", "linearGradient", "radialGradient", "stop", "filter", "desc", "metadata", "view",
  "animate", "animateMotion", "animateTransform", "set", "mpath", "feBlend", "feColorMatrix",
  "feComponentTransfer", "feComposite", "feConvolveMatrix", "feDiffuseLighting", "feDisplacementMap",
  "feDistantLight", "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG", "feFuncR",
  "feGaussianBlur", "feImage", "feMerge", "feMergeNode", "feMorphology", "feOffset", "fePointLight",
  "feSpecularLighting", "feSpotLight", "feTile", "feTurbulence",
]);

/** Tags that exist in both HTML and SVG: their namespace depends on where they are rendered. */
export const AMBIGUOUS_TAGS = new Set(["a"]);

/** Elements that close an open <p> when they start. */
const CLOSES_P = new Set([
  "address", "article", "aside", "blockquote", "center", "details", "dialog", "dir", "div", "dl", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup",
  "hr", "listing", "main", "menu", "nav", "ol", "p", "pre", "search", "section", "summary", "table", "ul", "li", "dd", "dt",
]);

const TABLE_PARTS = new Set(["caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "td", "th"]);

/** What ends a search for an open <p> (HTML's "button scope"): a <p> outside one of these is not closed. */
const BUTTON_SCOPE = new Set(["applet", "caption", "html", "table", "td", "th", "marquee", "object", "template", "button"]);
/** HTML's "special" elements, which end the search for an open <li>, <dd> or <dt> (except address, div and p). */
const SPECIAL = new Set([
  "address", "applet", "area", "article", "aside", "base", "basefont", "bgsound", "blockquote", "body", "br", "button", "caption",
  "center", "col", "colgroup", "dd", "details", "dir", "div", "dl", "dt", "embed", "fieldset", "figcaption", "figure", "footer", "form",
  "frame", "frameset", "h1", "h2", "h3", "h4", "h5", "h6", "head", "header", "hgroup", "hr", "html", "iframe", "img", "input", "keygen",
  "li", "link", "listing", "main", "marquee", "menu", "meta", "nav", "noembed", "noframes", "noscript", "object", "ol", "p", "param",
  "plaintext", "pre", "script", "search", "section", "select", "source", "style", "summary", "table", "tbody", "td", "template",
  "textarea", "tfoot", "th", "thead", "title", "tr", "track", "ul", "wbr", "xmp",
]);
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

/**
 * The open element (of `ancestors`, the parent last) that the HTML parser
 * ends where `child` starts, as it looks past the direct parent: a <p> up
 * to a button-scope boundary (`<p><span><div>`), an <li> (a <dd>, a <dt>)
 * up to a special element (`<li><div><li>`), a heading right around a
 * heading. Null when the tree stays as written.
 */
function closedBy(child: string, ancestors: string[]): string | null {
  if (CLOSES_P.has(child))
    for (let k = ancestors.length - 1; k >= 0; k--) {
      const a = ancestors[k]!;
      if (a === "p") return a;
      if (BUTTON_SCOPE.has(a)) break;
    }
  if (child === "li" || child === "dd" || child === "dt")
    for (let k = ancestors.length - 1; k >= 0; k--) {
      const a = ancestors[k]!;
      if (child === "li" ? a === "li" : a === "dd" || a === "dt") return a;
      if (SPECIAL.has(a) && a !== "address" && a !== "div" && a !== "p") break;
    }
  const parent = ancestors[ancestors.length - 1];
  if (HEADINGS.has(child) && parent !== undefined && HEADINGS.has(parent)) return parent;
  return null;
}



/** A lowercase, plain name: an HTML/SVG element (`<div>`), not a component (`<For>`, `<a.b>`). */
export const isIntrinsic = (name: string) => /^[a-z]/.test(name) && !name.includes(".");

/**
 * Whether `child` can be a static element of `parent` in a template, i.e. the
 * HTML parser will build exactly this structure. Otherwise it is inserted at
 * runtime (with DOM APIs, which accept any nesting).
 */
export function canNest(parent: string, child: string, ancestors: string[], svg: boolean): boolean {
  if (UNSAFE_TAGS.has(child)) return false;
  if (svg) return SVG_TAGS.has(child) || child.includes("-");
  if (SVG_TAGS.has(child) && child !== "svg") return false;
  if (parent === "table") return ["caption", "colgroup", "thead", "tbody", "tfoot"].includes(child);
  if (parent === "thead" || parent === "tbody" || parent === "tfoot") return child === "tr";
  if (parent === "tr") return child === "td" || child === "th";
  if (parent === "colgroup") return child === "col";
  if (parent === "select") return child === "option" || child === "optgroup" || child === "hr";
  if (parent === "optgroup") return child === "option";
  if (parent === "option") return false;
  if (TABLE_PARTS.has(child)) return false;
  if (closedBy(child, ancestors) !== null) return false;
  if ((child === "a" || child === "button" || child === "form") && ancestors.includes(child)) return false;
  return true;
}

/** `<a>` as "an <a>", `<div>` as "a <div>". */
export const an = (tag: string) => `${/^[aeiou]/.test(tag) ? "an" : "a"} <${tag}>`;

/** A table's own children (anything else in a <table> HTML moves, or wraps). */
const TABLE_CHILDREN = new Set(["caption", "colgroup", "thead", "tbody", "tfoot"]);
/** The elements a table part (`<td>`, `<tr>`…) is HTML's in: elsewhere, the parser drops its tag. */
const TABLE_PARENT: Record<string, string[]> = {
  caption: ["table"], colgroup: ["table"], thead: ["table"], tbody: ["table"], tfoot: ["table"],
  col: ["colgroup"], tr: ["thead", "tbody", "tfoot"], td: ["tr"], th: ["tr"],
};

/**
 * Nesting HTML does not keep (`<tr>` right in a `<table>`, a `<div>` in a
 * `<p>`, a link in a link): what to write instead, or null. The DOM takes
 * it as written, but HTML (a page rendered on the server) builds another
 * tree, which hydration cannot take over: a build error, the same for an
 * app rendered in the browser only (one rule).
 */
export function misnested(parent: string, child: string, ancestors: string[], svg: boolean): string | null {
  // (in an <svg>, outside a foreignObject: XML's rules, nothing moved)
  const inSvg = ancestors.lastIndexOf("svg") > ancestors.lastIndexOf("foreignObject");
  if (svg || inSvg || UNSAFE_TAGS.has(child) || SVG_TAGS.has(child) || !isIntrinsic(child)) return null;
  // a <select>'s content: browsers differ (customizable selects take any)
  if (parent === "select" || parent === "optgroup" || parent === "option" || ancestors.includes("select")) return null;
  if (parent === "table" && !TABLE_CHILDREN.has(child))
    return child === "tr"
      ? "put the rows in a <tbody> (or a <thead>, a <tfoot>): HTML adds a <tbody> around a <tr> written right in a <table>"
      : child === "col"
        ? "put it in a <colgroup>: HTML adds one around a <col> written right in a <table>"
        : `put it in a <td>, or out of the table: HTML moves a <${child}> written in a <table> before the table`;
  if ((parent === "thead" || parent === "tbody" || parent === "tfoot") && child !== "tr")
    return `put it in a <tr>${child === "td" || child === "th" ? "" : " and a <td>"}: HTML moves it, or adds a <tr> around a cell`;
  if (parent === "tr" && child !== "td" && child !== "th") return `put it in a <td>: HTML moves a <${child}> written right in a <tr> out of the table`;
  if (parent === "colgroup" && child !== "col") return `only <col> goes in a <colgroup>: HTML ends the <colgroup> at a <${child}>`;
  if (Object.hasOwn(TABLE_PARENT, child) && !TABLE_PARENT[child]!.includes(parent))
    return `a <${child}> goes in a <${TABLE_PARENT[child]!.join(">, <")}>: HTML drops the tag of one written in a <${parent}>`;
  const closed = closedBy(child, ancestors);
  const around = closed === parent ? "" : ` around it`;
  if (closed === "p") return `HTML ends the <p>${around} where a <${child}> starts: make the <p> a <div>`;
  if (closed === "li") return `HTML ends a <li>${around} where another starts: put the inner items in a <ul> or an <ol>`;
  if (closed === "dd" || closed === "dt") return `HTML ends a <${closed}>${around} where a <${child}> starts: put the inner ones in a <dl>`;
  if (closed !== null) return `HTML ends a <${closed}> where a <${child}> starts: a heading cannot hold another; make the outer one a <div>`;
  if ((child === "a" || child === "button" || child === "form") && ancestors.includes(child))
    return `HTML ends the outer <${child}> where this one starts: ${an(child)} cannot hold another`;
  return null;
}

/**
 * JSX text whitespace rules, as Bun's (and TypeScript's) transform has them, the
 * same in both of fk's modes: lines trimmed where they meet a line break, joined
 * by a space; a tab inside a line kept (Babel's makes it a space). Returns null
 * when nothing remains.
 */
export function cleanText(raw: string): string | null {
  // (as Bun's lexer: JS's line terminators, its whitespace trimmed at a line's edges, a no-break space too)
  const lines = raw.split(/\r\n|[\n\r\u2028\u2029]/);
  let lastNonEmpty = -1;
  for (let i = 0; i < lines.length; i++) if (/\S/.test(lines[i]!)) lastNonEmpty = i;
  // whitespace on a single line (`{a} {b}`) is kept as it is
  if (lastNonEmpty === -1) return lines.length === 1 ? lines[0]! : null;
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    if (i !== 0) line = line.replace(/^\s+/, "");
    if (i !== lines.length - 1) line = line.replace(/\s+$/, "");
    if (line) {
      if (i !== lastNonEmpty) line += " ";
      out += line;
    }
  }
  return out === "" ? null : out;
}

/**
 * The named character references JSX knows (XHTML's 253, the ones Bun's,
 * TypeScript's and Babel's JSX decode), as name:hex code point.
 */
const NAMED = new Map(
  "quot:22,amp:26,apos:27,lt:3c,gt:3e,nbsp:a0,iexcl:a1,cent:a2,pound:a3,curren:a4,yen:a5,brvbar:a6,sect:a7,uml:a8,copy:a9,ordf:aa,laquo:ab,not:ac,shy:ad,reg:ae,macr:af,deg:b0,plusmn:b1,sup2:b2,sup3:b3,acute:b4,micro:b5,para:b6,middot:b7,cedil:b8,sup1:b9,ordm:ba,raquo:bb,frac14:bc,frac12:bd,frac34:be,iquest:bf,Agrave:c0,Aacute:c1,Acirc:c2,Atilde:c3,Auml:c4,Aring:c5,AElig:c6,Ccedil:c7,Egrave:c8,Eacute:c9,Ecirc:ca,Euml:cb,Igrave:cc,Iacute:cd,Icirc:ce,Iuml:cf,ETH:d0,Ntilde:d1,Ograve:d2,Oacute:d3,Ocirc:d4,Otilde:d5,Ouml:d6,times:d7,Oslash:d8,Ugrave:d9,Uacute:da,Ucirc:db,Uuml:dc,Yacute:dd,THORN:de,szlig:df,agrave:e0,aacute:e1,acirc:e2,atilde:e3,auml:e4,aring:e5,aelig:e6,ccedil:e7,egrave:e8,eacute:e9,ecirc:ea,euml:eb,igrave:ec,iacute:ed,icirc:ee,iuml:ef,eth:f0,ntilde:f1,ograve:f2,oacute:f3,ocirc:f4,otilde:f5,ouml:f6,divide:f7,oslash:f8,ugrave:f9,uacute:fa,ucirc:fb,uuml:fc,yacute:fd,thorn:fe,yuml:ff,OElig:152,oelig:153,Scaron:160,scaron:161,Yuml:178,fnof:192,circ:2c6,tilde:2dc,Alpha:391,Beta:392,Gamma:393,Delta:394,Epsilon:395,Zeta:396,Eta:397,Theta:398,Iota:399,Kappa:39a,Lambda:39b,Mu:39c,Nu:39d,Xi:39e,Omicron:39f,Pi:3a0,Rho:3a1,Sigma:3a3,Tau:3a4,Upsilon:3a5,Phi:3a6,Chi:3a7,Psi:3a8,Omega:3a9,alpha:3b1,beta:3b2,gamma:3b3,delta:3b4,epsilon:3b5,zeta:3b6,eta:3b7,theta:3b8,iota:3b9,kappa:3ba,lambda:3bb,mu:3bc,nu:3bd,xi:3be,omicron:3bf,pi:3c0,rho:3c1,sigmaf:3c2,sigma:3c3,tau:3c4,upsilon:3c5,phi:3c6,chi:3c7,psi:3c8,omega:3c9,thetasym:3d1,upsih:3d2,piv:3d6,ensp:2002,emsp:2003,thinsp:2009,zwnj:200c,zwj:200d,lrm:200e,rlm:200f,ndash:2013,mdash:2014,lsquo:2018,rsquo:2019,sbquo:201a,ldquo:201c,rdquo:201d,bdquo:201e,dagger:2020,Dagger:2021,bull:2022,hellip:2026,permil:2030,prime:2032,Prime:2033,lsaquo:2039,rsaquo:203a,oline:203e,frasl:2044,euro:20ac,image:2111,weierp:2118,real:211c,trade:2122,alefsym:2135,larr:2190,uarr:2191,rarr:2192,darr:2193,harr:2194,crarr:21b5,lArr:21d0,uArr:21d1,rArr:21d2,dArr:21d3,hArr:21d4,forall:2200,part:2202,exist:2203,empty:2205,nabla:2207,isin:2208,notin:2209,ni:220b,prod:220f,sum:2211,minus:2212,lowast:2217,radic:221a,prop:221d,infin:221e,ang:2220,and:2227,or:2228,cap:2229,cup:222a,int:222b,there4:2234,sim:223c,cong:2245,asymp:2248,ne:2260,equiv:2261,le:2264,ge:2265,sub:2282,sup:2283,nsub:2284,sube:2286,supe:2287,oplus:2295,otimes:2297,perp:22a5,sdot:22c5,lceil:2308,rceil:2309,lfloor:230a,rfloor:230b,lang:2329,rang:232a,loz:25ca,spades:2660,clubs:2663,hearts:2665,diams:2666"
    .split(",")
    .map((e) => e.split(":") as [string, string])
    .map(([name, hex]) => [name, String.fromCodePoint(parseInt(hex, 16))]),
);

/**
 * Decodes the character references in JSX text or a JSX attribute string as
 * JSX does: `&name;` for the names above, `&#123;` and `&#x7b;`. Anything else
 * (`&copy` without `;`, an HTML-only name like `&check;`) stays as written,
 * unlike in HTML, which decodes those: template HTML escapes `&` (escapeText).
 */
export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([A-Za-z][A-Za-z0-9]*));/g, (m, hex?: string, dec?: string, name?: string) => {
    if (name !== undefined) return NAMED.get(name) ?? m;
    const code = hex !== undefined ? parseInt(hex, 16) : parseInt(dec!, 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

/** A carriage return (`&#13;`), which HTML reads as a line break unless written so (a file's own CRLF is one: left). */
const CR = /\r(?!\n)/g;
/** Text for template HTML: what the parser reads back is exactly `s`. */
export const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(CR, "&#13;");

/** An attribute value for template HTML (in double quotes). */
export const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(CR, "&#13;");
/** An attribute's value in a template: unquoted when the parser reads it whole (`class=row`), quoted otherwise. */
export const attrValue = (s: string) => (/^[^\s"'=<>`&]+$/.test(s) ? s : `"${escapeAttr(s)}"`);
