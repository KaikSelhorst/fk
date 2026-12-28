// WebSockets: a socket file's connections, and publish() to them.
import { type Params, type ParamsOf, parse, type RouteMap, SPLAT, SPLAT_EXT, STATIC } from "../router";
import { localsOf, NONE } from "./answers";
import { fileName, find, keyOf, known, pathKey } from "./paths";
import { platformNow } from "./request";
import type { Platform, RouteEntry, RouteModule, Socket, SocketSend } from "./types";

/** The keys of the files with a socket ("/chat/[room]/socket"; any string without fk's types). */
export type SocketKey = keyof RouteMap extends never
  ? string
  : { [K in keyof RouteMap]: RouteMap[K] extends { module: { socket: object } } ? K : never }[keyof RouteMap] & string;

/** What publish() takes after a key: its `params`, when it has any, then the topic and the message. */
type Publish<K extends string> =
  // (without fk's types, any: asked of SocketKey, as TypeScript does not refuse a key without its params when asked of K)
  string extends SocketKey
    ? [topic: string, message: SocketSend] | [options: { params: Params }, topic: string, message: SocketSend]
    : {} extends ParamsOf<K>
      ? [topic: string, message: SocketSend]
      : [options: { params: ParamsOf<K> }, topic: string, message: SocketSend];

const DONE = Promise.resolve();

/**
 * Sends a message to every connection on `topic` in a socket's room, from a
 * load, an endpoint, a server function or a middleware:
 * `publish("/chat/[room]/socket", { params: { room } }, "chat", "hello")`,
 * the socket file's key and its parameters, as href() takes a page's
 * (`publish("/live/socket", "all", "hello")` without any). The browsers get
 * it, not the socket's `message`. Delivered whether or not it is awaited.
 */
export function publish<K extends SocketKey>(key: K, ...args: Publish<K>): Promise<void> {
  const [options, topic, message] = (args.length === 3 ? args : [undefined, ...args]) as [{ params: Params } | undefined, string, SocketSend];
  if (platformNow?.publish === undefined)
    throw new Error(
      `fk/routes: publish("${key}", …) with no server: fk expected the server it serves the app with (fk dev, or fk build's server), and found none started. publish() runs on the server once it serves: in a load, an endpoint, a server function or a socket, not while modules load nor in a script of its own.`,
    );
  // (on a built server too: an app may be deployed with no type check, and a path read as a key is another room, #530)
  if (known !== undefined && !socketKeys(known).has(key)) {
    const found = find(known, key);
    throw new Error(
      `fk/routes: publish("${key}", …): fk expected the key of a file that exports socket, its parameters apart (publish("/chat/[room]/socket", { params: { room } }, topic, message) for routes/chat/[room]/socket.ts), and found ${found === null ? "no route" : `a path of ${fileName(found.e)}`}.`,
    );
  }
  const sent = platformNow.publish!(roomAt(key, options?.params), topic, message);
  if (sent === undefined) return DONE;
  // (delivered whether awaited or not: the request is kept alive for it, as for after())
  platformNow.waitUntil?.(sent);
  return sent;
}

/** The keys of the routes with a socket, once per manifest: a server publishes often. */
function socketKeys(routes: RouteEntry[]): Set<string> {
  let keys = keysOf.get(routes);
  if (keys === undefined) keysOf.set(routes, (keys = new Set(routes.flatMap((e) => (e.kind === "endpoint" && (e.mod as RouteModule).socket !== undefined ? [keyOf(e)] : [])))));
  return keys;
}
const keysOf = /* @__PURE__ */ new WeakMap<RouteEntry[], Set<string>>();

/** A connection's room: the path it was opened at, in one form. */
const roomOf = pathKey;

/**
 * The room of a socket's key and parameters: the one whose connections have these (see roomOf). Never read as a
 * path: a value from a request is decoded, and "board/" or "%62oard" read as a path again is the room "board",
 * which a middleware refused by that name (#520). A value no connection has is an error.
 */
function roomAt(key: string, params: Params = {}): string {
  const bad = (name: string, v: unknown): never => {
    throw new Error(`fk/routes: publish("${key}", …): fk expected the parameter ${name} as a connection's path has it (a string, with no empty part), and found ${v === undefined ? "none" : JSON.stringify(v)}`);
  };
  // (a path with a parameter in it, before the server knows its routes: parse() drops an empty part)
  if (!/^(?:\/|(?:\/[^/]+)+)$/.test(key)) throw new Error(`fk/routes: publish("${key}", …): fk expected the key of a file that exports socket ("/chat/[room]/socket"), and found one with an empty part`);
  let room = "";
  for (const s of parse(key)) {
    const v = s.kind === STATIC ? s.name : params[s.name];
    const rest = s.kind === SPLAT || s.kind === SPLAT_EXT;
    // (a rest may match nothing)
    if (rest && v === "" && s.ext === "") continue;
    const parts = typeof v !== "string" ? bad(s.name, v) : rest ? v.split("/") : [v];
    if (parts.includes("")) bad(s.name, v);
    room += "/" + parts.map(encodeURIComponent).join("/") + encodeURIComponent(s.ext);
  }
  return room || "/";
}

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
