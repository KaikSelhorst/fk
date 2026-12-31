// What the control flow components read from their props, the same in the
// browser (dom.ts) and on the server (server/dom.ts).
import { isSignal } from "./reactive";

/**
 * A server function where a value goes (`<form action={fn}>`): its URL. It is
 * a function, but no getter: read as one, it would run each time the page
 * shows (#490).
 */
export const urlOrValue = (v: unknown): unknown => (typeof v === "function" ? ((v as { url?: string }).url ?? v) : v);

/** A value through its getters and signals, to what they hold. */
export function readThrough(v: unknown): unknown {
  for (;;) {
    if (typeof v === "function") v = (v as { url?: string }).url ?? v();
    else if (isSignal(v)) v = v.value;
    else return v;
  }
}

/** A control flow component's live props, when compiled code passes them as thunks (see prop). */
type Thunks = { $$?: Record<string, (() => unknown) | undefined> };

/**
 * A prop of a control flow component. Compiled code passes the live ones as
 * thunks, `{ $$: { when: () => x } }`, not getters (see THUNK_PROPS in the
 * compiler): reading one calls it, as reading the getter would.
 */
export const prop = <P extends object, K extends keyof P & string>(props: P, key: K): P[K] => {
  const t = (props as Thunks).$$?.[key];
  return t !== undefined ? (t() as P[K]) : props[key];
};

/**
 * The children when they are a plain value, which a keyed callback is;
 * undefined when live (a getter or a thunk), read only when shown.
 */
export function plainChildren(props: object): unknown {
  const l = (props as Thunks).$$;
  if (l !== undefined) return l.children === undefined ? (props as { children?: unknown }).children : undefined;
  const d = Object.getOwnPropertyDescriptor(props, "children");
  return d?.get === undefined ? d?.value : undefined;
}

/** What a route shows now in the place of another (fk/router sets it, for an element's `leave`: a page change waits for none). */
export const turned: { to?: unknown } = {};
