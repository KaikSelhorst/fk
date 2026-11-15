// What the control flow components read from their props, the same in the
// browser (dom.ts) and on the server (server/dom.ts).
import { isSignal } from "./reactive";

/** A value through its getters and signals, to what they hold. */
export function unwrap(v: unknown): unknown {
  for (;;) {
    if (typeof v === "function") v = v();
    else if (isSignal(v)) v = v.value;
    else return v;
  }
}

/**
 * A prop of a control flow component. Compiled code passes the live ones as
 * thunks, `{ $$: { when: () => x } }`, not getters (see THUNK_PROPS in the
 * compiler): reading one calls it, as reading the getter would.
 */
export const prop = (props: any, key: string): any => {
  const t = props.$$?.[key];
  return t !== undefined ? t() : props[key];
};

/**
 * The children when they are a plain value, which a keyed callback is;
 * undefined when live (a getter or a thunk), read only when shown.
 */
export function plainChildren(props: any): unknown {
  const l = props.$$;
  if (l !== undefined) return l.children === undefined ? props.children : undefined;
  const d = Object.getOwnPropertyDescriptor(props, "children");
  return d?.get === undefined ? d?.value : undefined;
}
