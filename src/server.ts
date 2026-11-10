// fk/server: renders a page on the server, for the browser to hydrate.
//
//   import { renderToString, renderToStream } from "fk/server";
//   const html = await renderToString(() => <App url={req.url} />);
//   // or, streamed: the page at once, each Suspense's content when it loads
//   new Response(renderToStream(() => <App />, { prefix: "<div id=app>", suffix: "</div>…" }))
//   // then in the browser: hydrate(() => <App />, app)
//
// The app's modules must be compiled for the server: the fk plugin with
// `ssr: true` (fk/ssr-plugin as a preload, or in Bun.build). It writes each
// template as a string and loads the server's DOM layer (src/server/dom.ts).
import { createRoot } from "./reactive";
import { shared } from "./resource";
import { markup, streaming, type Later } from "./server/dom";

export interface RenderOptions {
  /** how many times to render again for what loads (resources, lazy components) before giving up (default 10) */
  passes?: number;
}

export interface StreamOptions extends RenderOptions {
  /** written first, right away (the document's start: `<!doctype html>…<div id="app">`) */
  prefix?: string;
  /** written last, once every boundary is in (the container's end, the client's script) */
  suffix?: string;
}

/** One render of `code` (or, with `owner`, of a boundary again) with the page's shared state set, then reset. */
function pass<T>(data: Record<string, unknown>, wait: Promise<unknown>[], later: Later[] | null, fn: () => T): T {
  shared.data = data;
  shared.i = shared.k = 0;
  shared.wait = wait;
  streaming.later = later;
  try {
    return fn();
  } finally {
    shared.data = null;
    shared.wait = null;
    streaming.later = null;
  }
}

/**
 * The markup of `code` (a component call: `() => <App />`), once its
 * resources and lazy components have loaded: it renders, waits for what the
 * render started loading, and renders again with it. The resources' values
 * follow the markup in a `<script type="fk/data">`, which `hydrate()` reads
 * (so the browser does not load them again) and removes.
 */
export async function renderToString(code: () => any, options: RenderOptions = {}): Promise<string> {
  const data: Record<string, unknown> = {};
  const passes = options.passes ?? 10;
  for (let n = 1; ; n++) {
    const wait: Promise<unknown>[] = [];
    let html = "";
    pass(data, wait, null, () =>
      createRoot((dispose) => {
        try {
          html = markup(code());
        } finally {
          dispose();
        }
      }, null),
    );
    if (wait.length === 0 || n >= passes) return html + dataScript(data);
    await Promise.all(wait);
  }
}

/**
 * The page as a stream: `prefix`, then the markup of `code` as soon as what
 * it loads outside any Suspense has loaded (a boundary still waiting writes
 * its fallback), then each boundary's content when its own loads end (with a
 * small script that puts it in the fallback's place), then the resources'
 * values and `suffix`. Once the stream ends, the page is what renderToString
 * writes: `hydrate()` takes it over (a module script runs after the page is
 * parsed).
 */
export function renderToStream(code: () => any, options: StreamOptions = {}): ReadableStream<Uint8Array> {
  const passes = options.passes ?? 10;
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (s: string) => {
        if (s !== "") controller.enqueue(encoder.encode(s));
      };
      write(options.prefix ?? "");
      const data: Record<string, unknown> = {};
      // the page's owner lives until the last boundary is written: they render in it
      let dispose = () => {};
      try {
        let later: Later[] = [];
        let html = "";
        for (let n = 1; ; n++) {
          const wait: Promise<unknown>[] = [];
          later = [];
          dispose();
          html = pass(data, wait, later, () =>
            createRoot((d) => {
              dispose = d;
              return markup(code());
            }, null),
          );
          if (wait.length === 0 || n >= passes) break;
          await Promise.all(wait);
        }
        write(html + (later.length > 0 ? SWAP : ""));
        // each boundary when its loads end, then the boundaries inside it
        const send = async (b: Later): Promise<void> => {
          let wait = b.wait;
          for (let n = 1; ; n++) {
            await Promise.all(wait);
            const r = pass(data, [], [], b.render);
            if (r.wait.length > 0 && n < passes) {
              wait = r.wait;
              continue;
            }
            write(`<template id="fk-b${b.id}">${r.html}</template><script>$fks("${b.id}")</script>`);
            await Promise.all(r.inside.map(send));
            return;
          }
        };
        await Promise.all(later.map(send));
        write(dataScript(data) + (options.suffix ?? ""));
        controller.close();
      } catch (e) {
        controller.error(e);
      } finally {
        dispose();
      }
    },
  });
}

/**
 * The script that puts a boundary's content in place (written once, before
 * the first): the nodes between `<!--fk-b<id>-->` and `<!--/fk-b<id>-->` (the
 * fallback) give way to the template's content; the template, the comments
 * and the scripts leave, so the page ends as renderToString writes it.
 */
const SWAP =
  "<script>$fks=function(i){var d=document,t=d.getElementById('fk-b'+i),w=d.createTreeWalker(d,128),s,n,x;" +
  "while((s=w.nextNode())&&s.data!=='fk-b'+i);for(n=s.nextSibling;n.nodeType!==8||n.data!=='/fk-b'+i;n=x){x=n.nextSibling;n.remove()}" +
  "s.replaceWith(t.content);n.remove();t.remove();d.currentScript.remove()};document.currentScript.remove()</script>";

/** The resources' values, as JSON safe inside a script element (nothing if there are none). */
function dataScript(data: Record<string, unknown>): string {
  if (Object.keys(data).length === 0) return "";
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16));
  return `<script type="fk/data">${json}</script>`;
}

