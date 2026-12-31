// Automatic JSX runtime used by Bun's native transpiler
// (tsconfig: "jsx": "react-jsx", "jsxImportSource": "fk").

import { $Html, $Link, $Meta, $Title, byIndex, FkElement, Fragment, useElements, type AnyComponent, type FkTemplate } from "./dom";
import type { CAMEL } from "./events";
import type { CustomEvents } from "./index";
import type { ReadonlySignal, Reactive, Signal } from "./reactive";
import type { RouteKey } from "./router";

let ready = false;
/** What the compiler leaves as written, for this runtime: anything else here is JSX that skipped the compiler. */
const LEFT = new Set(["head", "body", "script", "template"]);
let warned = false;

export function jsx(type: string | AnyComponent, props: Record<string, unknown>): FkElement {
  // <title>, <meta> and <link> go to the document's head (see head.ts)
  if (type === "title") return new FkElement($Title, props);
  if (type === "meta") return new FkElement($Meta, props);
  if (type === "link") return new FkElement($Link, props);
  if (type === "html") return new FkElement($Html, props);
  // development: JSX that skipped the compiler (a test without the preload) reads `{x.value}` once
  if (process.env.NODE_ENV !== "production" && !warned && process.env.FK_COMPILE !== "0" && (typeof type === "function" || !LEFT.has(type))) {
    warned = true;
    console.warn(
      `fk: <${typeof type === "function" ? type.name || "Component" : type}> went through the JSX runtime: its module was not compiled, so its live reads ({x.value}) are read once. fk dev and fk build compile every module; in tests, preload fk's plugin (see Installation). JSX in node_modules is not compiled.`,
    );
  }
  // the first element descriptor installs the runtime element path (see useElements)
  if (!ready && typeof type === "string") {
    useElements();
    ready = true;
  }
  return new FkElement(byIndex(type, props) as string | AnyComponent, props);
}

export { jsx as jsxs, jsx as jsxDEV, Fragment };

/** An event handler on element `E`: `currentTarget` is the element (delegated or not). Method syntax: a handler of a narrower event fits a wider prop. */
type Handler<E, Ev> = { bivariance(event: Ev & { currentTarget: E }): void }["bivariance"];

/** The DOM's events by name; `input` is an InputEvent, as browsers fire it on a field (the DOM's types say Event). */
type EventMap = Omit<GlobalEventHandlersEventMap, "input"> & { input: InputEvent };
type EventOf<K extends string> = K extends keyof EventMap ? EventMap[K] : Event;

/** The camel-case names of events (`onKeyDown`): the event is the lowercase name's. */
type Camel = (typeof CAMEL)[number];

/** The camel-case spelling of event `K` (`keydown` → `KeyDown`), or `K` capitalized. */
type CamelOf<K extends string> = { [N in Camel]: Lowercase<N> extends K ? N : never }[Camel] extends infer N extends string
  ? [N] extends [never]
    ? Capitalize<K>
    : N
  : never;


/** The events with no camel-case name (`onKeyDown` is one, `onkeydown` none): `on` + the name capitalized. */
type OtherEvents = Exclude<keyof EventMap, Lowercase<Camel>>;

/**
 * Event props: `onClick` and the other camel-case names (fk delegates the
 * events that bubble and attaches the others itself), `on` + any other
 * event capitalized, and `on:name` only for a custom event `onX` cannot
 * spell (`on:cart-add`), typed by CustomEvents: `on:click` is a build error
 * naming `onClick`.
 */
type EventProps<E> = { [N in Camel as `on${N}`]?: Handler<E, EventOf<Lowercase<N>>> } & {
  [K in OtherEvents as `on${Capitalize<K>}`]?: Handler<E, EventMap[K]>;
} & { [K in keyof EventMap as `on:${K}`]?: `use on${CamelOf<K>}` } & {
  [K in keyof CustomEvents & string as `on:${K}`]?: Handler<E, CustomEvents[K]>;
} & { [name: `on:${string}`]: Handler<E, any> | `use on${string}` | undefined };

/** Props fk always sets as DOM properties, under their DOM names (see PROPERTIES in elements.ts). */
type Kept = "value" | "checked" | "selected" | "muted" | "indeterminate" | "defaultValue" | "defaultChecked" | "innerHTML" | "textContent" | "innerText" | "srcObject" | "volume" | "playbackRate" | "defaultPlaybackRate" | "preservesPitch" | "currentTime";
/** DOM properties that are no attribute (a node's, scrolling, ARIA's camel-case reflections: written `aria-*`). */
type NotAttribute = keyof Node | "popover" | "open" | "scrollTop" | "scrollLeft" | "outerHTML" | "outerText" | "className" | "htmlFor" | `aria${string}`;
/** Whether property K of O can be written (not `readonly`). */
type Writable<O, K extends keyof O> =
  (<T>() => T extends { [P in K]: O[K] } ? 1 : 2) extends <T>() => T extends { -readonly [P in K]: O[K] } ? 1 : 2 ? true : false;
/** What an attribute takes: a string, a number or a boolean (`download`, `disabled`); null, undefined or false leaves it out. */
type AttrValue = Reactive<string | number | boolean | null | undefined>;
/** A form's `action` (a button's `formaction`): a server function too, its URL written (`fn.url`). */
type FormAction = Reactive<(((...args: never) => Promise<unknown>) & { readonly url: string }) | null | undefined>;
/**
 * A link's `href`: any URL, with the app's pages offered first (with fk's
 * route types: the keys with no parameter; one with parameters goes through
 * `href()` of fk/router, which checks it).
 */
type HrefValue = Reactive<Exclude<RouteKey<"page">, `${string}[${string}`> | (string & {}) | null | undefined>;

/**
 * An element's attributes, from its DOM interface: each writable string,
 * number or boolean property, under its HTML name (the property's name in
 * lowercase: `tabindex`, `maxlength`, `readonly`).
 */
/** HTML attributes whose DOM property is a DOMTokenList (classList and relList are `class` and `rel`, typed as strings). */
type TokenLists = "sizes" | "sandbox" | "part" | "blocking";
/**
 * HTML's attribute that names another element by its id, of the DOM property that is the element itself: `form` where
 * it can be set (a `<label>`, a `<legend>` and an `<option>` have that property too, of the form they are in), `list`,
 * `popovertarget`, `commandfor` (#803).
 */
type Naming<E, K> = K extends "form" ? (E extends { validity: unknown } ? K : never) : K extends "list" ? K : K extends "popoverTargetElement" ? "popovertarget" : K extends "commandForElement" ? "commandfor" : never;

type Attributes<E> = {
  [K in keyof E as K extends string
    ? string extends K
      ? never // an index signature (a form's controls by name)
      : K extends Kept | NotAttribute
      ? never
      : NonNullable<E[K]> extends string | number | boolean
        ? Writable<E, K> extends true
          ? Lowercase<K>
          : never
        : Naming<E, K>
    : never]?: K extends "href" ? HrefValue : K extends "action" | "formAction" ? AttrValue | FormAction : AttrValue;
} & {
  /** the attributes whose DOM property is a list of tokens, not a string: `sizes`, `sandbox`, `part`, `blocking` */
  [K in keyof E & TokenLists]?: AttrValue;
} & {
  /** the props fk sets as DOM properties, under their DOM names, with their types (`value`, `checked`, `innerHTML`) */
  // `value` also what a component's attribute stands for (`<li toast={toasts} value={t}>`): any value
  [K in keyof E & Kept]?: K extends "value" ? unknown : Reactive<E[K] | null | undefined>;
};

/** What JSX can show: an element, text, a number, a node, a signal, a function of one of these, a list of them; nothing for null, undefined or a boolean. */
export type Children = JSX.Element | Node | string | number | bigint | boolean | null | undefined | ReadonlySignal<unknown> | (() => unknown) | readonly Children[];

/** What every element takes. */
type Common<E> = EventProps<E> & {
  children?: Children;
  ref?: (el: E) => void;
  /** animates the element once it is in the page (not hydrating): a preset of fk/animate (`fade`), or a library's call (`(el) => gsap.from(el, …)`); the CSS needs none (`@starting-style`) */
  enter?: (el: E, leaving: false) => unknown;
  /** animates the element before fk removes it: a preset of fk/animate, or a function whose returned promise, Animation or tween fk waits for; written alone, its CSS animates it (`[data-leaving]`) */
  leave?: true | ((el: E, leaving: true) => unknown);
  /** a popover: `auto`, `manual` or `hint`; or a signal, open while it holds `value` (is truthy, with none): a click outside and Esc turn it off */
  popover?: AttrValue | Signal<any>;
  /** a tab's panel: shown while the signal holds its `value`, hidden otherwise (see `tab`) */
  tabpanel?: Signal<any>;
  /** an option of a `combobox`'s or a `listbox`'s list: active (chosen, in a listbox) while the signal holds its `value` */
  option?: Signal<any>;
  /** a list to choose from: the signal is its chosen option's `value`; ↑ ↓ Home End and letters move it, Enter, Space or a click chooses and closes the popover it is in */
  listbox?: Signal<any>;
  /** a menu (a popover of actions, `opens` on its button): open while the signal holds its `value` (is truthy, with none); written in a menu, opened by one of its items, a submenu */
  menu?: Signal<any>;
  /** a right click, a long press, the ContextMenu key or Shift+F10 here opens the `menu` (or popover) of the same signal and `value`, where the pointer is */
  contextmenu?: Signal<any>;
  /** a tip, shown while the signal holds its `value` (is truthy, with none): `shows` on what it describes opens it */
  tooltip?: Signal<any>;
  /** hovered or focused from the keyboard, opens the `tooltip` of the same signal and `value`, which describes it */
  shows?: Signal<any>;
  /** a message shown while the signal holds its `value` (a list: has it), gone after `data-duration` ms (5000; 0 stays) */
  toast?: Signal<any>;
  /** on a `popover={signal}` or a `menu`: HTML's `popover="manual"`, a click outside and Esc leave it open */
  "data-popover"?: "manual";
  /** on a `tooltip`: its wait on hover, in ms (600) */
  "data-delay"?: Reactive<number | `${number}`>;
  /** on the list of tabs: the arrows move the focus only, Enter or Space selects */
  "data-activation"?: "manual";
  /** on a list: which arrows move in it; tabs and a toolbar ← → (vertical: ↑ ↓), a listbox ↑ ↓ (horizontal: ← →) */
  "aria-orientation"?: Reactive<"horizontal" | "vertical" | undefined>;
  /** a form control's value; and what a component's attribute stands for in its signal: which tab, which dialog, which toast (a list of them: one in it) */
  value?: unknown;
  /** a string, or an object whose keys are classes, each on while its value is truthy: `class={{ active: on.value }}` */
  class?: Reactive<string | Record<string, Reactive<unknown>> | null | undefined | false>;
  /** a string, or an object of CSS properties, each live: `style={{ color: c.value }}` */
  style?: Reactive<string | Record<string, Reactive<string | number | null | undefined>> | null | undefined>;
  for?: AttrValue;
  role?: AttrValue;
  // microdata, no property of the DOM's: <div itemscope itemtype="https://schema.org/Recipe">
  itemscope?: AttrValue;
  itemtype?: AttrValue;
  itemprop?: AttrValue;
  itemid?: AttrValue;
  itemref?: AttrValue;
  /** a customized built-in element's name (none in Safari) */
  is?: AttrValue;
  /** fk uses HTML's names: `class` (a build error names it) */
  className?: "use class";
  /** fk uses HTML's names: `class`, which takes an object (a build error names it) */
  classList?: "use class, which takes an object";
  /** fk uses HTML's names: `for` (a build error names it) */
  htmlFor?: "use for";
} & { [attr: `data-${string}` | `aria-${string}`]: AttrValue };

/** An HTML element's props: its attributes, typed. */
type HTMLProps<E> = Common<E> & Attributes<E>;
/** An SVG element's or a custom element's props: its attributes are not typed (SVG's DOM properties are no plain values). */
type OpenProps<E> = Common<E> & { [attr: string]: unknown };

export namespace JSX {
  /** What a JSX tag gives: a compiled template, or an element descriptor (without the compiler, or a component). */
  export type Element = FkTemplate | FkElement;
  /** What can be a tag: an element's name, or a component returning what JSX can show. */
  export type ElementType = keyof IntrinsicElements | ((props: any) => Children | Promise<Children>);
  export interface ElementChildrenAttribute {
    children: {};
  }
  export type IntrinsicElements = {
    [K in keyof HTMLElementTagNameMap]: HTMLProps<HTMLElementTagNameMap[K]>;
  } & {
    // Open Graph's key (RDFa) and the page's encoding, no property of the DOM's: <meta property="og:title" content="…" />
    meta: { property?: AttrValue; charset?: AttrValue };
    // a mask icon's, no property of the DOM's
    link: { color?: AttrValue };
    /** `modal={signal}`: a modal while the signal holds its `value` (is truthy, with none); Esc, a click outside and `close()` turn it off (false, or null) */
    dialog: { modal?: Signal<any>; open?: AttrValue };
    /** `open={signal}`: open while the signal holds its `value` (a list: has it; truthy, with none); its summary sets it */
    details: { open?: AttrValue | Signal<any> };
    button: {
      /** sets the signal to its `value` (true, with none): opens that dialog, toggles that popover */
      opens?: Signal<any>;
      /** turns the signal off (false, or null) */
      closes?: Signal<any>;
      /** pressed while the signal holds its `value`, which a click sets; with none, a boolean flipped */
      toggle?: Signal<any>;
      /** a tab, selected while the signal holds its `value`: the arrow keys move between the tabs around it */
      tab?: Signal<any>;
    };
    /** `combobox={signal}`: ↑ and ↓ move the signal through its options' values, Enter clicks the active one */
    input: {
      combobox?: Signal<any>;
      // of `type="color"`, not in TypeScript's DOM yet
      alpha?: AttrValue;
      colorspace?: AttrValue;
    };
  } & {
    [K in Exclude<keyof SVGElementTagNameMap, keyof HTMLElementTagNameMap>]: OpenProps<SVGElementTagNameMap[K]>;
  } & { [tag: `${string}-${string}`]: OpenProps<HTMLElement> };
}
