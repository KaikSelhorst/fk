// Automatic JSX runtime used by Bun's native transpiler
// (tsconfig: "jsx": "react-jsx", "jsxImportSource": "fk").

import { FkElement, Fragment, useElements, type Component } from "./dom";
import type { Reactive } from "./reactive";

let ready = false;

export function jsx(type: string | Component<any>, props: Record<string, any>): FkElement {
  // the first element descriptor installs the runtime element path (see useElements)
  if (!ready && typeof type === "string") {
    useElements();
    ready = true;
  }
  return new FkElement(type, props);
}

export { jsx as jsxs, jsx as jsxDEV, Fragment };

interface DOMAttributes<E> {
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
