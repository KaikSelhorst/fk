// A load generator, one of several processes bench/meta/run.ts starts at once:
// `concurrency` requests in flight to `url` for `seconds`, keep-alive. Prints
// {count, errors, latencies (ms, every request)} as JSON. A method and a body
// (JSON) make every request that method with that body; headers (JSON), sent
// in place of the JSON content type; with an empty body, headers alone.
// Usage: bun load.ts <url> <concurrency> <seconds> [method] [body] [headers]
const [url, c, s, method = "GET", body, headers] = Bun.argv.slice(2);
// (an empty body: none, its headers still sent: a GET as a browser asks it)
const init: RequestInit =
  body === undefined || body === "" ? { method, ...(headers ? { headers: JSON.parse(headers) } : {}) } : { method, body, headers: headers ? JSON.parse(headers) : { "content-type": "application/json" } };
const concurrency = Number(c);
const end = performance.now() + Number(s) * 1000;
const latencies: number[] = [];
let errors = 0;

async function loop() {
  while (performance.now() < end) {
    const t0 = performance.now();
    try {
      const r = await fetch(url!, init);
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
