// Automatic JSX runtime used by Bun's native transpiler
// (tsconfig: "jsx": "react-jsx", "jsxImportSource": "fk").

import { $Link, $Meta, $Title, FkElement, Fragment, useElements, type AnyComponent, type Component } from "./dom";
import type { Reactive } from "./reactive";

let ready = false;

export function jsx(type: string | AnyComponent, props: Record<string, unknown>): FkElement {
  // <title>, <meta> and <link> go to the document's head (see head.ts)
  if (type === "title") return new FkElement($Title, props);
  if (type === "meta") return new FkElement($Meta, props);
  if (type === "link") return new FkElement($Link, props);
  // the first element descriptor installs the runtime element path (see useElements)
  if (!ready && typeof type === "string") {
    useElements();
    ready = true;
  }
  return new FkElement(type, props);
}

export { jsx as jsxs, jsx as jsxDEV, Fragment };

/** An event handler on element `E`: `currentTarget` is the element (delegated or not). Method syntax: a handler of a narrower event fits a wider prop. */
type Handler<E, Ev> = { bivariance(event: Ev & { currentTarget: E }): void }["bivariance"];

/** The DOM's events by name; `input` is an InputEvent, as browsers fire it on a field (the DOM's types say Event). */
type EventMap = Omit<GlobalEventHandlersEventMap, "input"> & { input: InputEvent };
type EventOf<K extends string> = K extends keyof EventMap ? EventMap[K] : Event;

/** The camel-case names of events (`onKeyDown`): the event is the lowercase name's. */
type Camel =
  | "Click" | "DblClick" | "ContextMenu" | "AuxClick"
  | "Input" | "BeforeInput" | "Change" | "Submit" | "Reset" | "Invalid" | "Select"
  | "KeyDown" | "KeyUp" | "KeyPress"
  | "Focus" | "Blur" | "FocusIn" | "FocusOut"
  | "MouseDown" | "MouseUp" | "MouseMove" | "MouseEnter" | "MouseLeave" | "MouseOver" | "MouseOut"
  | "PointerDown" | "PointerUp" | "PointerMove" | "PointerEnter" | "PointerLeave" | "PointerOver" | "PointerOut" | "PointerCancel"
  | "GotPointerCapture" | "LostPointerCapture"
  | "TouchStart" | "TouchEnd" | "TouchMove" | "TouchCancel"
  | "Wheel" | "Scroll" | "ScrollEnd"
  | "Drag" | "DragStart" | "DragEnd" | "DragEnter" | "DragLeave" | "DragOver" | "Drop"
  | "Copy" | "Cut" | "Paste"
  | "CompositionStart" | "CompositionUpdate" | "CompositionEnd"
  | "AnimationStart" | "AnimationEnd" | "AnimationIteration" | "AnimationCancel"
  | "TransitionStart" | "TransitionEnd" | "TransitionRun" | "TransitionCancel"
  | "Load" | "Error" | "Toggle" | "BeforeToggle" | "Close" | "Cancel"
  | "Play" | "Pause" | "Ended" | "TimeUpdate" | "VolumeChange" | "LoadedData" | "LoadedMetadata" | "CanPlay" | "Playing" | "Waiting" | "Seeked" | "Seeking";

/**
 * Event props: `onClick` and the other camel-case names (delegated when
 * fk delegates the event), `onkeydown`-like names (`on` + the event,
 * capitalized), and `on:name` (a listener on the element itself). Any
 * other `on…` (a custom event) is not typed.
 */
type EventProps<E> = { [N in Camel as `on${N}`]?: Handler<E, EventOf<Lowercase<N>>> } & {
  [K in keyof EventMap as `on${Capitalize<K>}`]?: Handler<E, EventMap[K]>;
} & { [K in keyof EventMap as `on:${K}`]?: Handler<E, EventMap[K]> } & { [name: `on${string}`]: Handler<E, any> | undefined };

interface DOMAttributes<E> extends EventProps<E> {
  children?: JSX.Element;
  ref?: (el: E) => void;
  class?: Reactive<string | undefined>;
  className?: Reactive<string | undefined>;
  classList?: Record<string, Reactive<boolean | undefined>>;
  style?: Reactive<string | Record<string, Reactive<string | number | undefined>> | undefined>;
  [attr: string]: any;
}

export namespace JSX {
  export type Element = any;
  export interface ElementChildrenAttribute {
    children: {};
  }
  export type IntrinsicElements = {
    [K in keyof HTMLElementTagNameMap]: DOMAttributes<HTMLElementTagNameMap[K]>;
  } & {
    [K in keyof SVGElementTagNameMap]: DOMAttributes<SVGElementTagNameMap[K]>;
  } & { [tag: string]: DOMAttributes<Element> };
}
