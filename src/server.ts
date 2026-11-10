// fk/server: renders a page on the server, for the browser to hydrate.
//
//   import { renderToString } from "fk/server";
//   const html = await renderToString(() => <App url={req.url} />);
//   // <div id="app">${html}</div>, then in the browser: hydrate(() => <App />, app)
//
// The app's modules must be compiled for the server: the fk plugin with
// `ssr: true` (fk/ssr-plugin as a preload, or in Bun.build). It writes each
// template as a string and loads the server's DOM layer (src/server/dom.ts).
import { createRoot } from "./reactive";
import { shared } from "./resource";
import { markup, pending } from "./server/dom";

export interface RenderOptions {
  /** how many times to render again for what loads (resources, lazy components) before giving up (default 10) */
  passes?: number;
}

/**
 * The markup of `code` (a component call: `() => <App />`), once its
 * resources and lazy components have loaded: it renders, waits for what the
 * render started loading, and renders again with it. The resources' values
 * follow the markup in a `<script type="fk/data">`, which `hydrate()` reads
 * (so the browser does not load them again) and removes.
 */
export async function renderToString(code: () => any, options: RenderOptions = {}): Promise<string> {
  const data: unknown[] = [];
  const passes = options.passes ?? 10;
  for (let pass = 1; ; pass++) {
    const wait: Promise<unknown>[] = [];
    const lazy: Promise<unknown>[] = [];
    shared.data = data;
    shared.i = 0;
    shared.wait = wait;
    pending.list = lazy;
    let html = "";
    try {
      createRoot((dispose) => {
        try {
          html = markup(code());
        } finally {
          dispose();
        }
      }, null);
    } finally {
      shared.data = null;
      shared.wait = null;
      pending.list = null;
    }
    if ((wait.length === 0 && lazy.length === 0) || pass >= passes) return data.length === 0 ? html : html + dataScript(data);
    await Promise.all([...wait, ...lazy.map((p) => p.catch(() => {}))]);
  }
}

/** The resources' values, as JSON safe inside a script element. */
function dataScript(data: unknown[]): string {
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16));
  return `<script type="fk/data">${json}</script>`;
}
