// /docs/websockets: the WebSockets guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

export default () => <GuidePage slug="websockets" Page={WebSockets} />;

const WebSockets = () => (
  <>
    <h1>WebSockets</h1>
    <p>
      A route file that exports <code>socket</code> takes WebSocket connections at its path. <code>socket</code> is Bun's WebSocket handler
      (<code>open</code>, <code>message</code>, <code>close</code>, <code>drain</code>), and <code>ws</code> is Bun's: <code>ws.send</code>,{" "}
      <code>ws.subscribe</code>, <code>ws.publish</code>. The browser connects with the platform's <code>WebSocket</code>: nothing of fk in
      its bundle.
    </p>
    <Code title="routes/chat/[room]/socket.ts">{`
      import type { Socket } from "fk/routes";

      export const socket: Socket<"/chat/[room]/socket"> = {
        open(ws) {
          ws.subscribe(\`chat:\${ws.data.params.room}\`);
        },
        message(ws, text) {
          // to every other connection on the topic
          ws.publish(\`chat:\${ws.data.params.room}\`, \`\${ws.data.locals.user}: \${text}\`);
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
        <b>Topics, not routes.</b> <code>ws.subscribe(topic)</code> puts a connection on a topic; a message published to it reaches every
        connection on it, whichever file opened it. Topics are the server's: give them a prefix (<code>chat:</code> + the room).
      </li>
      <li>
        <b>From anywhere on the server</b> (a <code>load</code>, an endpoint, a <code>server()</code> function, a middleware),{" "}
        <code>publish(topic, message)</code> from <code>fk/routes</code> sends to the browsers on a topic. It is Bun's{" "}
        <code>server.publish</code>. A socket's <code>message</code> runs only for what a browser sends.
      </li>
      <li>
        A file can export <code>socket</code> beside <code>GET</code>, <code>POST</code>…; with <code>socket</code> only, its path asked without
        a handshake answers 426.
      </li>
    </ul>
    <h2>A chat, both sides</h2>
    <Code title="routes/chat/[room]/socket.ts">{`
      import type { Socket } from "fk/routes";

      const topic = (room: string) => \`chat:\${room}\`;

      export const socket: Socket<"/chat/[room]/socket"> = {
        open(ws) {
          ws.subscribe(topic(ws.data.params.room));
          ws.publish(topic(ws.data.params.room), JSON.stringify({ kind: "joined", user: ws.data.locals.user.name }));
        },
        message(ws, raw) {
          const text = String(raw).slice(0, 500);                       // what a browser sends: check it
          const msg = JSON.stringify({ kind: "message", user: ws.data.locals.user.name, text });
          ws.publish(topic(ws.data.params.room), msg);                  // the others
          ws.send(msg);                                                 // and the sender
        },
        close(ws) {
          ws.publish(topic(ws.data.params.room), JSON.stringify({ kind: "left", user: ws.data.locals.user.name }));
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
        publish(\`chat:\${params.room}\`, "someone is reading");
        return db.messages(params.room);
      };
    `}</Code>
    <h2 id="routers">A router's WebSockets (Hono)</h2>
    <p>
      A <a href="/docs/api-routes">router file</a> gets Bun's server as its <code>fetch</code>'s second argument, as <code>Bun.serve</code>{" "}
      gives it, and exports its WebSocket handler as <code>websocket</code>: fk sends it the events of the connections its{" "}
      <code>fetch</code> opened. Its code is the one it would have on a server of its own.
    </p>
    <Code title="routes/api/[...rest].ts">{`
      import { app } from "../../api/app"; // uses upgradeWebSocket from hono/bun
      export { websocket } from "hono/bun";

      export const fetch = app.fetch;
    `}</Code>
    <ul class="points">
      <li>
        A router that opens a WebSocket and exports no <code>websocket</code> is an error naming the export, not a connection whose events go
        nowhere.
      </li>
      <li>
        <b>What it costs:</b> nothing in the browser; on the server, one look-up per event: an echo at 100 connections runs at the speed of{" "}
        <code>Bun.serve</code> alone (about 150,000 messages a second on both). A server without a socket has no WebSocket handler.
      </li>
    </ul>
  </>
);
