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
]);
