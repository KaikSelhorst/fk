// A server function's body read as it comes: src/routes/form-body.ts, and fnResponse's limit.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BadBody, formBody, jsonBody, TooLarge, TooMany } from "../src/routes/form-body";
import { fnResponse, server, serving } from "../src/routes";
import { disk } from "../src/platform/bun";

/** A request whose body arrives in chunks of `size` bytes (a network's, cut anywhere). */
function chunked(body: Uint8Array, type: string, size: number, length = true): Request {
  let at = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= body.length) return c.close();
      c.enqueue(body.slice(at, (at += size)));
    },
  });
  return new Request("http://site.test/", { method: "POST", body: stream, headers: { "content-type": type, ...(length ? { "content-length": String(body.length) } : {}) }, duplex: "half" } as RequestInit);
}
/** A multipart body as a browser writes it, from a FormData. */
async function multipart(form: FormData): Promise<{ bytes: Uint8Array; type: string }> {
  const r = new Request("http://site.test/", { method: "POST", body: form });
  // (its type read first: Bun drops it once the body is read)
  const type = r.headers.get("content-type")!;
  return { bytes: new Uint8Array(await r.arrayBuffer()), type };
}
const uploads = () => readdirSync(tmpdir()).filter((d) => d.startsWith("fk-upload-"));

describe("a form's body, read as it comes", () => {
  test("its boundary by that name only; a part's name and file name without quotes: as formData() reads them (#300)", async () => {
    const body = (d: string) => new TextEncoder().encode(`--XyZ\r\ncontent-disposition: form-data; ${d}\r\n\r\nv\r\n--XyZ--\r\n`);
    for (const type of ["multipart/form-data; xboundary=no; boundary=XyZ", 'multipart/form-data;boundary="XyZ"', "multipart/form-data; Boundary=XyZ; charset=utf-8"])
      expect([...((await formBody(chunked(body('name="a"'), type, 7), 1e6)).value as FormData)].map(String)).toEqual(["a,v"]);
    const bare = ((await formBody(chunked(body("name=a"), "multipart/form-data; boundary=XyZ", 7), 1e6)).value as FormData);
    expect(bare.get("a")).toBe("v");
    const file = ((await formBody(chunked(body("name=f; filename=x.txt"), "multipart/form-data; boundary=XyZ", 7), 1e6)).value as FormData).get("f") as File;
    expect([file.name, await file.text()]).toEqual(["x.txt", "v"]);
    expect(((await formBody(chunked(body('name="a;b"; filename=""'), "multipart/form-data; boundary=XyZ", 7), 1e6)).value as FormData).has("a;b")).toBe(true);
  });

  test("a file's name is a name, never a path: what a client wrote before the last / or \\ is dropped (#474)", async () => {
    const nameOf = async (filename: string) => {
      const body = new TextEncoder().encode(`--X\r\ncontent-disposition: form-data; name="f"; filename="${filename}"\r\n\r\nv\r\n--X--\r\n`);
      return (((await formBody(chunked(body, "multipart/form-data; boundary=X", 64), 1e6)).value as FormData).get("f") as File).name;
    };
    for (const [sent, name] of [["../dist/server.js", "server.js"], ["a/../../x", "x"], ["/abs.txt", "abs.txt"], ["C:\\x\\y.mp4", "y.mp4"], ["..\\..\\z", "z"], ["a photo..é.png", "a photo..é.png"], [".env", ".env"]])
      expect(await nameOf(sent!)).toBe(name!);
    // one that is only a path has none
    for (const sent of ["..", ".", "a/..", "dir/"]) expect(["", undefined]).toContain(await nameOf(sent));
  });

  test("a form past the fields it may have is refused before any is made, in both encodings; as many as it may, read (#485)", async () => {
    const plain = (body: string) => new Request("http://site.test/", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } });
    const parts = (n: number) => new TextEncoder().encode('--X\r\ncontent-disposition: form-data; name="a"\r\n\r\nv\r\n'.repeat(n) + "--X--\r\n");
    const several = (n: number) => chunked(parts(n), "multipart/form-data; boundary=X", 64);
    let made = 0;
    const { append } = FormData.prototype;
    FormData.prototype.append = function (this: FormData, ...args: unknown[]) {
      made++;
      return Reflect.apply(append, this, args);
    } as typeof append;
    try {
      await expect(formBody(plain("a&".repeat(100_000)), 1e6, undefined, 1000)).rejects.toBeInstanceOf(TooMany);
      expect(made).toBe(0);
      await expect(formBody(several(4), 1e6, undefined, 3)).rejects.toBeInstanceOf(TooMany);
      expect(((await formBody(plain("a=1&b=2&c=3"), 1e6, undefined, 3)).value as FormData).get("c")).toBe("3");
      expect(((await formBody(several(3), 1e6, undefined, 3)).value as FormData).getAll("a").length).toBe(3);
    } finally {
      FormData.prototype.append = append;
    }
  });

  test("every byte as sent: files of 0 to 3 MB, chunks of 1 byte to 64 kB, data holding the boundary's start", async () => {
    for (const size of [0, 1, 100, 70_000, 1_100_000, 3_000_000]) {
      const data = new Uint8Array(size);
      for (let i = 0; i < size; i++) data[i] = (i * 7919) % 256;
      // a boundary's first bytes inside the data, again and again
      for (let i = 0; i + 4 < size; i += 4099) data.set([13, 10, 45, 45], i);
      const form = new FormData();
      form.append("title", "a title, é ✓");
      form.append("file", new File([data], "f.bin", { type: "application/x-test" }));
      form.append("after", "z");
      const { bytes, type } = await multipart(form);
      for (const chunk of size > 1_000_000 ? [65_536, 7] : [1, 3, 64, 65_536]) {
        const read = await formBody(chunked(bytes, type, chunk), 10 << 20);
        const got = read.value as FormData;
        const f = got.get("file") as File;
        expect([got.get("title"), got.get("after"), f.name, f.type, f.size]).toEqual(["a title, é ✓", "z", "f.bin", "application/x-test", size]);
        expect(Buffer.compare(Buffer.from(await f.arrayBuffer()), Buffer.from(data))).toBe(0);
        read.done();
      }
    }
  }, 60000);

  test("a file past 1 MB on disk while the call runs, deleted once it is done; a smaller one in memory; no disk (Workers): in memory", async () => {
    const before = uploads().length;
    const form = new FormData();
    form.append("big", new File([new Uint8Array(2 << 20)], "big.bin"));
    form.append("small", new File(["tiny"], "s.txt", { type: "text/plain" }));
    const { bytes, type } = await multipart(form);
    // a platform without a disk: every byte kept, no file written
    const kept = await formBody(chunked(bytes, type, 65_536), 10 << 20);
    expect(uploads().length).toBe(before);
    expect(((kept.value as FormData).get("big") as File).size).toBe(2 << 20);
    kept.done();
    const mine = new Set(uploads());
    const read = await formBody(chunked(bytes, type, 65_536), 10 << 20, disk);
    expect(uploads().length).toBe(before + 1);
    // its folder: this user's only (0700), no other user of the machine reads the files in it (#267)
    const made = uploads().find((d) => !mine.has(d))!;
    expect(statSync(join(tmpdir(), made)).mode & 0o777).toBe(0o700);
    const f = (read.value as FormData).get("big") as File;
    expect(f.size).toBe(2 << 20);
    expect(await ((read.value as FormData).get("small") as File).text()).toBe("tiny");
    read.done();
    expect(uploads().length).toBe(before);
  });

  test("an empty file input, a name the browser escaped, urlencoded", async () => {
    const raw =
      '--X\r\nContent-Disposition: form-data; name="photo"; filename=""\r\nContent-Type: application/octet-stream\r\n\r\n\r\n' +
      '--X\r\nContent-Disposition: form-data; name="say %22hi%22"\r\n\r\nyes\r\n--X--\r\n';
    const read = await formBody(chunked(new TextEncoder().encode(raw), "multipart/form-data; boundary=X", 5), 1000);
    const form = read.value as FormData;
    expect([(form.get("photo") as File).size, (form.get("photo") as File).name, form.get("say %22hi%22")]).toEqual([0, "", "yes"]);
    const url = await formBody(chunked(new TextEncoder().encode("a=1&b=%C3%A9&a=2"), "application/x-www-form-urlencoded", 3), 1000);
    expect([...(url.value as FormData)]).toEqual([["a", "1"], ["b", "é"], ["a", "2"]]);
  });

  test("past the limit: refused as it is declared, or as it comes (no length sent); nothing left on disk", async () => {
    const before = uploads().length;
    const form = new FormData();
    form.append("big", new File([new Uint8Array(3 << 20)], "big.bin"));
    const { bytes, type } = await multipart(form);
    for (const length of [true, false]) await expect(formBody(chunked(bytes, type, 65_536, length), 2 << 20)).rejects.toBeInstanceOf(TooLarge);
    expect(uploads().length).toBe(before);
    await expect(jsonBody(chunked(new TextEncoder().encode(JSON.stringify(["x".repeat(2000)])), "application/json", 100, false), 1000)).rejects.toBeInstanceOf(TooLarge);
    expect(await jsonBody(chunked(new TextEncoder().encode("[1"), "application/json", 1), 1000)).toBeNull();
  });

  test("past the limit with parts' headers and boundaries: many empty parts with long names count too", async () => {
    // 200 parts of no bytes, each with a 10 kB name: 2 MB of headers for a 1 MB limit, no length sent
    const head = (i: number) => `--X\r\nContent-Disposition: form-data; name="${"a".repeat(10_000)}${i}"\r\n\r\n\r\n`;
    const body = new TextEncoder().encode(Array.from({ length: 200 }, (_, i) => head(i)).join("") + "--X--\r\n");
    await expect(formBody(chunked(body, "multipart/form-data; boundary=X", 65_536, false), 1 << 20)).rejects.toBeInstanceOf(TooLarge);
    // under it: read
    const read = (await formBody(chunked(body, "multipart/form-data; boundary=X", 65_536, false), 4 << 20)).value as FormData;
    expect([...read.keys()]).toHaveLength(200);
  });

  test("not a form: no boundary, headers past 16 kB, a body that ends before its last boundary", async () => {
    await expect(formBody(chunked(new Uint8Array(4), "multipart/form-data", 4), 1000)).rejects.toBeInstanceOf(BadBody);
    const long = new TextEncoder().encode("--X\r\nContent-Disposition: form-data; name=\"" + "a".repeat(20_000));
    await expect(formBody(chunked(long, "multipart/form-data; boundary=X", 1000), 1 << 20)).rejects.toBeInstanceOf(BadBody);
    const cut = new TextEncoder().encode('--X\r\nContent-Disposition: form-data; name="a"\r\n\r\nhalf');
    await expect(formBody(chunked(cut, "multipart/form-data; boundary=X", 7), 1000)).rejects.toBeInstanceOf(BadBody);
  });
});

describe("a server function's limit (maxSize)", () => {
  const reg = server as unknown as (id: string, ...a: unknown[]) => unknown;
  test("10 MB by default, its own when given: past it a 413 naming the function and the option; a wrong one an error", async () => {
    reg("lib/up.ts#small", async (form: FormData) => (form.get("f") as File).size, { maxSize: 1000 });
    reg("lib/up.ts#plain", async (form: FormData) => (form.get("f") as File).size);
    const call = async (id: string, size: number) => {
      const form = new FormData();
      form.append("f", new File([new Uint8Array(size)], "f.bin"));
      return (await fnResponse([], new Request("http://site.test/__fk/fn/" + encodeURIComponent(id), { method: "POST", headers: { "x-fk-call": "1" }, body: form })))!;
    };
    expect(await (await call("lib/up.ts#small", 500)).json()).toBe(500);
    const over = await call("lib/up.ts#small", 2000);
    expect(over.status).toBe(413);
    expect(await over.text()).toBe(
      "server function lib/up.ts#small: its call's body is past its limit, 1000 bytes: fk refused the rest. To take more: server(fn, { maxSize: 52428800 }) (bytes), up to Bun's 128 MB",
    );
    expect(await (await call("lib/up.ts#plain", 9 << 20)).json()).toBe(9 << 20);
    expect((await call("lib/up.ts#plain", 11 << 20)).status).toBe(413);
    // on a platform with its own limit (a Cloudflare Worker), that one is named
    serving({ maxBody: "Cloudflare's 100 MB (its Free and Pro plans), its files held in the Worker's 128 MB of memory" });
    expect(await (await call("lib/up.ts#small", 2000)).text()).toEndWith("up to Cloudflare's 100 MB (its Free and Pro plans), its files held in the Worker's 128 MB of memory");
    expect(() => reg("lib/up.ts#bad", async () => 1, { maxSize: "10mb" })).toThrow("server function lib/up.ts#bad: maxSize is the largest body its call takes, in bytes (a whole number above 0: 50 * 1024 * 1024 for 50 MB), and found 10mb");
  });

  test("files on disk while the function runs, gone after its answer", async () => {
    // the server's platform, as Bun's server gives it once it serves
    serving({ disk });
    let seen = false;
    reg("lib/up.ts#keep", async (form: FormData) => {
      seen = uploads().length > 0;
      return (await (form.get("f") as File).arrayBuffer()).byteLength;
    });
    const form = new FormData();
    form.append("f", new File([new Uint8Array(3 << 20)], "f.bin"));
    const before = uploads().length;
    const r = (await fnResponse([], new Request("http://site.test/__fk/fn/" + encodeURIComponent("lib/up.ts#keep"), { method: "POST", headers: { "x-fk-call": "1" }, body: form })))!;
    expect([await r.json(), seen, uploads().length]).toEqual([3 << 20, true, before]);
    expect(existsSync(tmpdir())).toBe(true);
  });
});

test("a line that only starts as the boundary is the part's; spaces may follow a boundary; in chunks of any size (#336)", async () => {
  const text = "hi\r\n--XXY\r\nbye\r\n--XX-\r\n--XX z";
  const bytes = new TextEncoder().encode(`--XX \t\r\ncontent-disposition: form-data; name="a"\r\n\r\n${text}\r\n--XX\r\ncontent-disposition: form-data; name="b"\r\n\r\n2\r\n--XX--\r\n`);
  for (let size = 1; size <= bytes.length; size++)
    expect([...((await formBody(chunked(bytes, "multipart/form-data; boundary=XX", size), 1e6)).value as FormData)].map(String)).toEqual([`a,${text}`, "b,2"]);
});
