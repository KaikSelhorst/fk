// Names of HTML the runtime (browser and server) and the compiler share: one
// list each, so what the compiler writes and what the runtime does agree.

/** Elements with no content and no end tag. */
export const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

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

/** Of PROPERTIES, those with no attribute: the server writes nothing for them (a spread's `srcObject`, `volume`). */
export const NO_ATTRIBUTE = new Set(["indeterminate", "srcObject", "volume", "playbackRate", "defaultPlaybackRate", "preservesPitch", "currentTime"]);

/**
 * Attributes whose value is a URL an app writes. Under a deploy base (fk
 * build --base /repo), an absolute path in them is the app's own: "/x" is
 * "/repo/x". Shared by the compiler (written in a template), the browser and
 * the server (set when it changes).
 */
export const URL_ATTRS = new Set(["href", "src", "srcset", "action", "formaction", "poster"]);

/**
 * `value` of URL attribute `name` under `base` ("/repo"): an absolute path
 * gets it ("/" is "/repo/"), a full URL, a protocol-relative one ("//cdn…"),
 * a relative one and one already under it stay; each of a srcset's.
 */
export function baseUrl(base: string, name: string, value: string): string {
  if (name === "srcset")
    return value
      .split(/,\s+/)
      .map((c) => {
        const t = c.trim();
        const sp = t.search(/\s/);
        return sp === -1 ? baseUrl(base, "src", t) : baseUrl(base, "src", t.slice(0, sp)) + t.slice(sp);
      })
      .join(", ");
  if (value.charCodeAt(0) !== 47 || value.charCodeAt(1) === 47 || value === base || value.startsWith(base + "/")) return value;
  return value === "/" ? base + "/" : base + value;
}

