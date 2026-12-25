// fk/api: calls to the app's endpoints, as fetch makes them.
import { afterEach, describe, expect, test } from "bun:test";
import { api } from "../src/api";

const real = globalThis.fetch;
afterEach(() => void (globalThis.fetch = real));
/** fetch, recording what each call sent. */
const sent: { url: string; init: RequestInit }[] = [];
const record = () => {
  sent.length = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => (sent.push({ url, init }), new Response(null, { status: 204 }))) as typeof fetch;
};

describe("fk/api", () => {
  test("json with the caller's headers, in any form fetch takes: kept, their content type winning; json and params not passed to fetch (#216)", async () => {
    record();
    const call = api.post as unknown as (to: string, o: object) => Promise<Response>;
    await call("/api/posts/[slug]", { params: { slug: "a" }, json: { n: 1 }, headers: new Headers({ authorization: "Bearer x" }) });
    await call("/api/x", { json: 1, headers: [["x-a", "1"]] });
    await call("/api/x", { json: "t", headers: { "Content-Type": "text/plain" } });
    const h = sent.map((s) => Object.fromEntries(new Headers(s.init.headers)));
    expect(h).toEqual([
      { authorization: "Bearer x", "content-type": "application/json" },
      { "x-a": "1", "content-type": "application/json" },
      { "content-type": "text/plain" },
    ]);
    expect(sent[0]!.url).toBe("/api/posts/a");
    expect([sent[0]!.init.body, "json" in sent[0]!.init, "params" in sent[0]!.init]).toEqual(['{"n":1}', false, false]);
  });

  test("a parameter never picks another site: a rest that starts with /, an empty one (#415)", async () => {
    record();
    const call = api.get as unknown as (to: string, o: object) => Promise<Response>;
    await call("/[...path]", { params: { path: "/evil.com/x" } });
    expect(sent.map((s) => s.url)).toEqual(["/evil.com/x"]);
    expect(async () => call("/[tenant]/[id]", { params: { tenant: "", id: "evil.com" } })).toThrow("a route's parameter has the segment");
    expect(sent.length).toBe(1);
  });
});
