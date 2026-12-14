// Firefox control via WebDriver BiDi, using only Bun APIs (cdp.ts's counterpart for Chrome and Edge).
// The Firefox of browsers.json, downloaded the first time (browsers.ts); FIREFOX=/path: another one.
//
// Driven by BiDi, Firefox's window is never focused by itself (headless or not): its page would have no
// focus events, no :focus-visible, and Enter or Space on a button no click. openFirefox focuses it from
// the browser's own side (system access, given to this test browser only), as a user's click on it does.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import type { Transport } from "./cdp.ts";
import { browser } from "./browsers.ts";

/** Reads a stream until `re` matches what it printed. */
async function until(s: ReadableStream<Uint8Array>, re: RegExp, ms: number): Promise<RegExpMatchArray> {
  const dec = new TextDecoder();
  let seen = "";
  const timer = Bun.sleep(ms).then(() => {
    throw new Error(`Firefox did not start WebDriver BiDi in ${ms / 1000} s; it printed:\n${seen}`);
  });
  const read = (async () => {
    for await (const c of s) {
      seen += dec.decode(c, { stream: true });
      const m = seen.match(re);
      if (m) return m;
    }
    throw new Error(`Firefox exited before starting WebDriver BiDi; it printed:\n${seen}`);
  })();
  return Promise.race([read, timer]);
}

async function launch(bin: string, port: number): Promise<{ transport: Transport; cleanup: () => void }> {
  const profile = mkdtempSync(join(tmpdir(), "fk-firefox-"));
  const proc = Bun.spawn([bin, "--headless", "--no-remote", `--remote-debugging-port=${port}`, "-profile", profile, "about:blank"], {
    stderr: "pipe",
    stdout: "ignore",
    // the browser's own windows reachable over BiDi (see openFirefox): its focus
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
  });
  const [, url] = await until(proc.stderr, /WebDriver BiDi listening on (ws:\/\/[\d.]+:\d+)/, 30000);
  const ws = new WebSocket(`${url}/session`);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  return {
    transport: { send: (m) => ws.send(m), onMessage: (fn) => (ws.onmessage = (e) => fn(String(e.data))), close: () => ws.close() },
    cleanup: () => (proc.kill(), rmSync(profile, { recursive: true, force: true })),
  };
}

/** WebDriver's key values for the keys a test presses (a single character is itself). */
const KEYS: Record<string, string> = {
  Escape: "\uE00C", Enter: "\uE006", Tab: "\uE004", Backspace: "\uE003", " ": " ", Space: " ",
  ArrowUp: "\uE013", ArrowDown: "\uE015", ArrowLeft: "\uE012", ArrowRight: "\uE014",
  Home: "\uE011", End: "\uE010", PageUp: "\uE00E", PageDown: "\uE00F", Shift: "\uE008", Control: "\uE009", Alt: "\uE00A",
};

export class BiDi {
  private id = 0;
  private pending = new Map<number, { res: (v: any) => void; rej: (e: any) => void }>();
  private listeners = new Map<string, (params: any) => void>();
  /** the tab, a browsing context */
  context = "";
  browser = "";
  constructor(private t: Transport) {
    t.onMessage((raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === "event") return this.listeners.get(msg.method)?.(msg.params);
      const p = msg.id !== undefined && this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      msg.type === "error" ? p.rej(new Error(`${msg.error}: ${msg.message}`)) : p.res(msg.result);
    });
  }
  send(method: string, params: object = {}): Promise<any> {
    const id = ++this.id;
    this.t.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  /** Listens to an event (one listener each; session.subscribe sends it). */
  on(method: string, fn: (params: any) => void) {
    this.listeners.set(method, fn);
  }
  /** Loads `url` and waits until it has loaded. */
  async navigate(url: string): Promise<void> {
    for (let i = 0; ; i++)
      try {
        return void (await this.send("browsingContext.navigate", { context: this.context, url, wait: "complete" }));
      } catch (e) {
        // the page's own navigation (a link the test clicked) cut short by this one, or this one by it
        if (i > 2 || !String((e as Error).message).includes("NS_BINDING_ABORTED")) throw e;
      }
  }
  /** An expression's value (awaited), as JSON. */
  async eval<T = any>(expression: string): Promise<T> {
    const r = await this.send("script.evaluate", {
      expression: `(async () => JSON.stringify(await (${expression})))()`,
      target: { context: this.context },
      awaitPromise: true,
    });
    if (r.type !== "success") throw new Error(r.exceptionDetails?.text ?? JSON.stringify(r));
    return r.result.value === undefined ? (undefined as T) : JSON.parse(r.result.value);
  }
  private pointer(actions: object[]) {
    return this.send("input.performActions", { context: this.context, actions: [{ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions }] });
  }
  move(x: number, y: number) {
    return this.pointer([{ type: "pointerMove", x: Math.round(x), y: Math.round(y) }]);
  }
  /** A click where the pointer goes: button 0 the main one, 2 the secondary (a context menu). */
  click(x: number, y: number, button = 0) {
    return this.pointer([{ type: "pointerMove", x: Math.round(x), y: Math.round(y) }, { type: "pointerDown", button }, { type: "pause", duration: 20 }, { type: "pointerUp", button }]);
  }
  /** Presses a key (a name of KEYS, or a character), with modifiers held. */
  key(key: string, modifiers: string[] = []) {
    const v = (k: string) => KEYS[k] ?? k;
    const down = [...modifiers.map((m) => ({ type: "keyDown", value: v(m) })), { type: "keyDown", value: v(key) }];
    const up = [{ type: "keyUp", value: v(key) }, ...[...modifiers].reverse().map((m) => ({ type: "keyUp", value: v(m) }))];
    return this.send("input.performActions", { context: this.context, actions: [{ type: "key", id: "keyboard", actions: [...down, ...up] }] });
  }
  /** Types text into what has the focus. */
  type(text: string) {
    const actions = [...text].flatMap((c) => [{ type: "keyDown", value: c }, { type: "keyUp", value: c }]);
    return this.send("input.performActions", { context: this.context, actions: [{ type: "key", id: "keyboard", actions }] });
  }
}

/** Opens Firefox headless, at 1280×900, and returns a client on its tab. `port`: BiDi's (fixed: Firefox prints no other). */
export async function openFirefox(port = 9471) {
  const bin = await browser("firefox");
  const { transport, cleanup } = await launch(bin, port);
  process.on("exit", cleanup);
  process.on("SIGINT", () => process.exit(130));
  const page = new BiDi(transport);
  const s = await page.send("session.new", { capabilities: {} });
  page.browser = `${s.capabilities.browserName} ${s.capabilities.browserVersion}`;
  page.context = (await page.send("browsingContext.getTree", {})).contexts[0].context;
  await page.send("browsingContext.setViewport", { context: page.context, viewport: { width: 1280, height: 900 } });
  // the window focused, from its own code, and its tab in it: the page has the focus, as a user's
  const chrome = (await page.send("browsingContext.getTree", { "moz:scope": "chrome" })).contexts[0].context;
  await page.send("script.evaluate", { expression: "Services.focus.focusedWindow = window, gBrowser.selectedBrowser.focus()", target: { context: chrome }, awaitPromise: false });
  if (!(await page.eval<boolean>("document.hasFocus()"))) throw new Error("Firefox's page did not get the focus");
  return {
    page,
    async close() {
      await page.send("session.end").catch(() => {});
      transport.close();
      cleanup();
    },
  };
}
