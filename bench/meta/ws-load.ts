// One load process of bench/meta/ws.ts. Times are `performance.timeOrigin +
// performance.now()`: the same clock in every process of the machine.
//
//   bun ws-load.ts echo <url> <connections> <seconds> <window>
//     each connection keeps <window> messages in flight, echoed back, for
//     <seconds>: prints { count, latencies } (every round trip, ms)
//   bun ws-load.ts listen <url> <connections> <messages>
//     opens <connections> (all at once), prints { opened } (ms to have them
//     all open), then waits for <messages> "pub <i>" on each and prints
//     { last } (for each i, when the last of its connections got it)
const [mode, url, connArg, arg] = Bun.argv.slice(2) as [string, string, string, string];
const CONNECTIONS = Number(connArg);
const now = () => performance.timeOrigin + performance.now();

const open = () =>
  new Promise<WebSocket>((ok, fail) => {
    const ws = new WebSocket(url);
    ws.onopen = () => ok(ws);
    ws.onerror = () => fail(new Error(`${url}: a connection failed`));
  });

if (mode === "echo") {
  const seconds = Number(arg);
  const window = Number(Bun.argv[6] ?? 16);
  const sockets = await Promise.all(Array.from({ length: CONNECTIONS }, open));
  const latencies: number[] = [];
  let running = true;
  await Promise.all(
    sockets.map(
      (ws) =>
        new Promise<void>((done) => {
          // an echo comes back in order: the oldest send is its own
          const sent: number[] = [];
          let inFlight = 0;
          const send = () => {
            sent.push(now());
            inFlight++;
            ws.send("echo");
          };
          ws.onmessage = () => {
            latencies.push(now() - sent.shift()!);
            inFlight--;
            if (running) send();
            else if (inFlight === 0) done();
          };
          for (let i = 0; i < window; i++) send();
        }),
    ).concat([Bun.sleep(seconds * 1000).then(() => void (running = false))]),
  );
  for (const ws of sockets) ws.close();
  console.log(JSON.stringify({ count: latencies.length, latencies }));
} else if (mode === "listen") {
  const messages = Number(arg);
  const t0 = now();
  const sockets = await Promise.all(Array.from({ length: CONNECTIONS }, open));
  console.log(JSON.stringify({ opened: now() - t0 }));
  const last = new Array<number>(messages).fill(0);
  const seen = new Array<number>(messages).fill(0);
  let complete = 0;
  await new Promise<void>((done) => {
    for (const ws of sockets)
      ws.onmessage = (e) => {
        const i = Number(String(e.data).slice(4));
        const t = now();
        if (t > last[i]!) last[i] = t;
        if (++seen[i]! === CONNECTIONS && ++complete === messages) done();
      };
    // whatever arrived, after a minute
    setTimeout(done, 60000);
  });
  for (const ws of sockets) ws.close();
  console.log(JSON.stringify({ last, missing: seen.reduce((s, n) => s + (CONNECTIONS - n), 0) }));
}
process.exit(0);
