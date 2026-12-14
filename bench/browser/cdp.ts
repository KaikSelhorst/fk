// Chromium/Edge control via the DevTools Protocol, using only Bun APIs.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { browser } from "./browsers.ts";

// ---------------------------------------------------------------- browser
const EDGE = "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const POWERSHELL = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe";
export const defaultBrowser = async () => (process.env.CHROME ? "chromium" : (await Bun.file(EDGE).exists()) ? "edge" : "chromium");


const FLAGS = ["--headless=new", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check",
  "--window-size=1280,900", "--disable-extensions", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
  // no 60fps cap: rAF fires as soon as the framework finishes, which
  // precisely separates script time from layout/paint time
  "--disable-frame-rate-limit", "--disable-gpu-vsync",
  // a page left for about:blank goes into the back/forward cache, and loading
  // its URL again then paints ~55 ms later (Edge, CPU 4×): a cold load would
  // pay for the page before it, and only pages that can be cached would (a
  // response with Cache-Control: no-store, as Next.js sends, cannot)
  "--disable-features=BackForwardCache",
  // the sounds a benchmark plays (fk/sound's, Tone.js's) not heard on the machine's speakers: the
  // audio still runs (its clock, its nodes), only its output is silent
  "--mute-audio"];
/**
 * A browser that paints at the display's pace (vsync, 60 fps): for what
 * happens over frames (animations, view transitions), which the flags above
 * stall (a transition never ends). `--frames` among `extra` asks for it.
 */
const flagsFor = (extra: string[]) =>
  extra.includes("--frames") ? [...FLAGS.filter((f) => f !== "--disable-frame-rate-limit" && f !== "--disable-gpu-vsync"), ...extra.filter((f) => f !== "--frames")] : [...FLAGS, ...extra];

/** Reads lines from a stream continuously (without closing the process pipe). */
function lines(stream: ReadableStream<Uint8Array>, onLine: (l: string) => void) {
  (async () => {
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of stream) {
      buf += dec.decode(chunk, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        onLine(buf.slice(0, i).replace(/\r$/, ""));
        buf = buf.slice(i + 1);
      }
    }
  })();
}

function devtoolsUrl(proc: { stderr: ReadableStream<Uint8Array> }): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("the browser did not start DevTools in time")), 20000);
    lines(proc.stderr, (l) => {
      const m = l.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]!);
      }
    });
  });
}

export interface Transport { send(msg: string): void; onMessage(fn: (msg: string) => void): void; close(): void }

export async function launch(BROWSER: string, extra: string[] = []): Promise<{ transport: Transport; cleanup: () => void }> {
  if (BROWSER === "chromium") {
    const profile = mkdtempSync(join(tmpdir(), "fk-bench-"));
    // BROWSER_STDOUT=file: keeps what the browser prints (V8's --js-flags traces)
    const out = process.env.BROWSER_STDOUT;
    const proc = Bun.spawn([await browser("chrome"), ...flagsFor(extra), "--no-sandbox", `--user-data-dir=${profile}`, "about:blank"], { stderr: "pipe", stdout: out ? Bun.file(out) : "ignore" });
    const ws = new WebSocket(await devtoolsUrl(proc));
    await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
    return {
      transport: { send: (m) => ws.send(m), onMessage: (fn) => (ws.onmessage = (e) => fn(String(e.data))), close: () => ws.close() },
      cleanup: () => (proc.kill(), rmSync(profile, { recursive: true, force: true })),
    };
  }
  // Windows Edge through WSL interop. DevTools stays on 127.0.0.1 on
  // Windows; the PowerShell bridge relays messages over stdin/stdout.
  const win = { cwd: "/mnt/c/Windows" };
  const temp = (await Bun.$`${POWERSHELL} -NoProfile -Command "[IO.Path]::GetTempPath()"`.cwd(win.cwd).text()).trim();
  const profile = `${temp}fk-bench-profile-${process.pid}`;
  const script = `${temp}fk-cdp-bridge.ps1`;
  // the profiles of runs that stopped before their cleanup (a crash, Ctrl+C): those no Edge uses
  Bun.spawnSync([POWERSHELL, "-NoProfile", "-Command",
    `$used = (Get-CimInstance Win32_Process -Filter "Name='msedge.exe'").CommandLine -join ' '; Get-ChildItem '${temp}' -Directory -Filter 'fk-bench-profile-*' | Where-Object { $used -notlike "*$($_.Name)*" } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue`], win);
  await Bun.write(`/mnt/${temp[0]!.toLowerCase()}/${temp.slice(3).replaceAll("\\", "/")}fk-cdp-bridge.ps1`, Bun.file(join(import.meta.dir, "cdp-bridge.ps1")));
  const edge = Bun.spawn([EDGE, ...flagsFor(extra), `--user-data-dir=${profile}`, "about:blank"], { ...win, stderr: "pipe", stdout: "ignore" });
  const url = await devtoolsUrl(edge);
  const bridge = Bun.spawn([POWERSHELL, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, url], { ...win, stdin: "pipe", stdout: "pipe", stderr: "inherit" });
  let handler: (m: string) => void = () => {};
  await new Promise<void>((ready) => lines(bridge.stdout, (l) => (l === '{"bridge":"ready"}' ? ready() : l && handler(l))));
  return {
    transport: { send: (m) => (bridge.stdin.write(m + "\n"), bridge.stdin.flush()), onMessage: (fn) => (handler = fn), close: () => bridge.stdin.end() },
    cleanup: () => {
      bridge.kill();
      edge.kill();
      // kill only the headless processes of this profile, never the user's Edge
      Bun.spawnSync([POWERSHELL, "-NoProfile", "-Command",
        `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*fk-bench-profile-${process.pid}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; ` +
        // its files held a moment by the processes as they exit: removed once they let go
        `for ($i = 0; $i -lt 20 -and (Test-Path '${profile}'); $i++) { Remove-Item -Recurse -Force -ErrorAction SilentlyContinue '${profile}'; if (Test-Path '${profile}') { Start-Sleep -Milliseconds 250 } }`], win);
    },
  };
}

// ---------------------------------------------------------------- CDP
export class CDP {
  private id = 0;
  private pending = new Map<number, { res: (v: any) => void; rej: (e: any) => void }>();
  private waiters = new Map<string, (() => void)[]>();
  private listeners = new Map<string, (params: any) => void>();
  session: string | undefined;
  constructor(private t: Transport) {
    t.onMessage((raw) => {
      const msg = JSON.parse(raw);
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result);
      } else {
        this.listeners.get(msg.method)?.(msg.params);
        const list = this.waiters.get(msg.method);
        if (list) {
          this.waiters.delete(msg.method);
          for (const fn of list) fn();
        }
      }
    });
  }
  /** Sends to the tab (if attached) or, with browser=true, to the browser. */
  send(method: string, params: object = {}, browser = false): Promise<any> {
    const id = ++this.id;
    const sessionId = browser ? undefined : this.session;
    this.t.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  /** Subscribes to every occurrence of an event (one listener per event). */
  on(event: string, fn: ((params: any) => void) | null) {
    if (fn) this.listeners.set(event, fn);
    else this.listeners.delete(event);
  }
  once(event: string) {
    return new Promise<void>((r) => this.waiters.set(event, [...(this.waiters.get(event) ?? []), r]));
  }
  /**
   * Loads `url` and waits until it has loaded. The load event alone is not
   * enough: one left over from an earlier page (the tab's first about:blank)
   * can arrive after the navigation starts, and the app is not there yet.
   */
  async navigate(url: string): Promise<void> {
    const loaded = this.once("Page.loadEventFired");
    await this.send("Page.navigate", { url });
    await loaded;
    const ready = `location.href === ${JSON.stringify(url)} && document.readyState === "complete"`;
    for (;;) {
      // an evaluation can land in the old document while it is torn down
      if (await this.eval<boolean>(ready).catch(() => false)) return;
      await Bun.sleep(5);
    }
  }
  async eval<T = any>(expression: string): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
}

/** Opens the browser, creates a tab and returns a CDP client attached to it. */
/** `extra`: more command-line flags for this browser (`--frames`: painting at the display's pace, see flagsFor). */
export async function openBrowser(browser: string, extra: string[] = []) {
  const { transport, cleanup } = await launch(browser, extra);
  process.on("exit", cleanup);
  process.on("SIGINT", () => process.exit(130));
  const cdp = new CDP(transport);
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" }, true);
  cdp.session = (await cdp.send("Target.attachToTarget", { targetId, flatten: true }, true)).sessionId;
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  return {
    cdp,
    async close() {
      await cdp.send("Browser.close", {}, true).catch(() => {});
      transport.close();
    },
  };
}

/** Static server bound to 127.0.0.1 only. */
export function serveDir(dir: string) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      let path = new URL(req.url).pathname;
      if (path.endsWith("/")) path += "index.html";
      const file = Bun.file(join(dir, path));
      return (await file.exists()) ? new Response(file) : new Response("404", { status: 404 });
    },
  });
}
