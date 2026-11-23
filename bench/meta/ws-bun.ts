// The same WebSocket as bench/dev's apps on Bun.serve alone: the floor of bench/meta/ws.ts.
Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: "0.0.0.0",
  fetch(request, server) {
    if (new URL(request.url).pathname === "/ws" && server.upgrade(request, { data: {} })) return;
    return new Response("ok");
  },
  websocket: {
    open(ws) {
      ws.subscribe("bench");
    },
    message(ws, message) {
      const text = String(message);
      if (text.startsWith("pub")) ws.publish("bench", text);
      else ws.send(text);
    },
  },
});
