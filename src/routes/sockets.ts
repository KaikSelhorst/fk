// WebSockets: a socket file's connections, and publish() to them.
import type { Pattern, RouteMap } from "../router";
import { localsOf, NONE } from "./answers";
import { fileName, find, keyOf, known, pathKey } from "./paths";
import { platformNow } from "./request";
import type { Platform, RouteEntry, RouteModule, Socket, SocketSend } from "./types";

/** The keys of the files with a socket (any string without fk's types). */
type SocketKey = keyof RouteMap extends never
  ? string
  : { [K in keyof RouteMap]: RouteMap[K] extends { module: { socket: object } } ? K : never }[keyof RouteMap] & string;

/**
 * A socket's room, checked against the app's socket files (fk's types): a
 * path one of them matches ("/chat/lobby/socket", `/chat/${room}/socket`),
 * or a string built at runtime; a key ("/chat/[room]/socket") or a path no
 * socket has is an error.
 */
export type SocketPath<P extends string> = string extends P ? P : P extends `${string}[${string}]${string}` ? never : P extends Pattern<SocketKey> ? P : Pattern<SocketKey>;

const DONE = Promise.resolve();

/**
 * Sends a message to every connection on `topic` in the room at `path` (a
 * socket's path, as the browser opened it), from a load, an endpoint, a
 * server function or a middleware. The browsers get it, not the socket's
 * `message`. Delivered whether or not it is awaited.
 */
export function publish<P extends string>(path: SocketPath<P>, topic: string, message: SocketSend): Promise<void> {
  if (platformNow?.publish === undefined)
    throw new Error(
      `fk/routes: publish("${path}", "${topic}") with no server: fk expected the server it serves the app with (fk dev, or fk build's server), and found none started. publish() runs on the server once it serves: in a load, an endpoint, a server function or a socket, not while modules load nor in a script of its own.`,
    );
  if (process.env.NODE_ENV !== "production" && known !== undefined) {
    const found = find(known, path);
    if (found === null || !(found.e.mod as RouteModule).socket)
      throw new Error(`fk/routes: publish("${path}", …): fk expected a socket's path (a file exporting socket matches it, as /chat/lobby/socket matches routes/chat/[room]/socket.ts) and found ${found === null ? "no route" : fileName(found.e)} there.`);
  }
  const sent = platformNow.publish!(roomOf(path), topic, message);
  if (sent === undefined) return DONE;
  // (delivered whether awaited or not: the request is kept alive for it, as for after())
  platformNow.waitUntil?.(sent);
  return sent;
}

const roomOf = pathKey;

/**
 * Whether `value` is plain data (what a connection keeps across platforms:
 * objects, arrays, strings, numbers, booleans, null, undefined), and its size as JSON.
 */
function plainSize(value: unknown): number {
  const seen = new Set<object>();
  const check = (v: unknown): boolean => {
    if (v == null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") return true;
    if (typeof v !== "object" || seen.has(v)) return false;
    seen.add(v);
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null && !Array.isArray(v)) return false;
    // (one inside itself is refused, one met twice is not)
    return Object.values(v).every(check) && seen.delete(v);
  };
  return check(value) ? JSON.stringify(value).length : -1;
}

/**
 * WebSocket handshakes, for an app with a socket (the CLI's server passes
 * them to endpointResponse; an app without carries none of this).
 */
export const handshakes = {
  /** A socket's: opened after the middleware (its answer instead: a redirect, a 401). */
  async socket(e: RouteEntry, params: Record<string, string>, mws: RouteEntry[], href: string, path: string, request: Request, m: RouteModule, platform?: Platform): Promise<Response> {
    let locals = NONE;
    if (mws.length > 0)
      try {
        locals = await localsOf(mws, params, new URL(href), request);
      } catch (err) {
        if (err instanceof Response) return err;
        throw err;
      }
    const data = { params, locals };
    // what a Durable Object keeps with a connection (2 kB, its topics too): plain data, 1.5 kB; checked here too, so a socket that works in fk dev works there
    if (process.env.NODE_ENV !== "production") {
      const size = plainSize(data);
      if (size < 0 || size > SOCKET_DATA)
        throw new Error(
          `${fileName(e)}: a connection keeps its params and its middleware's locals (ws.data), and fk expected plain data under 1.5 kB (objects, arrays, strings, numbers): found ${size < 0 ? "a value that is not (a class instance, a function, a Date, a Map…)" : `${size} bytes`}. Keep an id in locals and read the rest where it is needed.`,
        );
    }
    const room = roomOf(path);
    // the platform answers the handshake (Bun itself; a Worker with its room's 101)
    return platform?.upgrade?.(request, room, data, m.socket!, keyOf(e)) ?? new Response("expected a WebSocket handshake", { status: 400 });
  },
};

/** What a connection's data may weigh, as JSON (a Durable Object keeps 2 kB with it, its topics' names too). */
const SOCKET_DATA = 1536;

/** The socket of the route file with this key ("/chat/[room]/socket"): a platform's, for a connection woken up (a Durable Object). */
export function socketOf(routes: RouteEntry[], key: string): Socket<any> | undefined {
  for (const e of routes) if (e.kind === "endpoint" && keyOf(e) === key) return (e.mod as RouteModule).socket;
  return undefined;
}
