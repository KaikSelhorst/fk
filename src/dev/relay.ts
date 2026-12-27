// fk dev's relay, in the browser: what the page logs and what fails in it,
// sent to fk dev, which writes it in its terminal with the app's file and
// line (see src/dev/log.ts). For whoever reads the terminal and not the
// browser's console: an AI assistant, mostly. fk dev writes this function
// into each page it serves (its source, as a script, before the app's
// modules run), never a build: 0 B in production.
//
// Bun's own relay (`development.console`) sends console.log and
// console.error only, with the bundle's lines; fk's warnings are
// console.warn (#137).

export function relay(): void {
  const page = () => location.pathname;
  const send = (body: unknown) => {
    try {
      void fetch("/__fk/dev/log", { method: "POST", body: JSON.stringify(body), keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
    } catch {}
  };
  // a loop that logs: the first 50 a second, then one line saying how many were left out
  // (when the second ends: sent then, even if nothing is logged after)
  let count = 0;
  let since = 0;
  let dropped = 0;
  let waiting = false;
  const leftOut = () => {
    if (dropped > 0) send({ level: "warn", args: [`${dropped} more console messages in a second, not sent`], page: page() });
    dropped = 0;
  };
  const allowed = () => {
    const now = Date.now();
    if (now - since > 1000) {
      leftOut();
      since = now;
      count = 0;
    }
    if (++count <= 50) return true;
    if (dropped++ === 0 && !waiting) {
      waiting = true;
      setTimeout(() => {
        waiting = false;
        leftOut();
      }, 1000);
    }
    return false;
  };
  /** An argument as text: an object as JSON (an element as its tag, a cycle as [cycle]), short. */
  const text = (v: unknown): string => {
    if (typeof v === "string") return v;
    // a number, a bigint, a boolean, a symbol, null, undefined: as the console writes them
    if (typeof v === "bigint") return `${v}n`;
    if ((typeof v !== "object" && typeof v !== "function") || v === null) return String(v);
    if (v instanceof Error) return v.stack?.includes(v.message) ? v.stack : `${v.name}: ${v.message}`;
    if (typeof v === "function") return `[function ${v.name || "anonymous"}]`;
    if (typeof Node !== "undefined" && v instanceof Node) return v instanceof Element ? `<${v.localName}${v.id ? "#" + v.id : ""}>` : `[${v.nodeName}]`;
    const seen = new WeakSet<object>();
    try {
      const s = JSON.stringify(v, (_, x) => {
        if (typeof x === "bigint") return `${x}n`;
        if (typeof x === "function") return `[function ${x.name || "anonymous"}]`;
        if (typeof Node !== "undefined" && x instanceof Node) return x instanceof Element ? `<${x.localName}>` : `[${x.nodeName}]`;
        if (typeof x === "object" && x !== null) {
          if (seen.has(x)) return "[cycle]";
          seen.add(x);
        }
        return x;
      });
      return s === undefined ? String(v) : s;
    } catch {
      return String(v);
    }
  };
  // an error the router caught, its error page shown: the console's as before, and an error for fk dev (see devCaught in src/routes/answers.ts)
  const consoleError = console.error;
  // (once an error: the router may render its error page more than once for it)
  const caught = new WeakSet<object>();
  (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("fk.devCaught")] = (e: unknown) => {
    consoleError.call(console, e);
    if (typeof e === "object" && e !== null) {
      if (caught.has(e)) return;
      caught.add(e);
    }
    send({ level: "caught", args: [e instanceof Error ? e.message : text(e)], stack: e instanceof Error ? e.stack : undefined, page: page() });
  };
  // console.table: its rows as a log's
  const table = console.table;
  if (typeof table === "function")
    console.table = function (this: Console, ...args: unknown[]) {
      table.apply(this, args as Parameters<Console["table"]>);
      if (allowed()) send({ level: "log", args: args.slice(0, 1).map((a) => text(a).slice(0, 4000)), page: page() });
    };
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    const original = console[level];
    console[level] = function (this: Console, ...args: unknown[]) {
      original.apply(this, args);
      // Bun's client saying it connected: noise in the terminal
      if ((level === "info" || level === "log" || level === "debug") && typeof args[0] === "string" && args[0].startsWith("[Bun] ")) return;
      if (!allowed()) return;
      // a warning's or an error's place: an Error given, or where console was called
      const err = args.find((a): a is Error => a instanceof Error);
      const stack = level === "warn" || level === "error" ? (err?.stack ?? new Error().stack) : undefined;
      send({ level, args: args.map((a) => text(a).slice(0, 4000)), stack, page: page() });
    };
  }
  /** A value as JSON can carry it, short: a cycle, an element, a function, a Map, a Set, a Date, an Error named; long lists and deep objects cut. */
  const plain = (v: unknown, depth = 0, seen = new WeakSet<object>()): unknown => {
    if (v === undefined) return "undefined";
    if (typeof v === "bigint") return `${v}n`;
    if (typeof v === "function") return `[function ${v.name || "anonymous"}]`;
    if (typeof v === "symbol") return String(v);
    if (typeof v !== "object" || v === null) return typeof v === "string" && v.length > 2000 ? v.slice(0, 2000) + "…" : v;
    if (typeof Node !== "undefined" && v instanceof Node) return v instanceof Element ? `<${v.localName}${v.id ? "#" + v.id : ""}>` : `[${v.nodeName}]`;
    if (v instanceof Date) return v.toISOString();
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    if (seen.has(v)) return "[cycle]";
    if (depth > 6) return "[…]";
    seen.add(v);
    const list = (xs: unknown[]) => {
      const out = xs.slice(0, 50).map((x) => plain(x, depth + 1, seen));
      if (xs.length > 50) out.push(`… ${xs.length - 50} more`);
      return out;
    };
    if (Array.isArray(v)) return list(v);
    if (v instanceof Set) return list([...v]);
    if (v instanceof Map) return plain(Object.fromEntries([...v].slice(0, 50).map(([k, x]) => [String(k), x])), depth, seen);
    const out: Record<string, unknown> = {};
    const keys = Object.keys(v);
    for (const k of keys.slice(0, 50)) {
      try {
        out[k] = plain((v as Record<string, unknown>)[k], depth + 1, seen);
      } catch (e) {
        out[k] = `[threw: ${e instanceof Error ? e.message : String(e)}]`;
      }
    }
    if (keys.length > 50) out["…"] = `${keys.length - 50} more keys`;
    return out;
  };
  // fk dev asking what the page shows (an assistant's tool: see src/dev/state.ts), on its live channel
  addEventListener("fk:state", (e) => {
    const id = (e as CustomEvent<string>).detail;
    const hook = (name: string) => {
      const f = (globalThis as unknown as Record<symbol, unknown>)[Symbol.for(name)];
      try {
        return typeof f === "function" ? (f as () => unknown)() : undefined;
      } catch (err) {
        return `[threw: ${err instanceof Error ? err.message : String(err)}]`;
      }
    };
    const state = {
      url: location.pathname + location.search + location.hash,
      title: document.title,
      routes: plain(hook("fk.devRoutes") ?? "(no router answered: not an app of routes/, or the page's code did not run, a save that does not parse: see errors)"),
      signals: plain(hook("fk.devSignals") ?? []),
      focused: plain(document.activeElement),
      text: (document.body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000),
    };
    // fk dev takes 512 KB: past 400 KB, each load's data and each signal's values said too large
    // (their size), the rest kept: an answer that is not "no page open"
    let body = JSON.stringify(state);
    if (body.length > 400_000) {
      const large = (v: unknown) => {
        const n = JSON.stringify(v)?.length ?? 0;
        return n > 20_000 ? `[too large to send: ${Math.round(n / 1000)} KB as JSON]` : v;
      };
      if (Array.isArray(state.routes)) state.routes = state.routes.map((r) => (typeof r === "object" && r !== null && "data" in r ? { ...r, data: large((r as { data: unknown }).data) } : r));
      if (Array.isArray(state.signals)) state.signals = state.signals.map((s) => (typeof s === "object" && s !== null && "values" in s ? { ...s, values: large((s as { values: unknown }).values) } : s));
      body = JSON.stringify(state);
    }
    try {
      void fetch("/__fk/dev/state?id=" + encodeURIComponent(id), { method: "POST", body, headers: { "content-type": "application/json" } }).catch(() => {});
    } catch {}
  });
  addEventListener("error", (e) => {
    if (!(e instanceof ErrorEvent)) return; // a resource that failed to load: the network's, not the code's
    send({ level: "uncaught", args: [e.error instanceof Error ? e.error.message : e.message], stack: e.error instanceof Error ? e.error.stack : `    at ${e.filename}:${e.lineno}:${e.colno}`, page: page() });
  });
  addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => {
    const r = e.reason;
    send({ level: "rejection", args: [r instanceof Error ? r.message : text(r)], stack: r instanceof Error ? r.stack : undefined, page: page() });
  });
}
