// What fk dev adds to each page (its scripts), and the open pages it tells of a save (/__fk/live).
import { type DevError, overlay } from "../../dev/overlay";
import { relay } from "../../dev/relay";

/**
 * In development: the page reloads when the server restarts (it loses this
 * connection, then reloads once it answers again); a message tells it the
 * server's modules were loaded again (routes load their data again); fk dev
 * asks it what it shows ("state <id>", for the assistant tools: see
 * src/dev/state.ts).
 */
const LIVE =
  '<script>(()=>{const s=new EventSource("/__fk/live");s.onmessage=(m)=>{if(m.data==="css")for(const l of document.querySelectorAll("link[rel=stylesheet]")){const u=new URL(l.href);if(u.origin===location.origin){u.searchParams.set("fk",Date.now());l.href=u.href}}else if(m.data==="reload")location.reload();else if(m.data.startsWith("error "))dispatchEvent(new CustomEvent("fk:error",{detail:JSON.parse(m.data.slice(6))}));else if(m.data.startsWith("state "))dispatchEvent(new CustomEvent("fk:state",{detail:m.data.slice(6)}));else if(m.data==="ok")dispatchEvent(new Event("fk:loaded"));else{dispatchEvent(new Event("fk:server"));dispatchEvent(new Event("fk:data"))}};s.onerror=()=>{s.close();const t=()=>fetch("/__fk/live",{method:"HEAD"}).then(()=>location.reload(),()=>setTimeout(t,100));setTimeout(t,100)}})()</script>';

/**
 * What a page that failed with none of the client's code on it (a plain 500, a plain 404) ends with:
 * nothing on it can load its data again, so a save that loads loads the page again, once. One that
 * answered a form is asked for as a link is: a reload would post the form again.
 */
const AGAIN = (method: string) =>
  `<script>addEventListener("fk:server",()=>{if(!document.querySelector("script[type=module]"))location.${method === "GET" ? "reload()" : "replace(location.pathname+location.search)"}})</script>`;

/** fk dev's error overlay (src/dev/overlay.ts), its source as a script each page ends with. */
const OVERLAY = `<script>(${overlay.toString()})()</script>`;

/**
 * fk dev's relay (src/dev/relay.ts), its source as a script: the page's console and its errors
 * to fk dev's terminal, with the app's files and lines (#137). Written before the app's modules
 * run (they are deferred), so what they log as they start is sent too.
 */
const RELAY = `<script>(${relay.toString()})()</script>`;

const enc = new TextEncoder();
const live = enc.encode(RELAY + LIVE + OVERLAY);

/** What a page that is another tree than the one written ends with (see nested): only a new one is right once it is saved so. */
const ANEW = (method: string) => AGAIN(method).replace('if(!document.querySelector("script[type=module]"))', "");

/**
 * The page `res` with fk dev's scripts at its end, and what failed for it (`failed`), which the overlay shows. When
 * nothing did, `look` is given its HTML once it is whole, and says what is wrong in it.
 */
export function withTools(res: Response, failed: DevError | null, method: string, look: (html: string) => DevError | null): Response {
  // (the page's policy lets the scripts with its nonce run: fk dev's too, each at the start of what it is)
  const nonce = /'nonce-([\w+/=-]+)'/.exec(res.headers.get("content-security-policy") ?? "")?.[1];
  const end = (failed: DevError | null, again: string) => {
    const tail = failed === null && again === "" ? live : enc.encode(`${failed === null ? "" : `<script type="application/json" id="fk-error">${JSON.stringify(failed).replace(/</g, "\\u003c")}</script>`}${RELAY}${LIVE}${OVERLAY}${again}`);
    return nonce === undefined ? tail : enc.encode(new TextDecoder().decode(tail).replace(/<script>(?=\(|addEventListener)/g, `<script nonce="${nonce}">`));
  };
  const again = res.status >= 400 ? AGAIN(method) : "";
  const dec = new TextDecoder();
  let html = "";
  const body = res.body!.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, c) => {
        if (failed === null) html += dec.decode(chunk, { stream: true });
        c.enqueue(chunk);
      },
      flush: (c) => {
        const wrong = failed === null ? look(html) : null;
        c.enqueue(end(failed ?? wrong, wrong !== null ? ANEW(method) : again));
      },
    }),
  );
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/** The pages open on fk dev: each one's connection to /__fk/live. */
export class OpenPages {
  private readonly open = new Set<ReadableStreamDefaultController>();
  get size() {
    return this.open.size;
  }
  /** Sends `message` to them (see LIVE). */
  tell(message: string) {
    const m = enc.encode(`data: ${message}\n\n`);
    for (const c of this.open)
      try {
        c.enqueue(m);
      } catch {
        this.open.delete(c);
      }
  }
  /** A page's connection, told first whether the server's code loads as it is now (`broken`): one that comes back after a save hears it. */
  connect(broken: DevError | null): Response {
    const { open } = this;
    return new Response(
      new ReadableStream({
        start: (c) => {
          open.add(c);
          c.enqueue(enc.encode(broken === null ? "data: ok\n\n" : `data: error ${JSON.stringify(broken)}\n\n`));
        },
        cancel: () => {
          for (const c of open) if (c.desiredSize === null) open.delete(c);
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  }
}
