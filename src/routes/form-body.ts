// A server function's body, read as it comes (fnResponse): JSON, a form
// (urlencoded or multipart), each within the function's limit. A file of a
// multipart form is kept in memory up to SPILL, then, on a platform with a
// disk (Bun's: src/platform/bun.ts), written to a temporary file as its
// bytes arrive: a 100 MB upload takes ~27 MB of the server's memory, not the
// whole file twice (request.formData(): 222 MB). The function gets a File
// either way; a temporary one is deleted once the call has answered (see
// BodyRead.done). Without a disk (Cloudflare Workers), in memory.

/** A file written as its bytes arrive. */
export interface DiskFile {
  write(bytes: Uint8Array): void;
  /** its bytes all written: the File's contents, read from where they are */
  end(): Promise<Blob>;
}
/** A request's temporary files, on the platform's disk: each made as a file grows past SPILL, all deleted by done(). */
export interface Disk {
  file(type: string): DiskFile;
  done(): void;
}

/** A file's bytes kept in memory up to this; past it, on disk. */
const SPILL = 1 << 20;
/** A part's headers: past this, not a form. */
const HEAD_MAX = 16 << 10;

/** A boundary's end, after its name: the last one's `--`, or a line's (spaces before its break). */
const ENDS = /^(?:--|[ \t]*\r\n)/;
/** What may still be one, once more bytes come (spaces past 100: no boundary's). */
const MAY_END = /^(?:-|[ \t]{0,100}\r?)$/;

/** Too large for the function's limit: fnResponse answers 413, naming it. */
export class TooLarge extends Error {}
/** A form of more fields (files too) than the function takes: 413 as well, naming it. */
export class TooMany extends Error {}
/** Not the form it says it is (no boundary, a part's headers too long or unended): 400. */
export class BadBody extends Error {}

/**
 * A file's name as sent, without the folders before it: `../server.js` and
 * `C:\\x\\y.mp4` are what a client wrote, not a path of this server's (RFC
 * 7578, 4.2). None for a name that is one (`..`).
 */
const baseName = (filename: string): string => ((n) => (n === "." || n === ".." ? "" : n))(filename.slice(Math.max(filename.lastIndexOf("/"), filename.lastIndexOf("\\")) + 1));

export interface BodyRead {
  /** the body's value: JSON's, or a FormData */
  value: unknown;
  /** deletes the temporary files (none: a no-op) */
  done: () => void;
}

/** The body's bytes, up to `limit`: more is TooLarge, before or while they come. */
async function bytesOf(request: Request, limit: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length") ?? NaN);
  if (declared > limit) throw new TooLarge();
  // its size declared and within the limit: the body ends there (HTTP), read at once (2× faster than its
  // stream; request.body not touched: reading it makes one)
  if (declared >= 0) return new Uint8Array(await request.arrayBuffer());
  if (request.body === null) return new Uint8Array(0);
  // sent in chunks, its size unknown: counted as they come
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.length;
    if (size > limit) throw new TooLarge();
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

/** The JSON body, within `limit` (unparsable: null, as before). */
export async function jsonBody(request: Request, limit: number): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? NaN);
  // (its size declared and within the limit: parsed at once by Bun, see bytesOf)
  if (declared >= 0 && declared <= limit)
    try {
      return await request.json();
    } catch {
      return null;
    }
  const bytes = await bytesOf(request, limit);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

/**
 * A form's body (urlencoded or multipart) as a FormData, within `limit`
 * bytes and `fields` fields: counted before they are made (10 MB of `a&a&…`
 * was 420 MB of them, #485).
 */
export async function formBody(request: Request, limit: number, disk?: () => Disk, fields = Infinity): Promise<BodyRead> {
  const type = request.headers.get("content-type") ?? "";
  // (its media type in any case; its boundary as written)
  if (!type.toLowerCase().startsWith("multipart/form-data")) {
    const bytes = await bytesOf(request, limit);
    // (an `&` between two fields)
    for (let n = 1, at = bytes.indexOf(38); at !== -1; at = bytes.indexOf(38, at + 1)) if (++n > fields) throw new TooMany();
    const form = new FormData();
    for (const [k, v] of new URLSearchParams(new TextDecoder().decode(bytes))) form.append(k, v);
    return { value: form, done: () => {} };
  }
  const declared = Number(request.headers.get("content-length") ?? NaN);
  if (declared > limit) throw new TooLarge();
  const b = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type);
  if (b === null) throw new BadBody("a multipart body with no boundary");
  const delim = Buffer.from("\r\n--" + (b[1] ?? b[2]));
  const form = new FormData();
  let files: Disk | null = null;
  const done = () => files?.done();
  type Part = { name: string; filename: string | null; type: string; kept: Buffer[]; size: number; sink: DiskFile | null };
  let part: Part | null = null;
  const write = (bytes: Buffer) => {
    if (part === null || bytes.length === 0) return;
    part.size += bytes.length;
    if (part.sink !== null) {
      part.sink.write(bytes);
      return;
    }
    part.kept.push(bytes);
    // a file past SPILL: on disk from here, what was kept first (no disk: kept)
    if (part.filename !== null && part.size > SPILL && disk !== undefined) {
      part.sink = (files ??= disk()).file(part.type);
      for (const k of part.kept) part.sink.write(k);
      part.kept = [];
    }
  };
  const end = async () => {
    const p = part;
    if (p === null) return;
    part = null;
    if (p.filename === null) form.append(p.name, Buffer.concat(p.kept).toString("utf8"));
    else if (p.sink !== null) form.append(p.name, new File([await p.sink.end()], p.filename, { type: p.type }));
    else {
      // in memory (no disk: a Worker): the File made from its chunks, one copy
      // (joined first, then a Blob, then a File, a 90 MB upload was 3 to 4
      // copies at once, past a Worker's 128 MB)
      const file = new File(p.kept as Uint8Array<ArrayBuffer>[], p.filename, { type: p.type });
      p.kept = [];
      form.append(p.name, file);
    }
  };
  try {
    // the body starts with "--boundary": as if a CRLF came before it
    let buf: Buffer = Buffer.from("\r\n");
    let inHeaders = false;
    let last = false;
    let parts = 0;
    // every byte that comes counts: the parts' headers and the boundaries
    // too (empty parts with 16 kB names each, sent in chunks, got past it)
    let received = 0;
    reading: for await (const chunk of request.body ?? []) {
      received += chunk.length;
      if (received > limit) throw new TooLarge();
      buf = buf.length === 0 ? Buffer.from(chunk) : Buffer.concat([buf, chunk]);
      for (;;) {
        if (inHeaders) {
          const h = buf.indexOf("\r\n\r\n");
          if (h === -1) {
            if (buf.length > HEAD_MAX) throw new BadBody("a form's part with headers past 16 kB");
            break;
          }
          if (++parts > fields) throw new TooMany();
          const head = buf.subarray(0, h).toString("utf8");
          buf = buf.subarray(h + 4);
          // (names and filenames as the browser escaped them: `"` as %22, as Bun's formData() gives them)
          const disposition = /^content-disposition:(.*)$/im.exec(head)?.[1] ?? "";
          // (or bare, `name=a`: a client's own, not a browser's)
          const param = (re: RegExp) => ((m) => m?.[1] ?? m?.[2])(re.exec(disposition));
          const filename = param(/;\s*filename=(?:"([^"]*)"|([^;\s"]+))/i);
          part = {
            name: param(/;\s*name=(?:"([^"]*)"|([^;\s"]+))/i) ?? "",
            filename: filename === undefined ? null : baseName(filename),
            type: /^content-type:\s*([^\r\n;]+(?:;[^\r\n]*)?)$/im.exec(head)?.[1]?.trim() ?? (filename === undefined ? "" : "application/octet-stream"),
            kept: [],
            size: 0,
            sink: null,
          };
          inHeaders = false;
          continue;
        }
        // the next boundary: its name, and its line's end after it (`--XXY` is no boundary `XX`)
        let at = buf.indexOf(delim);
        let ends: string | undefined;
        for (; at !== -1; at = buf.indexOf(delim, at + 1)) {
          const next = buf.subarray(at + delim.length, at + delim.length + 128).toString("latin1");
          ends = ENDS.exec(next)?.[0];
          if (ends !== undefined || MAY_END.test(next)) break;
        }
        if (at === -1) {
          // all but the bytes that could start a boundary
          const keep = Math.min(buf.length, delim.length - 1);
          write(buf.subarray(0, buf.length - keep));
          buf = buf.subarray(buf.length - keep);
          break;
        }
        write(buf.subarray(0, at));
        // not known yet: the rest of its line is on its way
        if (ends === undefined) {
          buf = buf.subarray(at);
          break;
        }
        await end();
        // "--" after the boundary: the last one
        if (ends === "--") {
          last = true;
          break reading;
        }
        buf = buf.subarray(at + delim.length + ends.length);
        inHeaders = true;
      }
    }
    if (!last) throw new BadBody("a multipart body that ends before its last boundary");
    return { value: form, done };
  } catch (e) {
    await (part as Part | null)?.sink?.end();
    done();
    throw e;
  }
}
