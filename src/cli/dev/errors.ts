// What fails in the app under fk dev: written in the terminal, shown by the page's overlay, kept for the assistant tools.
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { format as formatArgs } from "node:util";
import { devErrorOf, formatError, requestLine } from "../../dev/log";
import { nesting } from "../../dev/nesting";
import type { DevError } from "../../dev/overlay";
import { sharedWrites } from "../../dev/shared";
import { Ring } from "../../dev/state";
import type { AppFiles } from "./files";
import { type OpenPages, withTools } from "./page";

/** `r` as the terminal names it: a navigation's data request by its page's path, "(data)". */
const where = (r: Request) => {
  const p = new URL(r.url).pathname;
  const data = /^(.*?)\/__fk\/[\w-]+\.json$/.exec(p);
  return data !== null ? `${r.method} ${data[1] || "/"} (data)` : `${r.method} ${p}`;
};

/** The answer when the server's code has not loaded: a 500 whose page the overlay is on. */
export const notLoaded = async () => new Response("<!doctype html><title>500 Internal Server Error</title><h1>500 Internal Server Error</h1>", { status: 500, headers: { "content-type": "text/html; charset=utf-8" } });

export type Errors = ReturnType<typeof devErrors>;

/**
 * The overlay's errors: those fk/routes catches while a request is answered
 * (a load, a render, a middleware, a server function, an endpoint), kept for
 * the request's page or sent to the open pages; the server's code failing to
 * load after a save, shown on every page until a save that loads. Each is
 * written in the terminal as the overlay has it (formatError), once the
 * request is answered: with the request, the app's file and line, its frames.
 */
export function devErrors(files: AppFiles, pages: OpenPages) {
  const { root, ours, fks } = files;
  const answering = new AsyncLocalStorage<{ request: Request; errors: unknown[]; raw: string[]; done?: boolean }>();
  // for the assistant tools (src/dev/state.ts): the errors seen, and the terminal's last lines
  const errorsSeen = new Ring<DevError & { time: string; otherFrames?: number }>(50);
  const lines = new Ring<string>(500);
  /** An error written in the terminal as the overlay shows it, and kept for the `errors` tool. */
  const report = (e: DevError) => {
    console.error(formatError(e));
    // (the app's frames only, the others counted: as the terminal has it)
    const others = (e.stack ?? []).filter((f) => !f.app).length;
    errorsSeen.push({ ...e, ...(e.stack !== undefined ? { stack: e.stack.filter((f) => f.app) } : {}), ...(others > 0 ? { otherFrames: others } : {}), time: new Date().toISOString() });
  };
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      for (const l of formatArgs(...args).replace(/\x1b\[[0-9;]*m/g, "").split("\n")) lines.push(l);
    };
  }
  /** What failed, wherever: fk/routes tells it here (see devError in src/routes/answers.ts), `at` where. */
  const failed = (error: unknown, at?: string) => {
    const store = answering.getStore();
    // while its request is answered: printed with it, on its page; after (an after() callback): now, on the open pages
    if (store !== undefined && !store.done) {
      if (!store.errors.includes(error)) store.errors.push(error);
      return;
    }
    // (a socket's event: where, from the platform, see src/platform/bun.ts)
    const e = devErrorOf(error, "request", at ?? (store !== undefined ? `${where(store.request)}, after its response` : "outside a request"), root, ours);
    report(e);
    pages.tell("error " + JSON.stringify(e));
  };
  (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devError")] = failed;
  // an element's innerHTML, as the server writes it (see nested)
  (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devRaw")] = (html: string) => void (html.includes("<") && answering.getStore()?.raw.push(html));
  /** What HTML does not keep in a page fk rendered, once it is whole: an error, on that page and in the terminal. */
  const nested = (html: string, raw: string[], request: Request): DevError | null => {
    const lines = html.includes("<!--[-->") ? nesting(html, raw) : [];
    if (lines.length === 0) return null;
    const e: DevError = {
      kind: "markup",
      title: "Markup that HTML does not keep",
      where: where(request),
      message: `${lines.join("\n")}\nThe browser builds another page than the one written, which the page's code cannot take over: its buttons may do nothing. (Reached by a link it works: no HTML is read then.)`,
    };
    report(e);
    return e;
  };
  // a module's signal or store written for a request: every reader's (see src/dev/shared.ts)
  (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devShared")] = sharedWrites({
    inRequest: () => answering.getStore() !== undefined,
    fks,
    apps: ours,
    said: ({ file, line }) => {
      let text = "";
      try {
        text = readFileSync(file, "utf8").split("\n")[line - 1]?.trim().slice(0, 200) ?? "";
      } catch {}
      console.warn(
        `\x1b[33mfk\x1b[0m ${relative(root, file)}:${line}: a signal or a store of a module is written while a request is answered${text === "" ? "" : `:\n    ${text}\n `} The server has one for every reader: what it is given for this one is sent to the others. fk expected a request's data in its load (data, layoutData()), its middleware's locals() or a context(); a signal made in the component is this page's alone.`,
      );
    },
  });
  const errors = {
    seen: errorsSeen,
    lines,
    report,
    failed,
    /** The server's code failing to load, since the last save (null: it loads). */
    broken: null as DevError | null,
    /** `e`, thrown as the server's code was loaded. */
    ofLoad: (e: unknown, at: string) => devErrorOf(e, "load", at, root, ours),
    /** The answer `handle` gives `request`, with fk dev's scripts when it is a page: what fails is said, on that page or on the open ones. */
    async answer(request: Request, handle: () => Promise<Response>): Promise<Response> {
      const store: { request: Request; errors: unknown[]; raw: string[]; done?: boolean } = { request, errors: [], raw: [] };
      const started = performance.now();
      let res: Response;
      try {
        res = await answering.run(store, handle);
      } catch (e) {
        // thrown past fk/routes (respond gives it back after its callbacks): a 500, its page the overlay's
        if (!store.errors.includes(e)) store.errors.push(e);
        // a page asked by the browser: one the overlay shows on; a navigation's data, a call, a fetch: a 500 as a server sends it
        const page = request.method === "GET" && !request.headers.has("x-fk-data") && !request.url.includes("/__fk/") && (request.headers.get("accept") ?? "").includes("text/html");
        res = page ? await notLoaded() : new Response("Internal Server Error", { status: 500 });
      }
      const html = res.body !== null && !!res.headers.get("content-type")?.includes("text/html");
      // what failed while answering: on this page when it is one, else on the open pages (a navigation's data, a call, a fetch)
      store.done = true;
      const failed = store.errors.length > 0 ? devErrorOf(store.errors[0], "request", where(request), root, ours) : errors.broken;
      // the terminal: what failed while answering, then the request
      for (const e of store.errors) report(e === store.errors[0] ? failed! : devErrorOf(e, "request", where(request), root, ours));
      console.log(requestLine(request, res.status, performance.now() - started));
      if (!html) {
        if (store.errors.length > 0) pages.tell("error " + JSON.stringify(failed));
        return res;
      }
      return withTools(res, failed, request.method, (html) => nested(html, store.raw, request));
    },
  };
  return errors;
}
