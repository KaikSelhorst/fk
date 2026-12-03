// The Lab's study of "WebSockets on every platform": /lab/sockets-anywhere (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "sockets-anywhere",
  title: "WebSockets on every platform",
  question:
    "What does a route's `socket` (and `publish()` from anywhere) look like so that one file works on Bun, Vercel and Cloudflare Workers, where connections live in Durable Objects?",
  status: "decided",
  chosen: "own-handlers",
  criteria: [
    { key: "same", label: "Same everywhere", hint: "one file, one behavior on every platform (no topic that works on one and not another)" },
  ],
  notes: [
    "Today (fk/routes): `export const socket = { open(ws), message(ws, data), close(ws) }`, typed as Bun's " +
      "`WebSocketHandler`; `ws.data` holds the path's params and the middleware's locals; `ws.subscribe(topic)`, " +
      "`ws.publish(topic, data)` and `publish(topic, data)` from any load, endpoint or server function (Bun's server topics). " +
      "A router file (Hono) gets Bun's server as `fetch`'s second argument, for `server.upgrade`.",
    "Bun: one process holds every connection; topics are the server's. Vercel's Bun runtime takes a Bun.serve entrypoint with " +
      "WebSocket handlers (unverified: whether instances share topics; serverless instances usually do not).",
    "Cloudflare Workers: a Worker accepts a connection with `WebSocketPair`, but each request may run in another isolate: " +
      "connections that talk to each other must meet in a Durable Object. Its hibernation API keeps idle connections free " +
      "(`ctx.acceptWebSocket(ws, tags)`, `ctx.getWebSockets(tag)`): a tag is fixed when the connection is accepted, so a topic " +
      "joined later lives in the connection's attachment (`serializeAttachment`), and a publish walks the connections.",
    "One Durable Object per topic (`idFromName(topic)`) scales a room apart from the others; one for the whole app is simpler " +
      "and caps every connection on one object. A connection in several topics, with one object per topic, needs one connection " +
      "per topic or a relay: the shape of `subscribe` decides which is possible.",
    "`publish()` from a load or a server function on Workers is a call to the topic's Durable Object (through its namespace " +
      "binding): async, where Bun's is sync. Whichever shape is chosen, `publish()` returns a promise everywhere, or differs.",
    "The browser's side does not change: `new WebSocket(url)`.",
    "Chosen by the user, 2026-12-03, with these refinements, so that one file behaves the same on Bun and in a Durable Object:",
    "`publish()` returns a promise and need not be awaited: fk keeps the request alive until it is delivered (on Workers " +
      "through waitUntil, as after() does), so `publish(…)` is the same line everywhere.",
    "`ws.data` is serializable and small everywhere: on Workers it is the connection's attachment (`serializeAttachment`, " +
      "2 kB at most), which survives hibernation; the middleware's locals (a user object, a database handle) do not fit. " +
      "Checked in development on Bun too, with an error that says what to keep (an id, not the object).",
    "A socket file's module state (`const online = new Map()`) is one map on Bun and one per Durable Object on Workers, " +
      "lost when it hibernates: said in the docs, warned about in development, or given a way of its own (to study).",
    "`drain` (Bun's backpressure) leaves the common API: Workers have none.",
    "A message is `string | ArrayBuffer` everywhere (Bun gives Buffers for binary, Workers ArrayBuffers).",
    "The biggest open piece, studied in socket-rooms: a socket's path as its room (one Durable Object per path), so a " +
      "room's own subscribe and publish stay inside one object.",
  ],
  frameworks: [
    {
      name: "Nitro / Nuxt (crossws)",
      code: `// server/routes/_ws.ts: one API, an adapter per runtime
export default defineWebSocketHandler({
  open(peer) { peer.subscribe("chat"); },
  message(peer, message) { peer.publish("chat", message.text()); },
});`,
      complaints: [
        "Topics unsupported on plain Cloudflare, supported only with the Durable Objects adapter (crossws' table)",
        "Several Durable Object instances: a publish reaches only its own instance unless a sync adapter relays it",
      ],
    },
    {
      name: "Hono",
      code: `import { upgradeWebSocket } from "hono/cloudflare-workers"; // or hono/bun, hono/deno
app.get("/ws", upgradeWebSocket(() => ({
  onMessage(event, ws) { ws.send(event.data); },
})));`,
      complaints: [
        "An import per runtime: the app's code changes with the platform",
        "No topics: a room is the app's to build (on Workers, its own Durable Object)",
        "onOpen not supported on Cloudflare Workers",
      ],
    },
    {
      name: "PartyKit / partyserver",
      code: `// a class per room, on Durable Objects
export class Chat extends Server {
  onMessage(conn, message) { this.broadcast(message, [conn.id]); }
}`,
      complaints: ["Cloudflare only", "A room is a class and a binding: more to know than a route file"],
    },
    {
      name: "SvelteKit, Next.js, Astro",
      code: `// none built in: a separate server, or the platform's API by hand`,
      complaints: ["The most asked-for feature in SvelteKit's issues (an open discussion for years)"],
    },
  ],
  options: [
    {
      id: "own-handlers",
      name: "fk's own types, Bun's shape",
      summary:
        "The same handler object as today, typed by fk (`Socket`, `SocketPeer`): `open`, `message`, `close`; `ws.send`, " +
        "`ws.subscribe`, `ws.unsubscribe`, `ws.data`; `publish()` returns a promise everywhere. On Bun, Bun's server; on " +
        "Workers, a Durable Object fk writes (one per socket path, see socket-rooms).",
      code: `// routes/chat/[room]/socket.ts: the same file on every platform
export const socket: Socket<"/chat/[room]/socket"> = {
  open(ws) { ws.subscribe("chat:" + ws.data.params.room); },
  message(ws, text) { ws.publish("chat:" + ws.data.params.room, text); }, // text: string | ArrayBuffer
};
// from a server function: delivered even without await
publish("chat:lobby", "announced");`,
      pros: [
        "Today's apps change only their types",
        "Topics everywhere, the way Bun and crossws have them",
        "One file, one behavior: what the platform needs (a Durable Object) is fk's",
      ],
      cons: [
        "A Durable Object fk writes and keeps: the biggest piece of the Cloudflare target",
        "A connection in several topics on Workers: a relay between objects, or one topic per connection (to measure)",
      ],
      cost: "fk's types; Bun unchanged; a Durable Object class and its wrangler binding for Workers",
      scores: { dx: 5, performance: 4, size: 4, effort: 2, familiar: 4, same: 5 },
      recommended: true,
    },
    {
      id: "standard-websocket",
      name: "The WHATWG WebSocket on the server",
      summary:
        "The handler gets a standard `WebSocket` (Workers' and Deno's server shape): `ws.addEventListener(\"message\", …)`, " +
        "`ws.send`; topics through an fk function (`subscribe(ws, topic)`).",
      code: `export const socket = (ws: WebSocket, { params }: SocketArgs<"/chat/[room]/socket">) => {
  subscribe(ws, "chat:" + params.room);
  ws.addEventListener("message", (e) => publish("chat:" + params.room, e.data));
};`,
      pros: ["The platform's object (GUIDELINES rule 2): the browser's API, the same on the server", "Workers and Deno natively"],
      cons: [
        "Bun has no such object on the server: fk would wrap Bun's handlers into one (a cost per message)",
        "Hibernation on Workers calls a class's methods, not listeners: listeners keep an object awake",
        "Topics are functions apart from the socket: two ideas where one did",
      ],
      cost: "a WebSocket wrapper over Bun's handlers; the same Durable Object work",
      scores: { dx: 4, performance: 3, size: 4, effort: 2, familiar: 4, same: 5 },
    },
    {
      id: "bun-only-sockets",
      name: "Sockets on Bun only",
      summary: "`socket` stays Bun's; a Vercel or Cloudflare build with a socket stops and says to deploy on Bun.",
      code: `$ fk build --target cloudflare
routes/chat/[room]/socket.ts: WebSockets run on a Bun server: deploy with fk build (Docker, Fly, Railway)`,
      pros: ["Nothing to build", "No behavior that differs: the build refuses"],
      cons: ["A realtime app cannot use Workers", "The types still name Bun"],
      cost: "an error message",
      scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 3, same: 4 },
    },
    {
      id: "no-topics",
      name: "Sockets everywhere, topics on Bun",
      summary: "One connection's own messages work everywhere; subscribe and publish only on Bun.",
      code: `export const socket = { message(ws, text) { ws.send("echo " + text); } }; // everywhere
// ws.subscribe(…): Bun only`,
      pros: ["Small: no Durable Object"],
      cons: ["The same file does something on Bun and less on Workers: a surprise, against GUIDELINES' first rule"],
      cost: "a WebSocketPair entry for Workers",
      scores: { dx: 2, performance: 4, size: 5, effort: 4, familiar: 3, same: 1 },
    },
  ],
};
