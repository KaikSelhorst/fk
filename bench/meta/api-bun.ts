// The floor for bench/meta/api.ts: the same API with Bun.serve's routes alone.
import { getPost } from "../dev/fk/data";

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: "0.0.0.0",
  routes: {
    "/": new Response("<h1>Posts</h1>", { headers: { "content-type": "text/html" } }),
    "/api/posts/:slug": {
      GET: async (req) => Response.json(await getPost(req.params.slug)),
      POST: async (req) => Response.json({ liked: req.params.slug, by: ((await req.json()) as { by: string }).by }),
    },
  },
});
