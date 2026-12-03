// The Lab's study of "where a socket's connections meet": /lab/socket-rooms (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "socket-rooms",
  title: "Where a socket's connections meet",
  question:
    "On Cloudflare Workers a connection lives in a Durable Object: which object does each connection join, and what does that make of subscribe and publish, so they behave the same on Bun?",
  status: "decided",
  chosen: "room-per-path",
  criteria: [
    { key: "same", label: "Same everywhere", hint: "a topic reaches the same connections on Bun and on Workers" },
    { key: "scale", label: "Scale", hint: "how far one app grows before one object is the limit" },
  ],
  notes: [
    "Follows sockets-anywhere (fk's own types, Bun's shape). There a topic is the server's: any connection, any path, any " +
      "load can publish to it. A Durable Object is one thread in one place: whatever is in one object is fast and " +
      "consistent; reaching another object is a request (a hop, about a millisecond inside a region, more across).",
    "A socket file's path usually is its room already: `routes/chat/[room]/socket.ts` names the room in the URL. One object " +
      "per path (`idFromName(\"/chat/lobby/socket\")`) keeps a room's subscribe and publish inside one object, with no hop.",
    "One object's limits (Cloudflare's soft numbers, to verify): about a thousand requests a second, and the connections a " +
      "hibernating object holds (tens of thousands). A room that big is rare; an app that big in one object is not.",
    "Bun has to behave the same: if topics are scoped to their path on Workers, they are scoped to it on Bun too " +
      "(today Bun's topics are the whole server's). No users yet: the change costs nothing to apps.",
    "Chosen by the user, 2026-12-03 (\"we refine it over time\"): the path is the room.",
  ],
  frameworks: [
    {
      name: "PartyKit / partyserver",
      code: `// a room is an object, its name the URL's last part
export class Chat extends Server {
  onMessage(conn, message) { this.broadcast(message); } // the room's connections
}
// from elsewhere: the room by its name
await getServerByName(env.Chat, "lobby").fetch(request);`,
      complaints: ["Cloudflare only", "A room per class and binding, named apart from the route"],
    },
    {
      name: "crossws (Cloudflare Durable)",
      code: `// one object for every connection by default
peer.subscribe("chat"); peer.publish("chat", text);
// several objects: a publish reaches its own object's peers only, unless a sync adapter relays`,
      complaints: ["The same publish reaches everyone on one object and fewer on several: the deploy changes what code does"],
    },
    {
      name: "Socket.IO",
      code: `io.on("connection", (socket) => {
  socket.join("lobby");
  io.to("lobby").emit("chat", text); // across servers: an adapter (Redis)
});`,
      complaints: ["Rooms across servers need an adapter and a Redis"],
    },
  ],
  options: [
    {
      id: "room-per-path",
      name: "The path is the room",
      summary:
        "Each socket path (with its params) is one Durable Object on Workers, one group on Bun. Topics are the room's: " +
        "`ws.subscribe(\"chat\")` and `ws.publish(\"chat\", …)` reach that path's connections only, everywhere. From a load " +
        "or a server function, `publish` names the room by its path, typed and checked as links are.",
      code: `// routes/chat/[room]/socket.ts
export const socket: Socket<"/chat/[room]/socket"> = {
  open(ws) { ws.subscribe("chat"); },
  message(ws, text) { ws.publish("chat", text); },
};
// a server function: the room's path, typed (a wrong one is a type error)
publish("/chat/lobby/socket", "chat", "announced");`,
      pros: [
        "A room's messages never leave its object: no hop, no relay",
        "Scales by rooms: each one apart, as many as there are",
        "The same on Bun and Workers, and the address is the URL the browser opened",
        "Topic names shorter (no room in them)",
      ],
      cons: [
        "A connection cannot hear another path's topics (a lobby list watching every room needs its own socket)",
        "`publish` from outside gains an argument (the path)",
        "One room past an object's limits (a live event's chat) needs splitting by the app",
      ],
      cost: "topics scoped per path on Bun (a prefix); the object fk writes is one class, addressed by path",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 4, same: 5, scale: 4 },
      recommended: true,
    },
    {
      id: "topic-objects",
      name: "Global topics, relayed",
      summary:
        "Topics stay the whole app's. A connection lives in its path's object; subscribing registers it in the topic's " +
        "object, which forwards each publish to every object with a subscriber.",
      code: `ws.subscribe("chat:" + ws.data.params.room); // as today
publish("chat:lobby", "announced");`,
      pros: ["Today's API unchanged", "Any connection can hear any topic"],
      cons: [
        "Every publish is two hops on Workers, none on Bun: the same code, another speed",
        "Two kinds of objects to write, keep in step and recover after hibernation (who subscribed where)",
      ],
      cost: "a relay between objects, its bookkeeping and its failure cases",
      scores: { dx: 5, performance: 3, size: 4, effort: 1, familiar: 5, same: 4, scale: 4 },
    },
    {
      id: "one-object",
      name: "One object for the whole app",
      summary: "Every connection on Workers joins one Durable Object; topics stay global, as on Bun.",
      code: `ws.subscribe("chat:" + ws.data.params.room); // as today, every connection in one object`,
      pros: ["Today's API unchanged, the same behavior", "The least to build"],
      cons: [
        "Every message of every room through one thread in one place: the app's ceiling is one object's",
        "Readers far from that place wait for it (one region for the world)",
      ],
      cost: "one object, no addressing",
      scores: { dx: 5, performance: 3, size: 5, effort: 5, familiar: 5, same: 5, scale: 1 },
    },
    {
      id: "explicit-rooms",
      name: "Rooms named in code (Socket.IO)",
      summary: "`ws.join(\"lobby\")` picks the object at connection time; topics live in a room.",
      code: `open(ws) { ws.join(ws.data.params.room); },
message(ws, text) { ws.room.publish(text); },`,
      pros: ["A room apart from the URL", "Familiar to Socket.IO users"],
      cons: [
        "A connection is accepted by one object: joining another after open means moving it (Workers cannot)",
        "A second idea (rooms) next to the path that already names it",
      ],
      cost: "room addressing plus the same object",
      scores: { dx: 3, performance: 5, size: 5, effort: 3, familiar: 4, same: 4, scale: 4 },
    },
  ],
};
