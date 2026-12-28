// /docs/websockets: the WebSockets guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "WebSockets in fk: a route that exports socket takes connections at its path, with rooms, subscribe and publish.";

export default () => <GuidePage slug="websockets" description={description} Page={WebSockets} />;

const WebSockets = () => (
  <>
    <h1>WebSockets</h1>
    <p>
      A route file that exports <code>socket</code> takes WebSocket connections at its path: <code>open</code>, <code>message</code> and{" "}
      <code>close</code>, each with the connection, <code>ws</code> (<code>ws.send</code>, <code>ws.subscribe</code>,{" "}
      <code>ws.publish</code>). The browser connects with the platform's <code>WebSocket</code>: nothing of fk in its bundle.
    </p>
    <Code title="routes/chat/[room]/socket.ts">{`
      import type { Socket } from "fk/routes";

      export const socket: Socket<"/chat/[room]/socket"> = {
        open(ws) {
          ws.subscribe("chat");
        },
        message(ws, text) {
          // to every other connection on the room's "chat"
          ws.publish("chat", \`\${ws.data.locals.user}: \${String(text).slice(0, 500)}\`);
        },
      };
    `}</Code>
    <Code title="the browser">{`
      const ws = new WebSocket("/chat/lobby/socket");
      ws.onmessage = (e) => (last.value = e.data);
      ws.send("hello");
    `}</Code>
    <ul class="points">
      <li>
        <b>The handshake is a request like the others:</b> the folder's <a href="/docs/middleware">middleware</a> runs first (its cookies, a
        redirect or a 401 refuses the connection), and <code>ws.data</code> has the path's <code>params</code> and the middleware's{" "}
        <code>locals</code>, typed by the file's key. One from another site's page gets 403 before it, as a write does: the file's{" "}
        <code>origins</code> let others in.
      </li>
      <li>
        <b>The path is the room.</b> A connection's topics are its path's: <code>ws.subscribe("chat")</code> in{" "}
        <code>/chat/lobby/socket</code> never hears the "chat" of <code>/chat/other/socket</code>. No prefix to build, and on Cloudflare
        one Durable Object holds a room, its messages never leaving it.
      </li>
      <li>
        <b>From anywhere on the server</b> (a <code>load</code>, an endpoint, a <code>server()</code> function, a middleware),{" "}
        <code>publish(key, {"{ params }"}, topic, message)</code> from <code>fk/routes</code> sends to the browsers on a room's topic: the
        socket file's key and its parameters, both checked against the app's files, as <code>href()</code> takes a page's. A key without
        parameters goes alone: <code>publish("/live/socket", topic, message)</code>. A socket's <code>message</code> runs only for what a browser sends.
      </li>
      <li>
        A file can export <code>socket</code> beside <code>GET</code>, <code>POST</code>…; with <code>socket</code> only, its path asked without
        a handshake answers 426.
      </li>
    </ul>
    <h2>A chat, both sides</h2>
    <Code title="routes/chat/[room]/socket.ts">{`
      import type { Socket } from "fk/routes";

      export const socket: Socket<"/chat/[room]/socket"> = {
        open(ws) {
          ws.subscribe("chat");
          ws.publish("chat", JSON.stringify({ kind: "joined", user: ws.data.locals.user.name }));
        },
        message(ws, raw) {
          const text = String(raw).slice(0, 500);                       // what a browser sends: check it
          const msg = JSON.stringify({ kind: "message", user: ws.data.locals.user.name, text });
          ws.publish("chat", msg);                                      // the others
          ws.send(msg);                                                 // and the sender
        },
        close(ws) {
          ws.publish("chat", JSON.stringify({ kind: "left", user: ws.data.locals.user.name }));
        },
      };
    `}</Code>
    <Code title="routes/chat/[room]/index.tsx">{`
      import { onCleanup, onMount, signal } from "fk";
      import { params } from "fk/router";

      type Line = { kind: "joined" | "left" | "message"; user: string; text?: string };

      export default () => {
        const room = params<"/chat/[room]">();
        const lines = signal<Line[]>([]);
        const draft = signal("");
        let ws: WebSocket | undefined;
        onMount(() => {
          ws = new WebSocket(\`/chat/\${room.value.room}/socket\`);     // the page's own origin, ws: or wss:
          ws.onmessage = (e) => (lines.value = [...lines.value, JSON.parse(e.data)]);
          onCleanup(() => ws?.close());                                  // the page left: the connection closed
        });
        return (
          <>
            <ul>{lines.value.map((l) => <li>{l.kind === "message" ? \`\${l.user}: \${l.text}\` : \`\${l.user} \${l.kind}\`}</li>)}</ul>
            <form onSubmit={(e) => { e.preventDefault(); ws?.send(draft.value); draft.value = ""; }}>
              <input value={draft.value} onInput={(e) => (draft.value = e.currentTarget.value)} />
            </form>
          </>
        );
      };
    `}</Code>
    <h2>From the rest of the server</h2>
    <Code title="routes/chat/[room]/index.tsx">{`
      import { publish, type LoadArgs } from "fk/routes";

      export const load = async ({ params }: LoadArgs<"/chat/[room]">) => {
        publish("/chat/[room]/socket", { params }, "chat", "someone is reading"); // delivered, awaited or not
        return db.messages(params.room);
      };
    `}</Code>
    <h2 id="data">What a connection keeps</h2>
    <p>
      <code>ws.data</code> stays with the connection as long as it is open. On Cloudflare a Durable Object keeps it through its sleep, and
      only plain data fits there, 2 kB with its topics' names: so everywhere, fk dev refuses a handshake whose <code>params</code> and{" "}
      <code>locals</code> are not plain data (objects, arrays, strings, numbers) under 1.5 kB, and says so. Keep an id in the middleware's <code>locals</code>, and read the
      rest when a message needs it.
    </p>
    <Code title="routes/chat/middleware.ts">{`
      export default async ({ request }: MiddlewareArgs) => {
        const user = await users.fromCookie(request);
        if (user === null) throw new Response("sign in first", { status: 401 });
        return { user: { id: user.id, name: user.name } };   // not the database's row object
      };
    `}</Code>
    <ul class="points">
      <li>
        A message is a <code>string</code>, or an <code>ArrayBuffer</code> for bytes, on every platform.
      </li>
      <li>
        Variables at a socket file's top (<code>const online = new Map()</code>) are one per server on Bun, and one per room on Cloudflare,
        lost when the room sleeps: keep what must last in a database.
      </li>
      <li>
        <b>A message has a limit:</b> 1 MB, or the file's <code>maxSize</code> (bytes). A larger one closes its connection (code 1009), its{" "}
        <code>message</code> not run.
      </li>
      <li>
        <b>A browser that stops reading is closed</b> once more than 1 MB waits for it, or the file's <code>maxQueue</code> (the app's
        largest, for all its sockets): what waits is in the server's memory, once per connection. It counts for one that reads too, when a
        socket sends it many MB at once: give it a larger <code>maxQueue</code>, or send as it answers. On Cloudflare, the platform's limit
        applies.
      </li>
      <li>
        A router file (Hono) answers HTTP; its WebSockets go in a socket file beside it. A router that exports its own{" "}
        <code>websocket</code> is told so by fk dev and fk build.
      </li>
      <li>
        <b>What it costs:</b> nothing in the browser; on the server, one look-up per event: an echo at 100 connections runs at the speed of{" "}
        <code>Bun.serve</code> alone. A server without a socket has no WebSocket code.
      </li>
    </ul>
  </>
);
