// fk dev's error overlay, in the browser: a server error shown on the page
// (a load, a render, a middleware, a server function, an endpoint, the
// server's code failing to load after a save), with fk's message, the file
// and line, the code around it and the app's frames. fk dev writes this
// function into each page it serves (its source, as a script), never a
// build: 0 B in production. Errors in the browser, and the client's build
// errors, are Bun's overlay's (bun-hmr); this one is the server's.
//
// It shows `<script type="application/json" id="fk-error">` when the page
// has one (the request that rendered it failed), and each error fk dev
// sends on its live channel ("fk:error", a CustomEvent); a save that loads
// ("fk:server") takes it away. Esc or its button closes it.

/** What fk dev sends: one error, ready to show (see devErrorOf in bin/fk.ts). */
export interface DevError {
  /** a request's error, or the server's code failing to load after a save (gone once a save loads) */
  kind: "request" | "load";
  /** "Server error", "The server's code failed to load" */
  title: string;
  /** where: "GET /posts/x", "a save" */
  where: string;
  message: string;
  /** the first frame in the app's files: path relative to its folder */
  file?: string;
  line?: number;
  column?: number;
  /** the lines around it, the failing one marked */
  frame?: { n: number; text: string; at?: boolean }[];
  /** the stack, each frame marked as the app's or not (fk's, a package's) */
  stack?: { fn: string; file: string; line: number; column: number; app: boolean }[];
  /** an error's `cause`, its message */
  cause?: string;
}

export function overlay(): void {
  // once a page: fk dev's own, and a page that shows it too (the docs' demo)
  const once = Symbol.for("fk.overlay");
  if ((window as unknown as Record<symbol, boolean>)[once]) return;
  (window as unknown as Record<symbol, boolean>)[once] = true;
  const css = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: flex-start; justify-content: center;
  padding: 6vh 16px; overflow: auto; background: rgb(0 0 0 / .45); font: 14px/1.5 ui-sans-serif, system-ui, sans-serif;
  --bg: #fff; --fg: #1a1a1a; --mute: #666; --line: #e5e5e5; --code: #f6f6f6; --red: #c62828; --mark: #fdecea; }
@media (prefers-color-scheme: dark) { :host { --bg: #1c1c1e; --fg: #eee; --mute: #999; --line: #333; --code: #111; --red: #ff6b6b; --mark: #3a1f1f; } }
.box { box-sizing: border-box; width: min(960px, 100%); background: var(--bg); color: var(--fg); border-radius: 10px;
  border-top: 4px solid var(--red); box-shadow: 0 20px 60px rgb(0 0 0 / .35); padding: 20px 24px 24px; }
.head { display: flex; gap: 12px; align-items: baseline; justify-content: space-between; }
.title { color: var(--red); font-weight: 600; font-size: 15px; margin: 0; }
.where { color: var(--mute); font-size: 13px; }
button { font: inherit; font-size: 13px; color: var(--mute); background: none; border: 1px solid var(--line); border-radius: 6px; padding: 2px 10px; cursor: pointer; }
button:hover { color: var(--fg); }
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.message { margin: 14px 0 0; font-size: 15px; font-weight: 500; }
.cause { margin-top: 6px; color: var(--mute); }
.file { margin: 18px 0 6px; color: var(--mute); font: 12px/1.4 ui-monospace, monospace; }
.frame { background: var(--code); border: 1px solid var(--line); border-radius: 6px; padding: 8px 0; overflow-x: auto;
  font: 13px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.frame div { padding: 0 12px; white-space: pre; }
.frame .at { background: var(--mark); }
.frame .n { display: inline-block; min-width: 3ch; margin-right: 12px; color: var(--mute); text-align: right; user-select: none; }
details { margin-top: 16px; }
summary { cursor: pointer; color: var(--mute); font-size: 13px; }
.stack { margin-top: 6px; font: 12px/1.6 ui-monospace, monospace; }
.stack .other { color: var(--mute); }
.hint { margin-top: 16px; color: var(--mute); font-size: 12px; }
`;
  let host: HTMLElement | null = null;
  let shown: DevError["kind"] | null = null;
  const el = (tag: string, cls?: string, text?: string) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const hide = () => {
    host?.remove();
    host = null;
    shown = null;
  };
  const show = (e: DevError) => {
    hide();
    shown = e.kind;
    host = document.createElement("fk-error-overlay");
    const root = host.attachShadow({ mode: "open" });
    const style = el("style");
    style.textContent = css;
    const box = el("div", "box");
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "fk-title");
    const head = el("div", "head");
    const left = el("div");
    const title = el("h2", "title", e.title);
    title.id = "fk-title";
    left.append(title, el("div", "where", e.where));
    const close = el("button", "", "Close (Esc)");
    close.addEventListener("click", hide);
    head.append(left, close);
    box.append(head, el("pre", "message", e.message));
    if (e.cause) box.append(el("pre", "cause", "Caused by: " + e.cause));
    if (e.file) box.append(el("div", "file", `${e.file}${e.line ? `:${e.line}${e.column ? `:${e.column}` : ""}` : ""}`));
    if (e.frame && e.frame.length > 0) {
      const frame = el("div", "frame");
      for (const l of e.frame) {
        const row = el("div", l.at ? "at" : "");
        row.append(el("span", "n", String(l.n)), document.createTextNode(l.text));
        frame.append(row);
      }
      box.append(frame);
    }
    if (e.stack && e.stack.length > 0) {
      const own = e.stack.filter((f) => f.app);
      const details = el("details") as HTMLDetailsElement;
      if (own.length > 0) details.open = true;
      details.append(el("summary", "", `Stack: ${own.length} in the app, ${e.stack.length - own.length} in fk and packages`));
      const stack = el("div", "stack");
      for (const f of e.stack) stack.append(el("div", f.app ? "" : "other", `${f.fn || "(anonymous)"}  ${f.file}:${f.line}:${f.column}`));
      details.append(stack);
      box.append(details);
    }
    box.append(el("div", "hint", "fk dev shows it until the next save that loads, or Esc. The terminal has it too."));
    root.append(style, box);
    document.documentElement.append(host);
    close.focus();
  };
  addEventListener("keydown", (k) => {
    if ((k as KeyboardEvent).key === "Escape") hide();
  });
  addEventListener("fk:error", (ev) => show((ev as CustomEvent<DevError>).detail));
  // a save that loaded: any; the server's code loading, as a page (re)connects: that one's
  addEventListener("fk:server", hide);
  addEventListener("fk:loaded", () => {
    if (shown === "load") hide();
  });
  const sent = document.getElementById("fk-error");
  if (sent?.textContent) show(JSON.parse(sent.textContent));
}
