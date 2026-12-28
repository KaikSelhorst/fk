// What the CLI's tests share (test/cli-*.test.ts): the CLI's path, a free port, fk dev started in an app.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fk } from "../src/build/plugin";

export const CLI = resolve(import.meta.dir, "../bin/fk.ts");
/** An app of one page (index.html), for fk dev and fk build without routes/. */
export const EXAMPLE = resolve(import.meta.dir, "page-app");

/**
 * A port nothing listens on, below those the system gives (port 0, a connection's own end: 32768 and up on
 * Linux, 49152 on macOS). One of those, let go for the moment fk dev starts its server again, may be another
 * test's by then: fk dev stops, "port N is in use".
 */
export const freePort = (): number => {
  for (;;) {
    const port = 10000 + Math.floor(Math.random() * 22000);
    try {
      Bun.serve({ port, fetch: () => new Response() }).stop(true);
      return port;
    } catch {}
  }
};

/** A non-loopback IPv4 address of this machine, if it has one. */
export const lanAddress = () =>
  Object.values(networkInterfaces())
    .flat()
    .find((a) => a && a.family === "IPv4" && !a.internal)?.address;

export const reachable = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(2000) }).then(
    (r) => r.ok,
    () => false,
  );

/** fk dev's temporary folders in `dir` (a test's own TMPDIR: other test files run fk dev at the same time) */
export const devTemps = (dir = tmpdir()) => readdirSync(dir).filter((d) => d.startsWith("fk-dev-")).sort();

/** Starts `fk dev` in the example app and waits until it serves (the entry is explicit: these tests are about serving, not parsing). */
export async function dev(...args: string[]) {
  return devWith({}, ...args);
}
/** The same, with variables of its own in its environment (a TMPDIR) */
export async function devWith(env: Record<string, string>, ...args: string[]) {
  const port = freePort();
  const proc = Bun.spawn([process.execPath, CLI, "dev", "index.html", ...args, "--port", String(port)], {
    cwd: EXAMPLE,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const deadline = Date.now() + 15000;
  while (!(await reachable(`http://localhost:${port}/`))) {
    if (Date.now() > deadline) throw new Error("fk dev did not start");
    await Bun.sleep(100);
  }
  return { proc, port };
}

/** The client's script in a page fk dev served (Bun's dev server's bundle). */
export const clientSrc = (page: string) => /<script type="module" crossorigin src="([^"]+)" data-bun-dev-server-script>/.exec(page)![1]!;

/**
 * An app written into a folder of its own (inside the repo, so `fk`
 * resolves), served by `fk dev`: its page's <h1>, and the messages the dev
 * server sends the open pages (`/__fk/live`).
 */
export async function devApp(files: Record<string, string>, app: string, args: string[] = []) {
  const top = mkdtempSync(join(import.meta.dir, ".fk-dev-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(top, f, ".."), { recursive: true });
    writeFileSync(join(top, f), text);
  }
  const port = freePort();
  const proc = Bun.spawn([process.execPath, CLI, "dev", ...args, "--port", String(port)], { cwd: join(top, app), stdout: "pipe", stderr: "pipe" });
  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 15000;
  while (!(await reachable(`${base}/`)) && Date.now() < deadline) await Bun.sleep(100);
  // every answer while it reloads: none may fail
  const statuses: number[] = [];
  const h1 = async (path = "/") => {
    const r = await fetch(base + path);
    statuses.push(r.status);
    return (await r.text()).replace(/<!--[^>]*-->/g, "").match(/<h1>(.*?)<\/h1>/)?.[1];
  };
  const until = async (want: string, path = "/") => {
    for (let i = 0; i < 100 && (await h1(path)) !== want; i++) await Bun.sleep(50);
    return h1(path);
  };
  // the live messages, as a page gets them
  const messages: string[] = [];
  const reader = (await fetch(`${base}/__fk/live`)).body!.getReader();
  void (async () => {
    const text = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += text.decode(value);
        for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
          const event = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (event.startsWith("data: ")) messages.push(event.slice(6));
        }
      }
    } catch {}
  })();
  /** Whether `message` came after the first `from` messages (waits up to 5 s). */
  const told = async (message: string, from: number) => {
    for (let i = 0; i < 100 && !messages.slice(from).includes(message); i++) await Bun.sleep(50);
    return messages.slice(from).includes(message);
  };
  return {
    top,
    base,
    h1,
    until,
    statuses,
    messages,
    told,
    // (its folders made too)
    write: (f: string, text: string) => (mkdirSync(dirname(join(top, f)), { recursive: true }), writeFileSync(join(top, f), text)),
    async stop() {
      await reader.cancel().catch(() => {});
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    },
  };
}
