// Experiment: a large upload through the server, three ways. The server's
// peak memory (VmHWM, its own process) and the time from the request to the
// answer, for a multipart form of one 100 MB file and a text field:
//   formData   request.formData(): Bun's parser, the whole body in memory (fk today)
//   streamed   a multipart parser reading the body as it comes, a file's bytes
//              written to a file on disk as they arrive (a prototype, Bun only)
//   raw        the file as the body itself, Bun.write(path, request) (no multipart)
// Each in a server of its own, started fresh, median of 5.
// Usage: bun bench/server-fns/upload.ts [--mb 100]
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MB = Number(process.argv[process.argv.indexOf("--mb") + 1] || 100);
const OUT = join(import.meta.dir, "out/upload");

if (process.argv[2] === "--serve") {
  const mode = process.argv[3]!;
  const dir = process.argv[4]!;
  const server = Bun.serve({
    port: 0,
    maxRequestBodySize: 1 << 30,
    async fetch(request) {
      const t0 = performance.now();
      let saved = 0;
      if (mode === "formData") {
        const form = await request.formData();
        const f = form.get("file") as File;
        saved = await Bun.write(join(dir, "formData.bin"), f);
      } else if (mode === "streamed") {
        const fields = await streamed(request, dir);
        saved = (fields.file as { size: number }).size;
      } else saved = await Bun.write(join(dir, "raw.bin"), request);
      return Response.json({ saved, ms: performance.now() - t0 });
    },
  });
  console.log(server.port);
} else if (process.argv[2] === "--verify") await verify();
else await main();

/** The prototype's bytes against the sent ones: random data, the body cut in chunks of every size around the boundary's. */
async function verify() {
  const dir = join(OUT, "verify");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let bad = 0;
  for (const size of [0, 1, 70, 4096, 3 * 1024 * 1024 + 17])
    for (const step of [1, 7, 69, 70, 71, 65536]) {
      if (size > 100000 && step < 1000) continue;
      const data = crypto.getRandomValues(new Uint8Array(Math.max(size, 0)).fill(0).map((_, i) => i)) as Uint8Array;
      // a part of it that looks like a delimiter's start
      if (size > 200) data.set(new TextEncoder().encode("\r\n--"), 100);
      const form = new FormData();
      form.append("title", "a video");
      form.append("file", new Blob([data]), "v.bin");
      // one serialization: each picks its own boundary
      const serialized = new Response(form);
      const type = serialized.headers.get("content-type")!;
      const whole = new Uint8Array(await serialized.arrayBuffer());
      const body = new ReadableStream({
        start(c) {
          for (let i = 0; i < whole.length; i += step) c.enqueue(whole.subarray(i, i + step));
          c.close();
        },
      });
      const fields = await streamed(new Request("http://x/", { method: "POST", body, headers: { "content-type": type } }), dir);
      const f = fields.file as { file: string; size: number };
      if (f === undefined) {
        bad++;
        console.log(`  NO FILE: ${size} bytes in chunks of ${step}: fields ${JSON.stringify(fields)}`);
        continue;
      }
      const got = new Uint8Array(await Bun.file(f.file).arrayBuffer());
      const ok = fields.title === "a video" && got.length === data.length && Buffer.compare(Buffer.from(got), Buffer.from(data)) === 0;
      if (!ok) {
        bad++;
        console.log(`  WRONG: ${size} bytes in chunks of ${step}: title ${JSON.stringify(fields.title)}, ${got.length} bytes`);
      }
    }
  console.log(bad === 0 ? "  every size and chunking: the same bytes, the field the same" : `  ${bad} wrong`);
  rmSync(dir, { recursive: true, force: true });
}

/**
 * The prototype: a multipart body read as it comes; each part's headers
 * parsed, a file part's bytes written to `dir` as they arrive (never the
 * whole file in memory), a text part kept (small). The boundary searched
 * across chunk edges: the last (boundary length) bytes of a chunk wait for
 * the next.
 */
async function streamed(request: Request, dir: string): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") ?? "";
  const b = /boundary=(?:"([^"]+)"|([^;]+))/.exec(type);
  if (b === null) throw new Error("no boundary");
  const delim = Buffer.from("\r\n--" + (b[1] ?? b[2]));
  const fields: Record<string, unknown> = {};
  // the body starts with "--boundary": as if a CRLF came before it
  let buf: Buffer = Buffer.from("\r\n");
  let part: { name: string; file: string | null; sink: ReturnType<ReturnType<typeof Bun.file>["writer"]> | null; text: Buffer[]; size: number } | null = null;
  let inHeaders = false;
  const flush = async (bytes: Buffer) => {
    if (part === null || bytes.length === 0) return;
    part.size += bytes.length;
    if (part.sink !== null) part.sink.write(bytes);
    else part.text.push(bytes);
  };
  const end = async () => {
    if (part === null) return;
    if (part.sink !== null) {
      await part.sink.end();
      fields[part.name] = { file: part.file, size: part.size };
    } else fields[part.name] = Buffer.concat(part.text).toString("utf8");
    part = null;
  };
  for await (const chunk of request.body!) {
    buf = buf.length === 0 ? Buffer.from(chunk) : Buffer.concat([buf, chunk]);
    for (;;) {
      if (inHeaders) {
        const h = buf.indexOf("\r\n\r\n");
        if (h === -1) break;
        const head = buf.subarray(0, h).toString("utf8");
        buf = buf.subarray(h + 4);
        const name = /name="([^"]*)"/.exec(head)?.[1] ?? "";
        const filename = /filename="([^"]*)"/.exec(head)?.[1];
        const file = filename === undefined ? null : join(dir, "streamed-" + crypto.randomUUID());
        part = { name, file, sink: file === null ? null : Bun.file(file).writer({ highWaterMark: 1 << 20 }), text: [], size: 0 };
        inHeaders = false;
        continue;
      }
      const at = buf.indexOf(delim);
      if (at === -1) {
        // all but the bytes that could start a boundary
        const keep = Math.min(buf.length, delim.length - 1);
        await flush(buf.subarray(0, buf.length - keep));
        buf = buf.subarray(buf.length - keep);
        break;
      }
      await flush(buf.subarray(0, at));
      await end();
      const after = buf.subarray(at + delim.length);
      if (after.length < 2) {
        buf = buf.subarray(at);
        break;
      }
      // "--" after the boundary: the last one
      if (after[0] === 0x2d && after[1] === 0x2d) return fields;
      buf = after.subarray(2);
      inHeaders = true;
    }
  }
  await end();
  return fields;
}

async function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const data = new Uint8Array(MB * 1024 * 1024);
  for (let i = 0; i < data.length; i += 4096) data[i] = i & 255;
  const blob = new Blob([data], { type: "application/octet-stream" });
  console.log(`\nA ${MB} MB file uploaded to a fresh server, median of 5: its peak memory and time\n`);
  console.log(`  ${"".padEnd(10)} ${"peak MB".padStart(8)} ${"ms".padStart(7)}   saved`);
  const results: Record<string, unknown> = {};
  for (const mode of ["formData", "streamed", "raw"]) {
    const runs: { peak: number; ms: number; saved: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const dir = join(OUT, `${mode}-${i}`);
      mkdirSync(dir);
      const proc = Bun.spawn([process.execPath, import.meta.path, "--serve", mode, dir], { stdout: "pipe", stderr: "inherit" });
      const reader = proc.stdout.getReader();
      const port = Number(new TextDecoder().decode((await reader.read()).value).trim());
      const idle = peak(proc.pid);
      const body = mode === "raw" ? blob : (() => {
        const f = new FormData();
        f.append("title", "a video");
        f.append("file", blob, "video.bin");
        return f;
      })();
      const t0 = performance.now();
      const r = (await (await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body })).json()) as { saved: number };
      const ms = performance.now() - t0;
      runs.push({ peak: peak(proc.pid) - idle, ms, saved: r.saved });
      proc.kill();
      await proc.exited;
      rmSync(dir, { recursive: true, force: true });
    }
    runs.sort((a, b) => a.ms - b.ms);
    const m = runs[2]!;
    const peaks = runs.map((r) => r.peak).sort((a, b) => a - b);
    results[mode] = { peakMB: peaks[2], ms: m.ms, saved: m.saved };
    console.log(`  ${mode.padEnd(10)} ${peaks[2]!.toFixed(0).padStart(8)} ${m.ms.toFixed(0).padStart(7)}   ${(m.saved / 1024 / 1024).toFixed(1)} MB${m.saved === data.length ? "" : "  (WRONG SIZE)"}`);
  }
  writeFileSync(join(import.meta.dir, "upload.json.out"), JSON.stringify({ mb: MB, results }, null, 2));
}

/** A process's peak resident memory so far, in MB (Linux: VmHWM). */
function peak(pid: number): number {
  const s = readFileSync(`/proc/${pid}/status`, "utf8");
  return Number(/VmHWM:\s+(\d+)/.exec(s)![1]) / 1024;
}
void statSync;
