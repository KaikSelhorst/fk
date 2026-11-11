// SolidStart's production build served by Bun.serve: dist/client as static
// files, every other request to the handler it builds (dist/server).
import { join } from "node:path";
import handler from "./dist/server/entry-server.js";

const client = join(import.meta.dir, "dist/client");
Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: "0.0.0.0",
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/_build/") && !path.includes("..")) {
      const f = Bun.file(join(client, path));
      if (await f.exists()) return new Response(f, { headers: { "cache-control": "public, max-age=31536000, immutable" } });
    }
    return handler.fetch(request);
  },
});
