// A load generator, one of several processes bench/meta/run.ts starts at once:
// `concurrency` requests in flight to `url` for `seconds`, keep-alive. Prints
// {count, errors, latencies (ms, every request)} as JSON.
// Usage: bun load.ts <url> <concurrency> <seconds>
const [url, c, s] = Bun.argv.slice(2);
const concurrency = Number(c);
const end = performance.now() + Number(s) * 1000;
const latencies: number[] = [];
let errors = 0;

async function loop() {
  while (performance.now() < end) {
    const t0 = performance.now();
    try {
      const r = await fetch(url!);
      await r.arrayBuffer();
      if (r.status !== 200) errors++;
      else latencies.push(performance.now() - t0);
    } catch {
      errors++;
    }
  }
}
await Promise.all(Array.from({ length: concurrency }, loop));
console.log(JSON.stringify({ count: latencies.length, errors, latencies }));
