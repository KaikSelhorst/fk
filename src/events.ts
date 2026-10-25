// Events handled by delegation (one listener per type on document). Shared by
// the runtime and the compiler, which resolves event props at build time.
export const DELEGATED = new Set([
  "click",
  "dblclick",
  "contextmenu",
  "input",
  "change",
  "beforeinput",
  "submit",
  "keydown",
  "keyup",
  "mousedown",
  "mouseup",
  "mousemove",
  "pointerdown",
  "pointerup",
  "pointermove",
  "touchstart",
  "touchend",
  "touchmove",
  "focusin",
  "focusout",
]);
