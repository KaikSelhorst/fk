// Names of HTML the runtime (browser and server) and the compiler share: one
// list each, so what the compiler writes and what the runtime does agree.

/** Elements with no content and no end tag. */
export const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/**
 * Elements whose first line feed the HTML parser drops (`<pre>\nfoo` is
 * "foo"): content that starts with one gets another written before it.
 */
export const LF_TAGS = new Set(["pre", "listing", "textarea"]);

/**
 * Whether the element's `value` is the page's: what is typed, chosen, sent or drawn (a <button>'s, with a `name`). What
 * goes beside it, a tip (`shows`) or a menu (`contextmenu`), leaves it there (see `valued` in the compiler).
 */
export const ownsValue = (tag: string, hasName: boolean): boolean => /^(?:input|select|textarea|progress|meter)$/.test(tag) || (tag === "button" && hasName);
/** Those attributes. */
export const BESIDE = new Set(["shows", "contextmenu"]);

/**
 * The components' attributes (src/components/, GUIDELINES.md "Components"): each given a signal,
 * on the platform's element; `popover` too, given an expression (a string is HTML's attribute).
 */
export const UI = new Set(["modal", "popover", "opens", "closes", "toggle", "tab", "tabpanel", "combobox", "listbox", "option", "menu", "tooltip", "shows", "toast", "contextmenu"]);

/** Props that the runtime always sets as DOM properties (never as attributes). */
export const PROPERTIES = new Set([
  "value",
  "checked",
  "selected",
  "muted",
  "indeterminate",
  "defaultValue",
  "defaultChecked",
  "innerHTML",
  "textContent",
  "innerText",
  "srcObject",
  // a media element's, which HTML has no attribute for (an attribute `volume` would do nothing)
  "volume",
  "playbackRate",
  "defaultPlaybackRate",
  "preservesPitch",
  "currentTime",
]);

/**
 * Whether prop `k` writes markup as it is: an element's `innerHTML`, a frame's
 * `srcdoc` (a page of this origin). Written in the JSX they are the app's
 * deliberate HTML; from a spread (an object from data) they are left out.
 * `srcdoc` in any case, as HTML reads an attribute's name (`SRCDOC`, `srcDoc`);
 * `innerHTML` is a property, only by that name.
 */
export const isMarkup = (k: string) => k === "innerHTML" || (k.length === 6 && k.toLowerCase() === "srcdoc");

/**
 * The tags Dynamic's tag (often from data: a CMS's block type) is never, in any case: each takes
 * over more of the page than its own place. Written in the JSX itself, each is the app's.
 */
const NOT_DYNAMIC = new Map([
  ["script", "its text would run as code"],
  ["base", "it would change where every link and form of the page goes"],
  ["meta", "it would redirect the page, or change how it is read"],
  ["link", "it would load a stylesheet or a page from anywhere"],
  ["style", "its text would restyle the whole page"],
  ["plaintext", "the rest of the page would be its text"],
  ["xmp", "the rest of the page would be its text"],
  ["noscript", "its text would be markup as it is"],
  ["iframe", "it would load another page into this one"],
  ["frame", "it would load another page into this one"],
  ["object", "it would load another page or plugin into this one"],
  ["embed", "it would load another page or plugin into this one"],
]);

/**
 * Dynamic's tag as one of NOT_DYNAMIC (a `<script>`, a `<base>`…): an error, as a tag that is no
 * name is; a tag from data must not choose what the page runs, loads or where it goes.
 */
export const dynamicScript = (tag: string): Error | null => {
  const name = tag.length <= 9 ? tag.toLowerCase() : "";
  const why = NOT_DYNAMIC.get(name);
  return why === undefined ? null : new Error(`fk: <Dynamic component=${JSON.stringify(tag)}>: fk expected a tag that is no <${name}> (${why}, and a tag from data must not choose that): write the <${name}> in the JSX itself`);
};

/**
 * A name HTML reads as one attribute: no space, quote, `>`, `/`, `=` or
 * control character. A spread's keys may come from data: a key such as
 * `x" onfocus="…` would write attributes (or tags) of its own in the server's
 * HTML, and in the browser `setAttribute("seat height", …)` throws.
 */
const NAME = /^[^\s"'>/=\x00-\x1f\x7f]+$/;
export const named = (k: string): boolean => {
  // (what every element has: no more to look at)
  if (/^[a-z][-\w:]*$/i.test(k)) return true;
  let ok = NAME.test(k);
  // (some that HTML reads, `@type`, `0`, an older browser's setAttribute refuses: it is asked)
  if (ok && typeof document !== "undefined")
    try {
      document.createAttribute(k);
    } catch {
      ok = false;
    }
  if (process.env.NODE_ENV !== "production" && !ok) console.warn(`fk: ${JSON.stringify(k)} is not an attribute name: left out`);
  return ok;
};

/**
 * Whether an object style's key may be a CSS property: not one of the other members of the browser's `style`
 * (`cssText` would write any property, `length` or `0` throws, `setProperty` would no longer be its method).
 */
export const cssKey = (k: string): boolean => !/^(?:\d+|cssText|length|parentRule|item|__proto__|(?:get|set|remove)Property.*)$/.test(k);

/** In development, why a spread's markup prop was left out (see isMarkup). */
export const markupWarning = (key: string) => `fk: ${key} from a spread ({...props}) is left out: it would write its markup as it is. Write ${key}={…} on the element, with markup you trust`;

/** Of PROPERTIES, those with no attribute: the server writes nothing for them (a spread's `srcObject`, `volume`). */
export const NO_ATTRIBUTE = new Set(["indeterminate", "srcObject", "volume", "playbackRate", "defaultPlaybackRate", "preservesPitch", "currentTime"]);

/**
 * An enumerated attribute's value for `true`/`false` (`"true"`, `"yes"`, `"on"`…),
 * where `""` would not mean true (`draggable=""` is not draggable, `aria-hidden=""`
 * is not hidden). Null: a boolean attribute, where true is `""` and false leaves it out.
 */
export const enumerated = (name: string, v: boolean): string | null =>
  /^(aria-|draggable$|spellcheck$|contenteditable$|writingsuggestions$)/.test(name) ? "" + v : name === "translate" ? (v ? "yes" : "no") : name === "autocorrect" ? (v ? "on" : "off") : null;

/**
 * Attributes whose value is a URL an app writes. Under a deploy base (fk
 * build --base /repo), an absolute path in them is the app's own: "/x" is
 * "/repo/x". Shared by the compiler (written in a template), the browser and
 * the server (set when it changes).
 */
export const URL_ATTRS = new Set(["href", "src", "srcset", "action", "formaction", "poster"]);

/**
 * The attributes a browser runs a `javascript:` URL from (a link's, a frame's, a form's, an
 * object's), and those an SVG animation writes into a link's href (`<set to>`, `<animate values>`).
 */
const RUNS = new Set(["href", "src", "action", "formaction", "xlink:href", "data", "to", "from", "by"]);

/**
 * Whether `value`, set on attribute `name`, is a `javascript:` URL as a
 * browser reads one (any case; spaces and control characters before it,
 * tabs and line breaks inside it ignored). A value from data written there
 * would run as code on a click: fk leaves it out (one written in the JSX
 * itself, a literal, is the app's and stays).
 */
export function scriptUrl(name: string, value: string): boolean {
  // an animation's list of values, one of them the URL (`0;javascript:…`)
  // (names in any case: HTML reads `HREF` and `Values` as href and values)
  if (name.length === 6 && (name.charCodeAt(0) | 32) === 118 && name.toLowerCase() === "values") return value.split(";").some((v) => scriptUrl("to", v));
  const c = value.charCodeAt(0);
  // (most values start with neither j nor a space: the check ends there)
  return ((c | 32) === 106 || c <= 32) && RUNS.has(name.toLowerCase()) && /^[\x00-\x20]*j[\t\n\r]*a[\t\n\r]*v[\t\n\r]*a[\t\n\r]*s[\t\n\r]*c[\t\n\r]*r[\t\n\r]*i[\t\n\r]*p[\t\n\r]*t[\t\n\r]*:/i.test(value);
}

/** In development, why a value was left out (see scriptUrl). */
export const scriptUrlWarning = (name: string, value: string) => `fk: ${name}=${JSON.stringify(value.length > 60 ? value.slice(0, 60) + "…" : value)} is a javascript: URL: left out (one from data would run as code on a click; write a handler, onClick)`;

/**
 * `value` of URL attribute `name` under `base` ("/repo"): an absolute path
 * gets it ("/" is "/repo/"), a full URL, a protocol-relative one ("//cdn…"),
 * a relative one and one already under it stay; each of a srcset's.
 */
export function baseUrl(base: string, name: string, value: string): string {
  if (name === "srcset") {
    // its candidates as HTML reads them: a URL up to a space (commas at its end end the candidate),
    // then its descriptors up to a comma (`/a.png 1x,/b.png 2x`: two)
    let out = "";
    for (let i = 0; i < value.length; ) {
      const lead = /^[\s,]*/.exec(value.slice(i))![0];
      i += lead.length;
      if (i >= value.length) break;
      if (out !== "") out += ", ";
      const url = /^\S*/.exec(value.slice(i))![0];
      i += url.length;
      const bare = url.replace(/,+$/, "");
      out += baseUrl(base, "src", bare);
      if (bare.length < url.length) continue;
      const rest = /^[^,]*/.exec(value.slice(i))![0];
      out += rest.trimEnd();
      i += rest.length;
    }
    return out;
  }
  if (value.charCodeAt(0) !== 47 || value.charCodeAt(1) === 47 || value === base) return value;
  // already under the base: its path, a query or a fragment after it
  const after = value.charCodeAt(base.length);
  if (value.startsWith(base) && (after === 47 || after === 63 || after === 35)) return value;
  return value === "/" ? base + "/" : base + value;
}

/** A URL's hash as an element's id: decoded ("#a%20b" is "a b"); malformed ("#100%"), as written. */
export function decodedHash(hash: string): string {
  const id = hash.slice(1);
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}
