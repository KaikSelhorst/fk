// The same API in Hono (bench/meta/api.ts: fk with a router mounted), nothing of fk in it.
import { Hono } from "hono";
import { getPost } from "../data";

export const app = new Hono().basePath("/hono");
app.get("/posts/:slug", async (c) => c.json(await getPost(c.req.param("slug"))));
app.post("/posts/:slug", async (c) => c.json({ liked: c.req.param("slug"), by: (await c.req.json<{ by: string }>()).by }));
