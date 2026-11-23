// The same API in Hono (bench/meta/api.ts: fk with a router mounted), nothing of fk in it;
// and the same WebSocket as routes/ws.ts (bench/meta/ws.ts), Hono's on Bun.
import { Hono } from "hono";
import { upgradeWebSocket } from "hono/bun";
import { getPost } from "../data";

export const app = new Hono().basePath("/hono");
app.get("/posts/:slug", async (c) => c.json(await getPost(c.req.param("slug"))));
app.post("/posts/:slug", async (c) => c.json({ liked: c.req.param("slug"), by: (await c.req.json<{ by: string }>()).by }));
// Bun's topics through the raw socket, as Hono's docs show for pub/sub
app.get(
  "/ws",
  upgradeWebSocket(() => ({
    onOpen: (_e, ws) => (ws.raw as any).subscribe("bench"),
    onMessage: (e, ws) => {
      const text = String(e.data);
      if (text.startsWith("pub")) (ws.raw as any).publish("bench", text);
      else ws.send(text);
    },
  })),
);
