// A UI's sounds: the same cue in each library, its documented way (see apps/).
//   notes: a note of a scale (fk/sound; Tone.js as Effect's site plays its
//   cues, a PolySynth through a volume; Web Audio by hand, the floor)
//   a file: a 100 ms WAV (fk/sound's file(); Howler.js; use-sound, React's
//   hook over Howler)
// Measured: the JavaScript each adds to a page of its framework (gzip, minus
// the same page with no sound: fk's with its runtime, use-sound's a React
// page), and in Edge (CPU 4×): the first sound, asked 1 s after the page has
// loaded (a reader's click), until it can be heard: its source started and its
// context running (a context made, a library started, a file fetched and
// decoded: Howler fetches its files as the page loads, use-sound loads Howler
// once mounted, fk/sound fetches a set's files with its first sound); and a
// call after it (median of 30, 80 ms apart, until a task later).
// Usage: bun run.ts [--runs 10]
import { join } from "node:path";
import { openBrowser } from "../browser/cdp";

const args = Bun.argv.slice(2);
const RUNS = Number(args.includes("--runs") ? args[args.indexOf("--runs") + 1] : 10);
const DIR = import.meta.dir;
const OUT = join(DIR, "out");
const APPS = { fk: "fk-synth.ts", tone: "tone-synth.ts", vanilla: "vanilla-synth.ts", "fk-file": "fk-file.ts", howler: "howler-file.ts", "use-sound": "use-sound-file.tsx" } as const;
// what each adds to an app of its framework: fk's to a page with fk's runtime, use-sound's to a React page
const PLAIN: Record<string, string> = { fk: "fk-plain.ts", "fk-file": "fk-plain.ts", "use-sound": "react-plain.tsx" };

const gz = async (entry: string, name: string) => {
  const r = await Bun.build({ entrypoints: [join(DIR, "apps", entry)], outdir: OUT, naming: `${name}.js`, target: "browser", minify: true, define: { "process.env.NODE_ENV": '"production"' } });
  if (!r.success) throw new AggregateError(r.logs, `${entry} failed to build`);
  return Bun.gzipSync(await Bun.file(join(OUT, `${name}.js`)).arrayBuffer()).length;
};
if (process.env.DEBUG) console.error("building");
const sizes: Record<string, number> = {};
const plain = await gz("plain.ts", "plain");
const base: Record<string, number> = { "fk-plain.ts": await gz("fk-plain.ts", "fk-plain"), "react-plain.tsx": await gz("react-plain.tsx", "react-plain") };
for (const [name, entry] of Object.entries(APPS)) sizes[name] = (await gz(entry, name)) - (PLAIN[name] ? base[PLAIN[name]]! : plain);

// a 100 ms tone as a WAV, 44.1 kHz mono 16 bit
const sr = 44100, n = sr / 10, wav = new DataView(new ArrayBuffer(44 + n * 2));
const w = (o: number, s: string) => [...s].forEach((c, i) => wav.setUint8(o + i, c.charCodeAt(0)));
w(0, "RIFF"); wav.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
wav.setUint32(24, sr, true); wav.setUint32(28, sr * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); w(36, "data"); wav.setUint32(40, n * 2, true);
for (let i = 0; i < n; i++) wav.setInt16(44 + i * 2, Math.round(6000 * Math.sin(i / 8) * (1 - i / n)), true);

// each audible source's start, as the browser is asked for it (every library ends in Web Audio's nodes;
// not a ConstantSourceNode, which Tone.js starts for its parameters as it loads)
// (heard once the source has started and its context runs: a context starts suspended, running a moment later)
const SPY = `window.__starts = []; const s = AudioScheduledSourceNode.prototype.start; for (const P of [OscillatorNode, AudioBufferSourceNode]) P.prototype.start = function (...a) { const at = performance.now(), c = this.context; __starts.push(c.state === "running" ? Promise.resolve(at) : new Promise((r) => c.addEventListener("statechange", function f() { if (c.state === "running") { c.removeEventListener("statechange", f); r(performance.now()); } }))); return s.apply(this, a); };`;
const srv = Bun.serve({
  port: 4896,
  fetch: (q) => {
    const p = new URL(q.url).pathname;
    if (p === "/click.wav") return new Response(wav.buffer, { headers: { "content-type": "audio/wav" } });
    if (p.endsWith(".js")) return new Response(Bun.file(join(OUT, p.slice(1))), { headers: { "content-type": "text/javascript" } });
    return new Response(`<!doctype html><body style="height:600px"><div id="main"></div><script>${SPY}</script><script type="module" src="/${p.slice(1)}.js"></script>`, { headers: { "content-type": "text/html" } });
  },
});
const browser = await openBrowser("edge", ["--frames"]);
const { cdp } = browser;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const results: Record<string, { first: number; call: number }> = {};
for (const name of Object.keys(APPS)) {
  const firsts: number[] = [];
  const calls: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    if (process.env.DEBUG) console.error(name, run);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await cdp.navigate(`http://localhost:${srv.port}/${name}?run=${run}`).catch(() => {});
    await cdp.eval(`new Promise((r) => { const w = () => (window.app ? r() : setTimeout(w, 5)); w(); })`);
    await Bun.sleep(1000);
    // the reader's click: the browser lets audio start
    for (const type of ["mousePressed", "mouseReleased"]) await cdp.send("Input.dispatchMouseEvent", { type, x: 40, y: 40, button: "left", clickCount: 1 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const first = await cdp.eval<number>(`new Promise((resolve) => { __starts.length = 0; const t = performance.now(); app.play(); const wait = () => (__starts.length ? __starts[0].then((at) => resolve(at - t)) : performance.now() - t > 3000 ? resolve(-1) : setTimeout(wait, 1)); wait(); })`);
    if (first < 0) throw new Error(`${name}: no sound started`);
    firsts.push(first);
    // (until a task later: work a library does in promises counts)
    const each = await cdp.eval<number[]>(`(async () => { const task = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); await new Promise((r) => setTimeout(r, 300)); const xs = []; for (let i = 0; i < 30; i++) { const t = performance.now(); app.play(); await task(); xs.push(performance.now() - t); await new Promise((r) => setTimeout(r, 80)); } return xs; })()`);
    calls.push(median(each));
  }
  results[name] = { first: median(firsts), call: median(calls) };
  console.log(`${name.padEnd(10)} JS ${String(sizes[name]).padStart(6)} B gz · first sound ${median(firsts).toFixed(1).padStart(6)} ms · a call ${median(calls).toFixed(3)} ms`);
}
await Bun.write(join(DIR, "sound.json"), JSON.stringify({ runs: RUNS, results, sizes }, null, 2));
await browser.close();
srv.stop(true);
process.exit(0);
