// Which JSX expressions stay live (the rule of fk: every expression keeps up
// with the signals it reads), and how each one is passed to the runtime.

/**
 * An expression and how it is passed to the runtime. Expressions that cannot
 * read a signal (literals, plain names) and function expressions (already
 * deferred: event handlers, list callbacks) are plain values; any other may
 * read one, so it is live: the runtime probes it and keeps a binding only if
 * it does read a signal.
 */
export interface Expr {
  code: string;
  live: boolean;
  /** compiled from `x.value`: `code` is `x`, and the runtime reads `.value` (binding a signal directly) */
  deref: boolean;
  /** a plain member path (`row.label`): reads one property, as it is (a store's text can be its sink) */
  path?: boolean;
}

export function classify(code: string): Expr {
  const c = code.trim();
  const plain = { code, live: false, deref: false };
  // a name, a number, a keyword (`true`, `null`…) or a string
  if (/^(?:[\w$\u0080-\uffff]+|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')$/.test(c)) return plain;
  // a function: `() => …`, `(e) => …`, `x => …`, `function …`
  if (/^(?:async\s+)?(?:function\b|(?:\([^()]*\)|[\w$\u0080-\uffff]+)\s*=>)/.test(c)) return plain;
  // `a.b.value`
  const m = /^([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*(?:\.[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)*)\.value$/.exec(c);
  if (m !== null) return { code: m[1]!, live: true, deref: true };
  if (/^[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*(?:\.[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)+$/.test(c)) return { code, live: true, deref: false, path: true };
  return { code, live: true, deref: false };
}
