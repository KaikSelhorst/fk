// fk/server: renders a page on the server, for the browser to hydrate.
//
//   import { renderToResponse } from "fk/server";
//   Bun.serve({ fetch: (request) => renderToResponse(() => <App url={request.url} />, { request, client: "/client.js" }) });
//   // client.js: hydrate(() => <App />)
//
// renderToResponse writes the whole document (its head with the page's
// <title>, <meta> and <link>, the app in <div id="app">, the client's
// script), streamed or not, with the status a <Status> rendered.
// renderToString and renderToStream give the app's markup to place yourself.
//
// The app's modules must be compiled for the server: the fk plugin with
// `ssr: true` (fk/ssr-plugin as a preload, or in Bun.build). It writes each
// template as a string and loads the server's DOM layer (src/server/dom.ts).
import { createRoot } from "./reactive";
import { fnResponse, forFile, lateAnswer, logError, nonceOf, routeTail, statusLine } from "./routes";
import { shared } from "./resource";
import { rtl } from "./head";
import { scriptUrl } from "./elements";
import { atTop, collected, escAttr, markup, streaming, type HeadTags, type Later, type UiIds } from "./server/dom";

export interface RenderOptions {
  /** how many times to render again for what loads (resources, lazy components) before giving up (default 10) */
  passes?: number;
  /** written before the app (the document's start); the page's head tags go before its `</head>` */
  prefix?: string;
  /** written after the app (the container's end, the client's script) */
  suffix?: string;
  /**
   * a Content-Security-Policy's nonce, on the scripts a streamed page puts its content in place with
   * (`script-src 'nonce-…'`): one for each request. A page of `routes/` has the request's, `nonce()`
   */
  nonce?: string;
}

/** What one render of the page collected besides its markup (see head.ts). */
interface Page {
  head: HeadTags;
  /** the `<html>` element's attributes a `<html lang>` rendered (null: one left off) */
  html: Map<string, string | null>;
  status: number;
  /** the components' ids given so far (see uiId in server/dom.ts) */
  ids: UiIds;
  /** whether an ErrorBoundary's markers are in it (see Catcher in server/dom.ts) */
  marked: boolean;
}

const newPage = (): Page => ({ head: new Map(), html: new Map(), status: 200, ids: { of: new WeakMap(), n: 0 }, marked: false });

/** A page's resources' values by place (sent to the browser). */
type Data = Record<string, unknown>;

/** The errors of a page's failed loads, by place (see shared.failed): kept beside its data, never sent. */
const failures = new WeakMap<Data, Data>();
const failedOf = (data: Data) => {
  let f = failures.get(data);
  if (f === undefined) failures.set(data, (f = {}));
  return f;
};

/** Logs the errors of the routes' loads an ErrorBoundary of the page took, once it is written: the page answers, and nothing else says them. */
function logShown(data: Data): void {
  for (const e of (failedOf(data)["!!"] as Set<unknown> | undefined) ?? []) logError(e);
}

/**
 * One render of `code` (or of a boundary again) with the page's shared state set, then as it was: a page's load that
 * renders something (`renderToString`), up to its first `await`, runs inside the page's own render.
 */
function pass<T>(data: Data, wait: Promise<unknown>[], later: Later[] | null, page: Page, fn: () => T): T {
  const { data: outer, failed, i, k, wait: waits } = shared;
  const stream = { ...streaming };
  const kept = { ...collected };
  shared.data = data;
  shared.failed = failedOf(data);
  shared.i = shared.k = 0;
  shared.wait = wait;
  streaming.later = later;
  streaming.marked = false;
  collected.head = page.head;
  collected.html = page.html;
  collected.status = page.status;
  collected.ids = page.ids;
  try {
    return atTop(fn);
  } finally {
    page.status = collected.status;
    page.marked = streaming.marked;
    Object.assign(shared, { data: outer, failed, i, k, wait: waits });
    Object.assign(streaming, stream);
    Object.assign(collected, kept);
  }
}

/** The prefix with the page's head tags before its `</head>`. */
function prefixOf(options: RenderOptions, page: Page): string {
  const p = options.prefix ?? "";
  const at = p.lastIndexOf("</head>");
  return at < 0 ? p : p.slice(0, at) + [...page.head.values()].join("") + p.slice(at);
}

/**
 * The app's markup (`code`: `() => <App />`), once its resources and lazy
 * components have loaded: it renders, waits for what the render started
 * loading, and renders again with it. The resources' values follow the
 * markup in a `<script type="fk/data">`, which `hydrate()` reads (so the
 * browser does not load them again) and removes.
 */
export async function renderToString(code: () => unknown, options: RenderOptions = {}): Promise<string> {
  const { html, page } = await renderPage(code, options);
  return withHtml(prefixOf(options, page), page) + html + (options.suffix ?? "");
}

/** The page rendered once everything it loads has loaded, and what it collected. */
async function renderPage(code: () => unknown, options: RenderOptions): Promise<{ html: string; page: Page }> {
  const data: Record<string, unknown> = {};
  const passes = options.passes ?? 10;
  for (let n = 1; ; n++) {
    const wait: Promise<unknown>[] = [];
    const page = newPage();
    let html = "";
    try {
      pass(data, wait, null, page, () =>
        createRoot((dispose) => {
          try {
            html = markup(code());
          } finally {
            dispose();
          }
        }, null),
      );
    } catch (e) {
      // a pass that still waits for data may fail for the lack of it (a page
      // reading `data.title` before its load ends): only the last pass counts
      if (wait.length === 0 || n >= passes) throw e;
    }
    if (wait.length === 0 || n >= passes) {
      logShown(data);
      return { html: html + dataScript(data), page };
    }
    await Promise.all(wait);
  }
}

/**
 * The app as a stream: `prefix`, then its markup as soon as what it loads
 * outside any Suspense has loaded (a boundary still waiting writes its
 * fallback), then each boundary's content when its own loads end (a small
 * script puts it in the fallback's place, and its head tags in the head),
 * then the resources' values and `suffix`. Once the stream ends, the page is
 * what renderToString writes: `hydrate()` takes it over (a module script
 * runs once the page is parsed). The prefix is written at once, unless it
 * has a `</head>` for the page's head tags: then with the app's first part.
 *
 * A boundary that fails never ends the stream. What an ErrorBoundary around
 * it does not show is `late.answer`'s (a page of routes/: its error page, in
 * place of the whole page); without one, the boundary says the status, and
 * the browser renders it again (see Suspense in src/dom.ts).
 */
export function renderToStream(code: () => unknown, options: RenderOptions = {}, onShell?: (page: Page, later: number) => void, late?: Late): ReadableStream<Uint8Array> {
  const passes = options.passes ?? 10;
  const run = scriptOf(options.nonce);
  const encoder = new TextEncoder();
  // the reader gone (the client disconnected): nothing more rendered nor written, the page's owner disposed
  let cancelled = false;
  let stop = () => {};
  return new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true;
      stop();
    },
    async start(controller) {
      const write = (s: string) => {
        if (s !== "" && !cancelled) controller.enqueue(encoder.encode(s));
      };
      const held = (options.prefix ?? "").includes("</head>");
      if (!held && late?.over === undefined) write(options.prefix ?? "");
      const data: Record<string, unknown> = {};
      // the page's owner lives until the last boundary is written: they render in it
      let dispose = () => {};
      stop = () => {
        dispose();
        dispose = () => {};
      };
      try {
        let later: Later[] = [];
        let page = newPage();
        let html = "";
        for (let n = 1; ; n++) {
          const wait: Promise<unknown>[] = [];
          later = [];
          page = newPage();
          dispose();
          try {
            html = pass(data, wait, later, page, () =>
              createRoot((d) => {
                dispose = d;
                return markup(code());
              }, null),
            );
          } catch (e) {
            // as in renderPage: a pass waiting for data may fail for the lack of it
            if (wait.length === 0 || n >= passes) throw e;
          }
          if (n >= passes) break;
          if (wait.length === 0) {
            if (later.length === 0) break;
            // a boundary's load that fails with nothing to wait for (an `async` one's error()) has failed by
            // now, or in a few microtasks: rendered with it, the page answers with its status
            const failed = failedOf(data);
            const before = Object.keys(failed).length;
            for (let i = 0; i < SETTLE && Object.keys(failed).length === before; i++) await null;
            if (cancelled) return;
            if (Object.keys(failed).length === before) break;
          }
          await Promise.all(wait);
          if (cancelled) return;
        }
        onShell?.(page, later.length);
        const prefix = held ? defaults(prefixOf(options, page), page) : "";
        write((late?.over !== undefined ? inPlace(run, late.over, page, prefix, html) : prefix + html) + (later.length > 0 ? run(SWAP) : ""));
        // each boundary when its loads end, then the boundaries inside it
        // an ErrorBoundary's fallback streamed (see Catcher): its script once, its markers cleared at the end
        let caught = false;
        let marked = page.marked;
        // what failed with nothing on the page to show it: the page is late.answer's from then on
        let lost = false;
        let lose!: (failure: [unknown]) => void;
        const losing = new Promise<[unknown]>((r) => (lose = r));
        /** Whether an ErrorBoundary around a boundary shows its fallback: what is in it is not on the page. */
        const gone = (c: Later["catcher"], key: "used" | "shown") => {
          for (; c !== null; c = c.up) if (c[key]) return true;
          return false;
        };
        /** What boundary `b` threw, shown: by the browser going there (a redirect), the ErrorBoundary around it, else late.answer. */
        const fail = async (b: Later, thrown: unknown): Promise<void> => {
          let e = thrown;
          for (let c = b.catcher; ; c = c.up) {
            // a redirect thrown once its data came (the page is sent already): the browser goes there
            const to = redirected(run, e);
            if (typeof to === "string") return write(to);
            if (to !== null) e = to;
            // (a Response is the page's answer, not an error to show)
            if (c === null || e instanceof Response) break;
            // the ErrorBoundary around it: its fallback in place of its content, as written at once
            if (c.used) return;
            c.used = true;
            const { fallback, id } = c;
            try {
              // (whole, what it loads waited for: nothing sends more of it later)
              let html = "";
              for (let n = 1; ; n++) {
                const wait: Promise<unknown>[] = [];
                try {
                  html = pass(data, wait, null, { ...newPage(), ids: page.ids }, () => fallback(e));
                } catch (x) {
                  if (wait.length === 0 || n >= passes) throw x;
                }
                if (wait.length === 0 || n >= passes) break;
                await Promise.all(wait);
                if (cancelled || lost || gone(c.up, "used")) return;
              }
              write(`${caught ? "" : run(CATCH)}<template id="fk-e${id}">${html}</template>${run(`$fke("${id}")`)}`);
              caught = true;
              return;
            } catch (x) {
              // its fallback failed: the next one around it
              e = x;
            }
          }
          if (gone(b.catcher, "shown")) return;
          if (late !== undefined) {
            lost = true;
            return lose([e]);
          }
          if (!(e instanceof Response)) logError(e);
          data["!" + b.id] = 1;
          write(`<template id="fk-b${b.id}">${statusLine(e instanceof Response ? e.status : 500)}</template>${run(`$fks("${b.id}")`)}`);
        };
        const send = async (b: Later): Promise<void> => {
          let wait = b.wait;
          for (let n = 1; ; n++) {
            await Promise.all(wait);
            if (cancelled || lost || gone(b.catcher, "used")) return;
            // the shell's ids go on: a boundary's never one the page already has
            const own = { ...newPage(), ids: page.ids };
            let r: ReturnType<Later["render"]>;
            try {
              r = pass(data, [], [], own, b.render);
            } catch (e) {
              return fail(b, e);
            }
            if (r.wait.length > 0 && n < passes) {
              wait = r.wait;
              continue;
            }
            marked ||= own.marked;
            const head = r.head.size > 0 ? `<template id="fk-h${b.id}">${[...r.head.values()].join("")}</template>` : "";
            write(`<template id="fk-b${b.id}">${r.html}</template>${head}${run(`$fks("${b.id}")`)}`);
            for (const [k, v] of r.head) page.head.set(k, v);
            await Promise.all(r.inside.map(send));
            return;
          }
        };
        const failure = await Promise.race([losing, Promise.all(later.map(send)).then(() => null)]);
        if (cancelled) return;
        logShown(data);
        if (failure !== null) {
          // nothing more of this page: the one that shows the failure goes on in its stream
          stop();
          const res = await late!.answer(failure[0], page);
          const to = redirected(run, res);
          if (typeof to === "string") write(to + (late!.end ?? ""));
          else if (!goesOn.has(res)) {
            // no error page: the status alone, and no script of the client's (it would render the page that failed)
            const text = statusLine(res.status);
            write(inPlace(run, page, { ...newPage(), head: new Map([["title", `<title>${text}</title>`]]) }, options.prefix ?? "", `<h1>${text}</h1>`) + (late!.end ?? ""));
          } else {
            const reader = (res.body as ReadableStream<Uint8Array>).getReader();
            stop = () => void reader.cancel();
            if (cancelled) return stop();
            for (let r = await reader.read(); !r.done && !cancelled; r = await reader.read()) controller.enqueue(r.value);
          }
          if (!cancelled) controller.close();
          return;
        }
        // the ErrorBoundaries' markers left (none failed inside them): gone, as the page written at once has none
        if (marked) write(run(CLEAR));
        write(dataScript(data) + (options.suffix ?? ""));
        controller.close();
      } catch (e) {
        if (!cancelled) controller.error(e);
      } finally {
        dispose();
      }
    },
  });
}

/** What a streamed page does with a failure nothing on it shows (see renderToStream). */
interface Late {
  /** the page of it, which goes on in this one's stream (in goesOn), a redirect, or any other answer: its status is shown */
  answer: (error: unknown, sent: Page) => Promise<Response>;
  /** this page is such a page: what the one it takes the place of collected */
  over: Page | undefined;
  /** the document's end, without the client's script */
  end: string | undefined;
}
/** The requests whose page failed once its start was sent, with what that page collected. */
const overs = new WeakMap<Request, Page>();
/** The Responses that go on in a stream already sent (see Late). */
const goesOn = new WeakSet<Response>();

/** The microtasks a boundary's load may take to fail and still give the page its status (a middleware's locals, the load, its result). */
const SETTLE = 30;

/** An inline script of fk's, with the page's nonce when it has one. */
type Run = (code: string) => string;
const scriptOf = (nonce: string | undefined): Run => {
  const open = nonce === undefined ? "<script>" : `<script nonce="${escAttr(nonce)}">`;
  return (code) => `${open}${code}</script>`;
};

/**
 * A redirect as a script in a page already sent (null: `e` is none). One to a javascript: URL would run
 * in the page, as no Location header does: an error, as redirect()'s.
 */
function redirected(run: Run, e: unknown): string | Error | null {
  const to = e instanceof Response && e.status >= 300 && e.status < 400 ? e.headers.get("location") : null;
  if (to === null) return null;
  if (scriptUrl("href", to)) return new Error("a redirect to a javascript: URL, which would run as code in the page: redirect to a path or a URL");
  return run(`location.replace(${JSON.stringify(to).replace(/</g, "\\u003c")})`);
}

/**
 * A page in place of the one whose start is sent (`sent`): its markup in the container, its head's
 * tags in the head (those of `prefix` too: its error page's CSS), the `<html>`'s attributes; the tags
 * only the page before had go.
 */
function inPlace(run: Run, sent: Page, page: Page, prefix: string, html: string): string {
  const now = new Set(page.head.values());
  const old = [...sent.head.values()].filter((t) => !now.has(t)).join("");
  const tags = /<head(?:\s[^>]*)?>([^]*)<\/head>/i.exec(prefix)?.[1] ?? "";
  // (a plain page: its tags are not in the prefix)
  const own = [...now].filter((t) => !tags.includes(t)).join("");
  const attrs = new Set([...sent.html.keys(), ...page.html.keys()]);
  if (attrs.has("lang")) attrs.add("dir");
  const args = JSON.stringify([[...attrs], /<html(?:\s[^>]*)?>/i.exec(prefix)?.[0] ?? ""]).replace(/</g, "\\u003c");
  return `<template id="fk-o">${old}</template><template id="fk-n">${tags}${own}</template><template id="fk-p">${html}</template>${run(`(${OVER})(${args})`)}`;
}

/** inPlace()'s script (its own element, and the templates, go with the page before). */
const OVER =
  "function(a){var d=document,h=d.head,t=function(i){return d.getElementById('fk-'+i).content},same=function(e){return[...h.children].find(function(x){return x.isEqualNode(e)})},e,k,r;" +
  "for(e of[...t('o').children])(e=same(e))&&e.remove();" +
  "for(e of[...t('n').children])e.localName!=='script'&&!same(e)&&h.append(e);" +
  "r=new DOMParser().parseFromString(a[1],'text/html').documentElement;for(k of a[0])r.hasAttribute(k)?d.documentElement.setAttribute(k,r.getAttribute(k)):d.documentElement.removeAttribute(k);" +
  "d.currentScript.parentNode.replaceChildren(t('p'))}";

export interface ResponseOptions extends RenderOptions {
  /** the request: a search engine's crawler (by its user agent) gets the whole page at once, never streamed */
  request?: Request;
  /** stream the page (default true): each Suspense's content when it loads */
  stream?: boolean;
  /**
   * the client's module script(s), written at the end of the body (unless
   * `suffix` is given); by default, the client the fk CLI serves (`fk dev
   * server.tsx`, `fk build server.tsx`)
   */
  client?: string | string[];
  /**
   * the client's stylesheet(s), linked in the head (unless `prefix` is
   * given); by default, the CSS the fk CLI bundled from the client's code
   * (`import "./a.css"`, CSS modules): built, written in the head when
   * small (up to 4 kB gzip), else linked
   */
  styles?: string | string[];
  /** more of the head, as HTML (stylesheets, fonts), unless `prefix` is given */
  head?: string;
  /** the document's language (`<html lang>`, and `dir="rtl"` for one written right to left: Arabic, Hebrew…), unless `prefix` is given */
  lang?: string;
  /** more headers (content-type is text/html) */
  headers?: HeadersInit;
}

/** Search engines and link previews: they read the page's head and content as it first arrives. */
const CRAWLER =
  /bot\b|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|outbrain|pinterest|vkshare|w3c_validator|whatsapp|telegrambot|discordbot|google-inspectiontool|lighthouse/i;

/** Whether a language is written right to left (see head.ts), each asked once. */
const directions = new Map<string, boolean>();
function rightToLeft(lang: string): boolean {
  let r = directions.get(lang);
  if (r === undefined) directions.set(lang, (r = rtl(lang)));
  return r;
}

/**
 * The page as a Response (for Bun.serve): the whole document, unless
 * `prefix`/`suffix` give it (a doctype, a head with the page's `<title>`,
 * `<meta>` and `<link>`, the app in `<div id="app">`, the client's script),
 * with the status a `<Status>` rendered. Streamed by default; for a crawler
 * (`request`), written at once with every Suspense's content, so the head
 * and the page it reads are complete. Streamed, the status and the head are
 * those of the page's first part, and each boundary's head tags reach the
 * head with its content. A server function's call (`request`, a POST to
 * /__fk/fn/…) is answered instead: a server of one's own needs nothing more
 * for them (no middleware: there are no routes).
 */
export async function renderToResponse(code: () => unknown, options: ResponseOptions = {}): Promise<Response> {
  const request = options.request;
  if (request !== undefined && request.method === "POST") {
    const fn = await fnResponse([], request);
    if (fn !== null) return fn;
  }
  try {
    return await respond(code, options);
  } catch (e) {
    // a Response thrown while rendering (a load's redirect() or error()) is sent instead of the page
    if (e instanceof Response) return e;
    throw e;
  }
}

async function respond(code: () => unknown, options: ResponseOptions): Promise<Response> {
  const request = options.request;
  const headers = new Headers(options.headers);
  if (!headers.has("content-type")) headers.set("content-type", "text/html; charset=utf-8");
  // a page of routes/: what fails once its start is sent is its error page's (see pageResponse)
  const answer = request !== undefined ? lateAnswer(request) : undefined;
  const nonce = options.nonce ?? (answer !== undefined ? nonceOf(request!) : undefined);
  // the client: given, or the fk CLI's (fk dev: Bun's dev server's script tags, with hot module replacement)
  const scripts =
    options.client === undefined && process.env.FK_CLIENT_HTML
      ? [nonce === undefined ? process.env.FK_CLIENT_HTML : process.env.FK_CLIENT_HTML.replaceAll("<script>", `<script nonce="${escAttr(nonce)}">`)]
      : ([] as string[]).concat(options.client ?? process.env.FK_CLIENT ?? []).map((src) => `<script type="module" src="${escAttr(src)}"></script>`);
  // its CSS: given, or the fk CLI's (fk dev: Bun's dev server's link tags;
  // built, a small stylesheet written in the page)
  const styles =
    options.styles === undefined && process.env.FK_CLIENT_HTML
      ? (process.env.FK_CLIENT_HEAD ?? "")
      : options.styles === undefined && process.env.FK_CLIENT_STYLE
        ? `<style>${process.env.FK_CLIENT_STYLE}</style>`
        : ([] as string[])
          .concat(options.styles ?? (process.env.FK_CLIENT_CSS || []))
          .map((href) => `<link rel="stylesheet" href="${escAttr(href)}">`)
          .join("");
  // the CLI's client, built: its scripts fetched at once (they import each
  // other: found only one after the other), before the page has streamed
  const preload = options.client === undefined && !process.env.FK_CLIENT_HTML ? (process.env.FK_CLIENT_PRELOAD ?? "") : "";
  // the page's start the same on every request (the head before the page's
  // own tags): a server compressing the page compresses it once (see whole)
  const lead = options.prefix === undefined ? `<!doctype html><html${options.lang ? ` lang="${escAttr(options.lang)}"${rightToLeft(options.lang) ? ' dir="rtl"' : ""}` : ""}><head>${CHARSET}${VIEWPORT}${styles}${preload}` : null;
  const start = (page: Page): Start | undefined =>
    lead === null || page.head.has("meta:charset") || page.head.has("meta:viewport") ? undefined : { lead: withHtml(lead, page), head: options.head ?? "" };
  const doc: RenderOptions = {
    passes: options.passes,
    nonce,
    prefix: options.prefix ?? `${lead}${options.head ?? ""}</head><body><div id="app">`,
    // (a page's fonts for other scripts, at its end: fk build's FK_ROUTE_LATE, see routeHead; none, and this is not in it)
    // (without routes/, the client's: fk build's FK_CLIENT_LATE, for its own CSS only)
    suffix:
      options.suffix ??
      `</div>${scripts.join("")}${process.env.FK_ROUTE_LATE && options.request !== undefined ? routeTail(options.request) : ""}${process.env.FK_CLIENT_LATE && options.styles === undefined ? `<link rel="stylesheet" href="${process.env.FK_CLIENT_LATE}">` : ""}</body></html>`,
  };
  const crawler = CRAWLER.test(options.request?.headers.get("user-agent") ?? "");
  // (a page the build writes: nobody waits for its start, and the scripts that put a part in its place would have the
  // build's nonce, in no policy: #523)
  if (options.stream === false || crawler || (request !== undefined && forFile(request))) {
    const { html, page } = await renderPage(code, doc);
    return whole(defaults(prefixOf(doc, page), page) + html + doc.suffix, page.status, headers, start(page));
  }
  let status = 200;
  // the boundaries still loading once the shell is written (-1: no shell yet)
  let pending = -1;
  let shellPage: Page | undefined;
  let shell!: () => void;
  const first = new Promise<void>((r) => (shell = r));
  const over = request !== undefined ? overs.get(request) : undefined;
  const body = renderToStream(
    code,
    doc,
    (page, later) => {
      status = page.status;
      pending = later;
      shellPage = page;
      shell();
    },
    answer && {
      answer: (e, sent) => {
        // (failed again in the page shown for a failure: the document has what that one collected)
        overs.set(request!, sent);
        return answer(e);
      },
      over,
      end: options.suffix ?? "</div></body></html>",
    },
  );
  // the status is known once the page's first part has rendered (or the render failed)
  const reader = body.getReader();
  // (a prefix with no </head> is written before it: kept, and the next piece waited for)
  const before: Uint8Array[] = [];
  let head = reader.read();
  for (;;) {
    const r = await Promise.race([first, head]);
    if (shellPage !== undefined || r === undefined || r.done) break;
    before.push(r.value);
    head = reader.read();
  }
  // nothing left to wait for: the page whole, at once
  if (pending === 0) {
    const parts = before;
    for (let r = await head; !r.done; r = await reader.read()) parts.push(r.value);
    const all = parts.length === 1 ? parts[0]! : Buffer.concat(parts);
    if (over === undefined) return whole(all, status, headers, start(shellPage!));
    const res = new Response(all as BodyInit, { status, headers });
    goesOn.add(res);
    return res;
  }
  const rest = new ReadableStream<Uint8Array>({
    // the client gone: the render stops (see renderToStream)
    cancel: (reason) => reader.cancel(reason),
    async start(controller) {
      try {
        for (const b of before) controller.enqueue(b);
        for (let r = await head; !r.done; r = await reader.read()) controller.enqueue(r.value);
        controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
  });
  const res = new Response(rest, { status, headers });
  if (over !== undefined) goesOn.add(res);
  return res;
}

/**
 * The start of a page that every request to it shares: `lead` (the
 * document's start, the same for the app) then `head` (the `head` option:
 * the same string for every request to a route, from routeHead).
 */
interface Start {
  lead: string;
  head: string;
}

/**
 * A page rendered whole (no Suspense still loading): the Response, its body
 * also under `Symbol.for("fk.page")`, and its shared start under
 * `Symbol.for("fk.start")`, for a server that compresses it (fk build's)
 * with no stream to read, the start compressed once.
 */
function whole(body: string | Uint8Array, status: number, headers: Headers, start: Start | undefined): Response {
  const res = new Response(body as BodyInit, { status, headers });
  const r = res as unknown as Record<symbol, unknown>;
  r[PAGE] = body;
  if (start !== undefined) r[START] = start;
  return res;
}
const PAGE = Symbol.for("fk.page");
const START = Symbol.for("fk.start");

const CHARSET = '<meta charset="utf-8">';
const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">';

/**
 * The document's `<html>` with the page's attributes (`<html lang="en" />`)
 * over those there: with a `lang` and no `dir`, `dir="rtl"` for a language
 * written right to left, none otherwise.
 */
function withHtml(prefix: string, page: Page): string {
  if (page.html.size === 0) return prefix;
  const tag = /<html(\s[^>]*)?>/i.exec(prefix);
  if (tag === null) return prefix;
  // each attribute as it is written: the prefix's as they are there (HTML already, either quotes), the page's escaped
  const all = new Map<string, string | null>();
  for (const m of (tag[1] ?? "").matchAll(/([^\s=]+)(\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g)) all.set(m[1]!.toLowerCase(), ` ${m[1]}${m[2] === undefined ? "" : m[2].replace(/^\s*=\s*/, "=")}`);
  const set = (k: string, v: string | null) => all.set(k, v === null ? null : v === "" ? ` ${k}` : ` ${k}="${escAttr(v)}"`);
  for (const [k, v] of page.html) set(k, v);
  if (page.html.has("lang") && !page.html.has("dir")) {
    const lang = page.html.get("lang");
    set("dir", lang && rightToLeft(lang) ? "rtl" : null);
  }
  let html = "<html";
  for (const v of all.values()) if (v !== null) html += v;
  return prefix.slice(0, tag.index) + html + ">" + prefix.slice(tag.index + tag[0].length);
}

/** The generated head's defaults give way to the page's own (its charset, its viewport, its `<html>`'s attributes). */
function defaults(prefix: string, page: Page): string {
  let p = withHtml(prefix, page);
  if (page.head.has("meta:charset")) p = p.replace(CHARSET, "");
  if (page.head.has("meta:viewport")) p = p.replace(VIEWPORT, "");
  return p;
}

/**
 * The script that puts a boundary's content in place (written once, before
 * the first): the nodes between `<!--fk-b<id>-->` and `<!--/fk-b<id>-->` (the
 * fallback) give way to the template's content, its head tags go to the
 * head (in place of those with the same key), and the templates, comments
 * and scripts leave, so the page ends as renderToString writes it.
 */
const SWAP =
  "$fks=function(i){var d=document,t=d.getElementById('fk-b'+i),h=d.getElementById('fk-h'+i),w=d.createTreeWalker(d,128),s,n,x,e,k,q;" +
  "while((s=w.nextNode())&&s.data!=='fk-b'+i);if(!s){t.remove();h&&h.remove();d.currentScript.remove();return}for(n=s.nextSibling;n.nodeType!==8||n.data!=='/fk-b'+i;n=x){x=n.nextSibling;n.remove()}" +
  "s.replaceWith(t.content);n.remove();t.remove();" +
  "if(h){for(e of[...h.content.children]){if(e.localName==='title'){d.title=e.textContent;d.head.querySelector('title').dataset.fk='title'}else{k=e.getAttribute('data-fk');q=k&&d.head.querySelector('[data-fk=\"'+CSS.escape(k)+'\"]');q?q.replaceWith(e):d.head.append(e)}}h.remove()}" +
  "d.currentScript.remove()};document.currentScript.remove()";

/**
 * The script that shows an ErrorBoundary's fallback (written once, before the first): the nodes between
 * `<!--fk-e<id>-->` and `<!--/fk-e<id>-->` give way to the template's content, a boundary still waiting
 * inside them going with them. With no such comments (what is around it failed already, its own fallback
 * there), nothing is shown.
 */
const CATCH =
  "$fke=function(i){var d=document,t=d.getElementById('fk-e'+i),w=d.createTreeWalker(d,128),s,n,x;" +
  "while((s=w.nextNode())&&s.data!=='fk-e'+i);if(!s){t.remove();d.currentScript.remove();return}for(n=s.nextSibling;n.nodeType!==8||n.data!=='/fk-e'+i;n=x){x=n.nextSibling;n.remove()}" +
  "s.replaceWith(t.content);n.remove();t.remove();d.currentScript.remove()};document.currentScript.remove()";
/** The ErrorBoundaries' markers left at the end of a streamed page: removed. */
const CLEAR =
  "(function(){var w=document.createTreeWalker(document,128),r=[],n;while(n=w.nextNode())if(/^\\/?fk-e\\d+$/.test(n.data))r.push(n);r.forEach(function(n){n.remove()});document.currentScript.remove()})()";

/** The resources' values, as JSON safe inside a script element (nothing if there are none). */
function dataScript(data: Record<string, unknown>): string {
  if (Object.keys(data).length === 0) return "";
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16));
  return `<script type="fk/data">${json}</script>`;
}
