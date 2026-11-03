// What the HTML parser does with markup: which elements a template can hold
// as written, namespaces, and how JSX text becomes DOM text.

export const SVG_NS = "http://www.w3.org/2000/svg";

export const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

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
  "address", "article", "aside", "blockquote", "details", "dialog", "div", "dl", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup",
  "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul", "li", "dd", "dt",
]);

const TABLE_PARTS = new Set(["caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "td", "th"]);

/** Props that the runtime always sets as DOM properties (never as attributes). */
export const PROPERTIES = new Set([
  "value", "checked", "selected", "muted", "indeterminate", "defaultValue", "defaultChecked",
  "innerHTML", "textContent", "innerText", "srcObject",
]);


/** A lowercase, plain name: an HTML/SVG element (`<div>`), not a component (`<Show>`, `<a.b>`). */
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
  if (parent === "p" && CLOSES_P.has(child)) return false;
  if ((child === "li" && parent === "li") || ((child === "dd" || child === "dt") && (parent === "dd" || parent === "dt")))
    return false;
  if ((child === "a" || child === "button" || child === "form") && ancestors.includes(child)) return false;
  return true;
}

/** JSX text whitespace rules (same as Babel/TypeScript). Returns null when nothing remains. */
export function cleanText(raw: string): string | null {
  const lines = raw.split(/\r\n|\n|\r/);
  let lastNonEmpty = -1;
  for (let i = 0; i < lines.length; i++) if (/[^ \t]/.test(lines[i]!)) lastNonEmpty = i;
  // whitespace on a single line (`{a} {b}`) is kept as it is
  if (lastNonEmpty === -1) return lines.length === 1 ? lines[0]!.replace(/\t/g, " ") : null;
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!.replace(/\t/g, " ");
    if (i !== 0) line = line.replace(/^ +/, "");
    if (i !== lines.length - 1) line = line.replace(/ +$/, "");
    if (line) {
      if (i !== lastNonEmpty) line += " ";
      out += line;
    }
  }
  return out === "" ? null : out;
}
