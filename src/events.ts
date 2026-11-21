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

/**
 * DOM events by their camel-case names, as event props spell them
 * (`onKeyDown`): the JSX types read it, and the compiler names the prop when
 * `on:keydown` is written (`on:` is for an app's own events).
 */
export const CAMEL = [
  "Click", "DblClick", "ContextMenu", "AuxClick",
  "Input", "BeforeInput", "Change", "Submit", "Reset", "Invalid", "Select",
  "KeyDown", "KeyUp", "KeyPress",
  "Focus", "Blur", "FocusIn", "FocusOut",
  "MouseDown", "MouseUp", "MouseMove", "MouseEnter", "MouseLeave", "MouseOver", "MouseOut",
  "PointerDown", "PointerUp", "PointerMove", "PointerEnter", "PointerLeave", "PointerOver", "PointerOut", "PointerCancel",
  "GotPointerCapture", "LostPointerCapture",
  "TouchStart", "TouchEnd", "TouchMove", "TouchCancel",
  "Wheel", "Scroll", "ScrollEnd",
  "Drag", "DragStart", "DragEnd", "DragEnter", "DragLeave", "DragOver", "Drop",
  "Copy", "Cut", "Paste",
  "CompositionStart", "CompositionUpdate", "CompositionEnd",
  "AnimationStart", "AnimationEnd", "AnimationIteration", "AnimationCancel",
  "TransitionStart", "TransitionEnd", "TransitionRun", "TransitionCancel",
  "Load", "Error", "Toggle", "BeforeToggle", "Close", "Cancel",
  "Play", "Pause", "Ended", "TimeUpdate", "VolumeChange", "LoadedData", "LoadedMetadata", "CanPlay", "Playing", "Waiting", "Seeked", "Seeking",
] as const;
