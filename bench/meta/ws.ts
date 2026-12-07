// WebSockets in production: the same socket in fk (a route file's `socket`),
// Nuxt (Nitro's defineWebSocketHandler: experimental, the bun
// preset) and Bun.serve alone as the floor (bench/dev/<framework>, ws-bun.ts).
// Next.js, SvelteKit and SolidStart 2 have none built in: not here.
//
// Every connection is on the topic "bench"; "pub <i>" is published to it
// (Bun's publish, crossws': the others get it), anything else echoed back.
//
//   echo      100 connections (4 processes × 25), 16 messages in flight
//             each, for 8 s after 2 s of warm-up: messages per second, and
//             each round trip's p50 and p99
//   connect   1,000 connections opened at once (4 processes × 250): the
//             time until all are open
//   fan-out   one connection publishes 100 messages, 20 ms apart, to the
//             1,000: the time until the last of them has each (p50, p99)
//   memory    the server's memory (RSS) before, and per connection with
//             the 1,000 open
//
// Usage: bun bench/meta/ws.ts [--only fk,nuxt] [--skip-build]
// (--skip-build skips fk's build only: Nuxt is built again each time, since a run leaves it
// built as the other benchmarks have it, with no WebSockets)
import { join } from "node:path";
import { FW } from "../dev/frameworks";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ONLY = opt("only", "bun,fk,nuxt").split(",");
const SKIP_BUILD = args.includes("--skip-build");
const LOADERS = 4;
const ECHO_PER_LOADER = 25;
const WINDOW = 16;
const SECONDS = 8;
const LISTEN_PER_LOADER = 250;
const PUBLISHES = 100;
const env = { ...process.env, BENCH_DELAY: "0", NODE_ENV: "production", NUXT_TELEMETRY_DISABLED: "1" };
const LOAD = join(import.meta.dir, "ws-load.ts");
const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]!;
const now = () => performance.timeOrigin + performance.now();

async function rss(pgid: number): Promise<number> {
  const out = await Bun.$`ps -o rss= -g ${pgid}`.nothrow().text();
  return out.split("\n").reduce((s, l) => s + (Number(l.trim()) || 0), 0) / 1024;
}

/** A process's stdout, one JSON line at a time. */
function lines(proc: ReturnType<typeof Bun.spawn>) {
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  let buffer = "";
  return async (): Promise<any> => {
    for (;;) {
      const nl = buffer.indexOf("\n");
      if (nl >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        return JSON.parse(line);
      }
      const { value, done } = await reader.read();
      if (done) throw new Error("a load process ended early");
      buffer += new TextDecoder().decode(value);
    }
  };
}

const spawnLoad = (...a: string[]) => Bun.spawn([process.execPath, LOAD, ...a], { stdout: "pipe", stderr: "inherit" });

async function echo(url: string, seconds: number) {
  const procs = Array.from({ length: LOADERS }, () => spawnLoad("echo", url, String(ECHO_PER_LOADER), String(seconds), String(WINDOW)));
  const outs = await Promise.all(procs.map((p) => lines(p)()));
  const lat = outs.flatMap((o) => o.latencies as number[]).sort((a, b) => a - b);
  return { rate: lat.length / seconds, p50: pct(lat, 50), p99: pct(lat, 99) };
}

/** A connection, and the messages it gets. */
const connect = (url: string) =>
  new Promise<{ ws: WebSocket; next: () => Promise<string> }>((ok, fail) => {
    const ws = new WebSocket(url);
    const got: string[] = [];
    const waiting: ((m: string) => void)[] = [];
    ws.onmessage = (e) => (waiting.length > 0 ? waiting.shift()!(String(e.data)) : got.push(String(e.data)));
    ws.onerror = () => fail(new Error(`${url}: no connection`));
    ws.onopen = () => ok({ ws, next: () => (got.length > 0 ? Promise.resolve(got.shift()!) : new Promise((r) => waiting.push(r))) });
  });

const target = (name: string) => {
  if (name === "bun") return { fw: null, dir: import.meta.dir, path: "/ws", serve: (p: number) => ({ cmd: [process.execPath, join(import.meta.dir, "ws-bun.ts")], env: { PORT: String(p) } }) };
  const fw = FW[name]!;
  // Nuxt: Nitro's WebSockets are experimental, and on Bun through its bun preset
  const buildEnv = name === "nuxt" ? { BENCH_WS: "1", NITRO_PRESET: "bun" } : {};
  return { fw, dir: fw.dir, path: "/ws", serve: fw.serve, buildEnv };
};

const results: Record<string, Record<string, number>> = {};
const built = new Set<string>();
let port = 4600;
for (const name of ONLY) {
  const t = target(name);
  if (t.fw !== null && (!SKIP_BUILD || name === "nuxt") && !built.has(t.dir)) {
    const b = Bun.spawnSync(t.fw.build, { cwd: t.dir, env: { ...env, ...t.buildEnv }, stdout: "pipe", stderr: "pipe" });
    if (b.exitCode !== 0) {
      console.error(`  ${name} build failed:\n${b.stderr.toString().slice(-1500)}`);
      continue;
    }
    built.add(t.dir);
  }
  const p = port++;
  const { cmd, env: own } = t.serve(p);
  const server = Bun.spawn(["setsid", ...cmd], { cwd: t.dir, env: { ...env, ...own }, stdout: "ignore", stderr: "pipe" });
  const url = `ws://localhost:${p}${t.path}`;
  try {
    const t0 = performance.now();
    let a: Awaited<ReturnType<typeof connect>> | undefined;
    while (a === undefined) {
      a = await connect(url).catch(() => undefined);
      if (a === undefined && performance.now() - t0 > 60000) throw new Error(`${name}: no WebSocket at ${url}`);
      if (a === undefined) await Bun.sleep(20);
    }
    // the same answers everywhere: an echo, and a publish the others get
    const b = await connect(url);
    a.ws.send("hello");
    if ((await a.next()) !== "hello") throw new Error(`${name}: no echo`);
    a.ws.send("pub 0");
    if ((await b.next()) !== "pub 0") throw new Error(`${name}: a publish did not arrive`);
    a.ws.close();
    b.ws.close();
    await Bun.sleep(200);
    const idle = await rss(server.pid);

    await echo(url, 2);
    const e = await echo(url, SECONDS);

    // the 1,000 listeners, then one connection publishing to them
    const listeners = Array.from({ length: LOADERS }, () => spawnLoad("listen", url, String(LISTEN_PER_LOADER), String(PUBLISHES)));
    const reads = listeners.map(lines);
    const opened = Math.max(...(await Promise.all(reads.map((r) => r()))).map((o) => o.opened as number));
    await Bun.sleep(300);
    const withConnections = await rss(server.pid);
    const sender = await connect(url);
    const sent: number[] = [];
    for (let i = 0; i < PUBLISHES; i++) {
      sent.push(now());
      sender.ws.send(`pub ${i}`);
      await Bun.sleep(20);
    }
    const outs = await Promise.all(reads.map((r) => r()));
    sender.ws.close();
    const missing = outs.reduce((s, o) => s + o.missing, 0);
    if (missing > 0) console.error(`  ${name}: ${missing} messages never arrived`);
    const fan = sent.map((t, i) => Math.max(...outs.map((o) => o.last[i] as number)) - t).sort((x, y) => x - y);

    results[name] = {
      echoRate: e.rate,
      echoP50: e.p50,
      echoP99: e.p99,
      connect: opened,
      fanP50: pct(fan, 50),
      fanP99: pct(fan, 99),
      memory: idle,
      perConnection: ((withConnections - idle) * 1024) / (LOADERS * LISTEN_PER_LOADER),
    };
    console.error(`  ${name} done`);
  } catch (err) {
    // (its stderr ends only once it has: a server still up would hold this read forever)
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {}
    console.error(`  ${name}: ${(err as Error).message}\n${(await new Response(server.stderr).text().catch(() => "")).slice(-800)}`);
  } finally {
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {}
    await server.exited;
  }
}

// Nuxt built again as the other benchmarks have it (no WebSockets, its default preset)
if (built.has(FW.nuxt!.dir)) Bun.spawnSync(FW.nuxt!.build, { cwd: FW.nuxt!.dir, env, stdout: "ignore", stderr: "ignore" });

const names = Object.keys(results);
const rows: [string, (r: Record<string, number>) => number][] = [
  ["echo: messages per second", (r) => r.echoRate!],
  ["echo: round trip p50 (ms)", (r) => r.echoP50!],
  ["echo: round trip p99 (ms)", (r) => r.echoP99!],
  ["1,000 connections opened (ms)", (r) => r.connect!],
  ["publish to 1,000: p50 (ms)", (r) => r.fanP50!],
  ["publish to 1,000: p99 (ms)", (r) => r.fanP99!],
  ["server memory, idle (MB)", (r) => r.memory!],
  ["memory per connection (KB)", (r) => r.perConnection!],
];
console.log(`\nWebSockets · production, Bun · echo ${LOADERS * ECHO_PER_LOADER} connections × ${WINDOW} in flight, ${SECONDS} s · fan-out to ${LOADERS * LISTEN_PER_LOADER}\n`);
console.log("".padEnd(32) + names.map((n) => n.padStart(12)).join(""));
for (const [label, f] of rows) {
  const v = names.map((n) => f(results[n]!));
  console.log(label.padEnd(32) + v.map((x) => (x >= 100 ? Math.round(x).toLocaleString("en") : x.toFixed(2)).padStart(12)).join(""));
}
await Bun.write(join(import.meta.dir, "ws.json"), JSON.stringify(results, null, 2));
process.exit(0);
