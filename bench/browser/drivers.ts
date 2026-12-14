// One way to drive Chrome, Edge or Firefox for the checks (components.ts, pages.ts): the page's
// JavaScript, the pointer, the keys, and what went wrong in it (an exception, a console error, a
// request that failed), the same for each, over cdp.ts (DevTools Protocol) or bidi.ts (WebDriver BiDi).
import { join } from "node:path";
import { openBrowser } from "./cdp.ts";
import { openFirefox } from "./bidi.ts";

export const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

/** What a check needs from a browser. */
export interface Driver {
  name: string;
  navigate(url: string): Promise<void>;
  eval<T = any>(expr: string): Promise<T>;
  click(x: number, y: number, button?: number): Promise<unknown>;
  move(x: number, y: number): Promise<unknown>;
  key(key: string, modifiers?: string[]): Promise<unknown>;
  type(text: string): Promise<unknown>;
  close(): Promise<void>;
  /** what went wrong in the page since the last navigate: exceptions, console errors, failed requests */
  errors: string[];
  /** Enter and Space on a focused button click it (Firefox driven by BiDi: never, its page unfocused) */
  activates: boolean;
  /** the page can have the focus: :focus-visible, focus events (not in Firefox driven by BiDi) */
  focusable: boolean;
}

/** The browsers by name: chromium (the pinned Chrome), firefox (the pinned Firefox), edge (Windows', from WSL). */
export const drive = (name: string): Promise<Driver> => (name === "firefox" ? firefox() : chrome(name));

// ---------------------------------------------------------------- Chrome / Edge
const CODES: Record<string, [string, number, string?]> = {
  Escape: ["Escape", 27], Enter: ["Enter", 13, "\r"], Tab: ["Tab", 9], " ": ["Space", 32, " "], Backspace: ["Backspace", 8],
  ArrowUp: ["ArrowUp", 38], ArrowDown: ["ArrowDown", 40], ArrowLeft: ["ArrowLeft", 37], ArrowRight: ["ArrowRight", 39],
  Home: ["Home", 36], End: ["End", 35], Shift: ["ShiftLeft", 16], Control: ["ControlLeft", 17], Alt: ["AltLeft", 18],
};
const MODS: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

async function chrome(browser: string): Promise<Driver> {
  // --frames: painting at the display's pace, so transitions end (they stall without it)
  const { cdp, close } = await openBrowser(browser, ["--frames"]);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const errors: string[] = [];
  await cdp.send("Log.enable");
  cdp.on("Runtime.exceptionThrown", (p) => errors.push(`exception: ${p.exceptionDetails.exception?.description?.split("\n")[0] ?? p.exceptionDetails.text}`));
  cdp.on("Runtime.consoleAPICalled", (p) => p.type === "error" && errors.push(`console.error: ${p.args.map((a: any) => a.value ?? a.description).join(" ")}`));
  cdp.on("Log.entryAdded", (p) => p.entry.level === "error" && errors.push(`${p.entry.source}: ${p.entry.text}${p.entry.url ? ` (${p.entry.url})` : ""}`));
  const mouse = async (x: number, y: number, types: string[], button = 0) => {
    for (const type of types)
      await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : button === 2 ? "right" : "left", clickCount: 1, buttons: type === "mousePressed" ? (button === 2 ? 2 : 1) : 0 });
  };
  const key = async (key: string, modifiers: string[] = []) => {
    const m = modifiers.reduce((a, k) => a | (MODS[k] ?? 0), 0);
    const [code, keyCode, text] = CODES[key] ?? [`Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0), key];
    const base = { key, code, windowsVirtualKeyCode: keyCode, modifiers: m };
    await cdp.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, ...(text ? { text } : {}) });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  };
  return {
    name: browser === "edge" ? "Edge" : "Chrome",
    navigate: (url) => ((errors.length = 0), cdp.navigate(url)),
    eval: async (expr) => {
      const v = await cdp.eval<string | undefined>(`(async () => JSON.stringify(await (${expr})))()`);
      return v === undefined ? undefined : JSON.parse(v);
    },
    click: (x, y, button = 0) => mouse(x, y, ["mouseMoved", "mousePressed", "mouseReleased"], button),
    move: (x, y) => mouse(x, y, ["mouseMoved"]),
    key,
    async type(text) {
      for (const c of text) await key(c);
    },
    close,
    errors,
    activates: true,
    focusable: true,
  };
}

// ---------------------------------------------------------------- Firefox
async function firefox(): Promise<Driver> {
  const { page, close } = await openFirefox();
  const errors: string[] = [];
  page.on("log.entryAdded", (p) => p.level === "error" && errors.push(`${p.type === "javascript" ? "exception" : "console.error"}: ${p.text}`));
  page.on("network.responseCompleted", (p) => p.response.status >= 400 && errors.push(`network: ${p.response.status} (${p.response.url})`));
  await page.send("session.subscribe", { events: ["log.entryAdded", "network.responseCompleted"] });
  // what this Firefox does with keys: a button focused, Enter pressed
  await page.navigate(`data:text/html,<button onclick="window.n=1">b</button>`);
  await page.eval(`(document.querySelector("button").focus(), true)`);
  await page.key("Enter");
  const activates = !!(await page.eval(`window.n`));
  const focusable = await page.eval<boolean>(`document.hasFocus()`);
  return {
    activates,
    focusable,
    name: page.browser.replace(/^\w/, (c) => c.toUpperCase()),
    navigate: (url) => ((errors.length = 0), page.navigate(url)),
    eval: (expr) => page.eval(expr),
    click: (x, y, button) => page.click(x, y, button),
    move: (x, y) => page.move(x, y),
    key: (k, m) => page.key(k, m),
    type: (t) => page.type(t),
    close,
    errors,
  };
}

/** The docs (`fk dev docs`) on `port`, once they answer; stopped as the process exits. */
export async function docs(port: number) {
  const dev = Bun.spawn(["bun", "bin/fk.ts", "dev", "docs", "--port", String(port)], { cwd: join(import.meta.dir, "../.."), stdout: "ignore", stderr: "pipe" });
  process.on("exit", () => dev.kill());
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/`)).ok) return `http://localhost:${port}`;
    } catch {}
    // what it wrote, if it stopped (it listens on localhost: ::1 on some machines, not 127.0.0.1)
    if (i > 150 || dev.exitCode !== null)
      throw new Error(`the docs' dev server did not answer on http://localhost:${port}/${dev.exitCode !== null ? `; it exited with ${dev.exitCode}:\n${await new Response(dev.stderr).text()}` : ""}`);
    await Bun.sleep(200);
  }
}
