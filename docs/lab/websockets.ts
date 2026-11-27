// The Lab's study of "Real-time: WebSockets": /lab/websockets (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "websockets",
  title: "Real-time: WebSockets",
  question: "How does an app keep a connection open to push and receive messages, with fk's routes and with a router of its " +
    "own (Hono)?",
  status: "built",
  chosen: "socket-export",
  criteria: [
    { key: "routers", label: "Routers", hint: "works the same for a router file (Hono's fetch) as for fk's routes" },
    { key: "auth", label: "Same server", hint: "the folder's middleware, cookies and locals apply, as to any request" },
  ],
  notes: [
    "The platform, Bun's: a connection is opened inside `fetch` with `server.upgrade(request, { data })` " +
      "(`server`: fetch's second argument), and every connection's events go to one `websocket: { open, message, " +
      "close, drain }` given to `Bun.serve`. One per server: fk owns `Bun.serve` (fk dev, dist/server.js), so fk " +
      "owns that object and sends each connection's events to its file. Pub/sub is built in: `ws.subscribe(topic)`, " +
      "`ws.publish(topic, message)`, `server.publish(topic, message)`.",
    "Hono on Bun (4.13.18, read in bench/dev): `upgradeWebSocket` from `hono/bun` takes the server from fetch's " +
      "second argument (\"env has to include the 2nd argument of fetch\" without it) and upgrades with `data: { " +
      "events, url, protocol }`; Hono's `websocket` reads `ws.data.events`. fk calls a router file's " +
      "`fetch(request)` today: it would pass the server too, as Bun does. `hono/bun` is deprecated for `@hono/bun` " +
      "in Hono 5 (the same two exports).",
    "Which file a connection is for: fk's own connections carry `ws.data.route`. A router's set their own `data` " +
      "(Hono's must stay as it is), so fk hands the router a server whose `upgrade` notes the `data` object in a " +
      "WeakMap (data → the file's `websocket`), then upgrades; on each event fk looks `ws.data` up there. `data` " +
      "that is not an object cannot be a WeakMap key: boxed, or a build error.",
    "Nothing else in the way: fk dev's reload channel is Server-Sent Events (`/__fk/live`), not a WebSocket. The " +
      "browser side is the platform's `new WebSocket(url)`: 0 B in any bundle; an app without sockets keeps its " +
      "server as it is.",
    "Already possible today, one way: a route's `GET` returning a `ReadableStream` as `text/event-stream` " +
      "(Server-Sent Events, `EventSource` in the browser). A WebSocket is for both ways (a chat, a cursor, a game); " +
      "a feed only the server writes (notifications, progress) needs nothing new.",
    "Topics, not routes: `publish(topic, message)` (Bun's `server.publish`) knows no route. A connection " +
      "subscribes to topics in its socket's `open` (`ws.subscribe(\"chat:\" + room)`); a publish goes to every " +
      "connection subscribed, whichever file opened it. The route only decides, once, which socket takes a " +
      "connection. A publish goes to the browsers, never to a socket's `message` (that runs for what a browser " +
      "sends).",
    "Topics are the server's, all of them: two socket files on \"lobby\", or a Hono connection on it, all get its " +
      "messages. Kept as Bun has it, a prefix by convention (`chat:` + room); fk rewriting names per route (Nuxt's " +
      "namespaces) would make a publish from a load have to name a route, the confusion its users report.",
    "The DX people expect (Socket.IO, PartyKit, Convex, Phoenix) is past option 1's: typed messages, a topic named " +
      "once, a browser side that reconnects and closes by itself, and, in fk, a message that is a signal. Option 1 " +
      "is the base either way; the typed topic is a layer on it.",
    "The experiment that decides: the same chat (rooms, a message list, someone joined, sent from a server " +
      "function too) written with each option and with Nuxt and SolidStart: lines and concepts to know, the " +
      "browser's bytes, messages per second and memory for 1,000 connections, and what a typo in a topic or a " +
      "message's shape does (a type error, or nothing).",
    "Built (option 1), measured: an echo, 100 connections of 500 messages each, the built server against " +
      "`Bun.serve` alone, three alternating rounds: 153,263 / 153,230 / 148,373 messages a second alone, 151,990 / " +
      "152,438 / 150,913 through fk (the look-up per event lost in the noise; the load's client, Bun on the same " +
      "machine, may be what bounds both). The browser's bundles byte for byte the same (test/routes-app); a server " +
      "without a socket gets no handler (`websocket: undefined`).",
    "Checked with Hono 4.13.18 (bench/dev), its `upgradeWebSocket` and `websocket` from hono/bun unchanged in a " +
      "router file: its fetch answers, its connection opens and echoes. A router that upgrades with no `websocket` " +
      "export: refused, its error naming the export (Hono's own complaint, the handler forgotten, made loud).",
    "Against the others (bench/meta/ws.ts, production, Bun; 4 load processes): echo of 100 connections × 16 in " +
      "flight, messages a second: Bun alone 579,669, fk 583,400, fk + Hono 337,496 (Hono's WSContext per event), " +
      "Nuxt 166,265 (Nitro's crossws, experimental, its bun preset). 1,000 connections opened: 62 / 77 / 91 / 89 ms " +
      "(fk's handshake finds the route and its middleware). Publish to 1,000, p99: 55 / 54 / 54 / 57 ms (the " +
      "receivers bound it: the same everywhere). Memory per connection: 8.8 / 8.1 / 15.0 / 10.9 KB. SolidStart 2 " +
      "(2.2.2) has no WebSockets: v1's experimental one ran on Vinxi, which v2 dropped. The chat experiment for the " +
      "typed topic (option 5) stays open, a layer on this one.",
    "To measure before deciding: messages per second and memory for 1,000 connections, raw `Bun.serve` against the " +
      "same through fk's dispatch (the WeakMap look-up and the call per event), and against Nuxt (Nitro's crossws) " +
      "and SolidStart on the same machine; a connection's open time with the folder's middleware.",
  ],
  frameworks: [
    {
      name: "Nuxt (Nitro)",
      code: `// nuxt.config.ts: nitro: { experimental: { websocket: true } }
// server/routes/_ws.ts
export default defineWebSocketHandler({
  open(peer) { peer.subscribe("chat"); },
  message(peer, message) { peer.publish("chat", message.text()); },
  close(peer) {},
});`,
      complaints: [
        "Behind an experimental flag, named differently across versions (`nitro.experimental.websocket`, then " +
          "`features.websocket`)",
        "`peer.publish` skips the sender: a chat sends its own message twice, `publish` and `send`",
        "A peer's namespace limits who a publish reaches; publishing from a normal route needs the handler's peers",
      ],
    },
    {
      name: "SolidStart",
      code: `// app.config.ts: server: { experimental: { websocket: true } },
//   a router { name: "ws", type: "http", handler: "./src/ws.ts", target: "server", base: "/ws" }
// src/ws.ts
import { eventHandler } from "vinxi/http";
export default eventHandler({
  handler() {},
  websocket: {
    async open(peer) {},
    async message(peer, msg) { peer.send(msg.text()); },
  },
});`,
      complaints: [
        "Experimental; the docs warn its config may change",
        "The socket runs in its own Vinxi router: cut off from server functions, middleware and the app's server code",
        "A router to declare in the config, apart from the routes",
      ],
    },
    {
      name: "SvelteKit",
      code: `// no WebSockets in SvelteKit: a server of one's own (adapter-node + ws),
// a custom adapter (adapter-node-ws, svelte-adapter-uws), or the
// socket server on globalThis for the routes to reach`,
      complaints: [
        "Asked for since 2021 (sveltejs/kit #1491), still open",
        "Workarounds outside the routes: no hooks, no locals, globals to share the server",
      ],
    },
    {
      name: "Next.js",
      code: `// route handlers cannot take a WebSocket: a custom server
// (http.createServer + ws on its "upgrade"), or next-ws, which
// patches Next to allow export function SOCKET(client, request, server)`,
      complaints: [
        "A custom server, which Vercel does not run and which turns off optimizations",
        "Community patches that break across versions",
      ],
    },
    {
      name: "Hono on Bun",
      code: `import { Hono } from "hono";
import { upgradeWebSocket, websocket } from "hono/bun";

const app = new Hono();
app.get("/ws", upgradeWebSocket((c) => ({
  onMessage(event, ws) { ws.send(event.data); },
})));

export default { fetch: app.fetch, websocket }; // both given to Bun.serve`,
      complaints: [
        "The `websocket` object must reach `Bun.serve` by hand: forgotten, the upgrade succeeds and no event arrives",
        "`fetch` must get the server as its second argument (an error at the upgrade otherwise)",
      ],
    },
  ],
  options: [
    {
      id: "socket-export",
      name: "A route file exports `socket`; a router file its `websocket`",
      summary: "fk's routes: a file exports `socket` (Bun's handler: open, message, close), reached by a GET with `Upgrade: " +
        "websocket` after the folder's middleware, `ws.data` with the params and locals; `publish(topic, message)` " +
        "from fk/routes for loads and server functions. A router file (Hono) gets the server as fetch's second " +
        "argument and exports its framework's `websocket`, which fk calls for the connections it opened.",
      code: `// routes/chat/[room]/socket.ts
import type { Socket } from "fk/routes";

export const socket: Socket<"/chat/[room]/socket"> = {
  open(ws) { ws.subscribe(ws.data.params.room); },
  message(ws, text) { ws.publish(ws.data.params.room, text); },
};

// anywhere on the server (a load, a server function)
import { publish } from "fk/routes";
publish("lobby", "a new room");

// routes/api/[...rest].ts: Hono, unchanged
import { app } from "../../api/app"; // uses upgradeWebSocket from hono/bun
export { websocket } from "hono/bun";
export const fetch = app.fetch;

// the browser: the platform's
const ws = new WebSocket("/chat/lobby/socket");`,
      pros: [
        "Bun's own API: nothing to learn past `Bun.serve`'s handler",
        "The same middleware, cookies and locals as any request",
        "Hono's code moves to its own server as it is",
        "0 B in the browser; nothing for an app without sockets",
      ],
      cons: [
        "Two exports to document (fk's `socket`, a router's `websocket`)",
        "A dispatch per event (to measure)",
        "Bun's types for `ws`, not a wrapper of fk's",
      ],
      cost: "Server only: the dispatch and the upgrade's route look-up (estimate: under 1 kB in dist/server.js, 0 B in " +
        "the browser)",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, routers: 5, auth: 5 },
      recommended: true,
    },
    {
      id: "router-only",
      name: "Only through a router file",
      summary: "fk passes the server to a router file's `fetch` and calls its exported `websocket`; no `socket` of fk's " +
        "own. An app wanting a socket writes a Hono (or other) route.",
      code: `// routes/ws/[...rest].ts
import { Hono } from "hono";
import { upgradeWebSocket } from "hono/bun";
export { websocket } from "hono/bun";

const app = new Hono().basePath("/ws");
app.get("/chat", upgradeWebSocket(() => ({ onMessage(e, ws) { ws.send(e.data); } })));
export const fetch = app.fetch;`,
      pros: ["The least to build: the server argument and one forwarding", "One way, Hono's, for those who use it"],
      cons: [
        "A dependency for every real-time app",
        "No params, middleware or locals of fk's: the router's own",
        "Hono's wrapper over Bun's (WSContext per event)",
      ],
      cost: "Server only, the smallest; Hono's adapter in the app",
      scores: { dx: 2, performance: 4, size: 4, effort: 5, familiar: 3, routers: 5, auth: 2 },
    },
    {
      id: "app-handler",
      name: "One handler for the whole app",
      summary: "A file (`routes/socket.ts` or `server.ts`) gives fk the app's single `websocket` and decides itself what " +
        "each connection is for: Bun's model as it is.",
      code: `// server.ts
export const websocket = {
  open(ws) { if (ws.data.room) ws.subscribe(ws.data.room); },
  message(ws, text) { ws.publish(ws.data.room, text); },
};
// and an endpoint that upgrades: server.upgrade(request, { data: { room } })`,
      pros: ["Bun's model with nothing on top", "Nothing to dispatch"],
      cons: [
        "The app routes its own connections (one switch for every socket)",
        "A Hono app and fk's sockets cannot both have one",
        "The upgrade needs the server: another argument for endpoints",
      ],
      cost: "Server only, the smallest of the three in fk",
      scores: { dx: 2, performance: 5, size: 5, effort: 4, familiar: 3, routers: 1, auth: 3 },
    },
    {
      id: "typed-topic",
      name: "A typed topic on option 1: `topic()`, its `publish` and `listen`",
      summary: "Option 1 underneath, and a topic named once with its message's type: the server publishes through it " +
        "(anywhere: a load, a server function, a socket), a component listens to it as a signal. The browser's side " +
        "opens one connection for the app's topics, reconnects, and unsubscribes when the component goes. JSON both " +
        "ways. Only an app that listens carries it.",
      code: `// lib/chat.ts: defined once, the same type on both sides
import { topic } from "fk/routes";
export const chat = topic<{ user: string; text: string }>((room: string) => \`chat:\${room}\`);

// on the server: a load, a server function, a socket
await db.save(room, msg);
chat(room).publish(msg); // a type error for another shape

// in a component: a signal, the last messages; reconnects; closed with the component
const messages = chat(p.room).listen();
<For each={messages.value}>{(m) => <p>{m.user}: {m.text}</p>}</For>`,
      pros: [
        "Typed both ways, like server functions",
        "The topic's name in one place: no typo between server and browser",
        "The message is a signal: no callback, no socket to close",
        "Option 1 stays for what does not fit (binary, a game's own protocol)",
      ],
      cons: [
        "A layer of fk's past the platform, to justify by the experiment",
        "Bytes in the browser for an app that listens (reconnect, the signal, the topic's subscription)",
        "Two ways for one job unless the docs say when each: a typed topic for app messages, a socket for a " +
          "protocol of one's own",
        "Who may listen to which topic: a check on the server (the folder's middleware, or the topic's own) to design",
      ],
      cost: "Estimate: ~0.4–0.6 kB gzip in the browser for an app that listens, 0 B otherwise; the server's option 1 " +
        "plus the topic's JSON",
      scores: { dx: 5, performance: 4, size: 4, effort: 2, familiar: 4, routers: 4, auth: 4 },
    },
    {
      id: "sse",
      name: "Server-Sent Events only",
      summary: "No WebSockets: a route's GET returns a stream as `text/event-stream`, the browser's `EventSource` reads it; " +
        "the browser writes with `fetch` or a server function. What fk can already do, written as a guide.",
      code: `// routes/feed.ts
export const GET = () =>
  new Response(new ReadableStream({ start(c) { /* c.enqueue("data: …\\n\\n") */ } }), {
    headers: { "Content-Type": "text/event-stream" },
  });

// the browser
new EventSource("/feed").onmessage = (e) => (last.value = e.data);`,
      pros: ["Nothing to build", "Plain HTTP: middleware, cookies, proxies", "Reconnects by itself"],
      cons: [
        "One way: the browser's messages are requests",
        "No pub/sub: the app keeps its streams",
        "A game or a cursor pays a request per message",
      ],
      cost: "0 B; a guide",
      scores: { dx: 3, performance: 3, size: 5, effort: 5, familiar: 4, routers: 4, auth: 5 },
    },
  ],
};
