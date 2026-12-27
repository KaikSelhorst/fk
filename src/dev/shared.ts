// fk dev, on the server: a module's signal or store written while a request is
// answered. One is made for the whole server, so what it is given for a reader
// is every reader's: right in the browser, another's name in a page here (#492).
import { parseStack } from "./log";

/** Where a write is. */
export interface SharedWrite {
  file: string;
  line: number;
}

/**
 * What src/reactive.ts and src/store.ts tell (see watching). `inRequest`:
 * whether a request is being answered here; `fks`, `apps`: whose a file is;
 * `said`: called once for each place that writes one.
 */
export function sharedWrites(o: { inRequest(): boolean; fks(file: string): boolean; apps(file: string): boolean; said(at: SharedWrite): void }) {
  /** the signals, and the stores' plain objects, made outside of a request: a module's */
  const shared = new WeakSet<object>();
  const places = new Set<string>();
  const add = (v: unknown) => {
    const next = [v];
    while (next.length > 0) {
      const x = next.pop();
      if (x === null || typeof x !== "object" || shared.has(x)) continue;
      shared.add(x);
      if (Array.isArray(x)) for (const i of x) next.push(i);
      else if (Object.getPrototypeOf(x) === Object.prototype) for (const d of Object.values(Object.getOwnPropertyDescriptors(x))) next.push(d.value);
    }
  };
  return {
    made(x: object) {
      if (!o.inRequest()) add(x);
    },
    wrote(x: object) {
      if (!shared.has(x) || !o.inRequest()) return;
      // the code that writes it: the app's, right above fk's (a signal of fk's own, that fk writes, is not the app's)
      const at = parseStack(new Error().stack ?? "").find((f) => /^(?:\/|[A-Za-z]:)/.test(f.file) && !o.fks(f.file));
      if (at === undefined || !o.apps(at.file) || places.has(at.file + ":" + at.line)) return;
      places.add(at.file + ":" + at.line);
      o.said({ file: at.file, line: at.line });
    },
  };
}
