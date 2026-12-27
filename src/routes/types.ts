// The types of a route: what its file exports, what each part of it gets,
// what the middleware above it returned.
import type { Json } from "../api";
import type { AnyComponent } from "../dom";
import type { Disk } from "./form-body";
import type { Params, ParamsOf, Register, RouteKey, RouteMap } from "../router";
import type { SessionStore } from "./sessions";

/**
 * What `load` gets. `LoadArgs<"/posts/[slug]">`, the file's own key (its
 * path in routes/), types its parameters (`params.slug: string`): with fk's
 * types, a key that is no file is an error.
 */
export interface LoadArgs<K extends RouteKey = never> {
  params: ParamsOf<K>;
  url: URL;
  /** the request (on the server; a data request when navigating) */
  request: Request;
  /** what the middleware of the folders above this file returned (see MiddlewareArgs), typed by them */
  locals: LocalsOf<K>;
  /**
   * The data of a layout above this route, by its file's key
   * (`await parent("/posts/layout")`), typed by its load: that load runs once
   * per request, shared with the layout itself. A Response it gives (a
   * redirect) is thrown here too. Called late, the two loads run side by side.
   */
  parent<P extends RouteKey<"layout">>(key: P): Promise<LoadedOf<P>>;
}

/**
 * A page's or a layout's props: `PageProps<typeof load>` (its data and its
 * parameters from its load), or `PageProps<"/posts/[slug]">` for one
 * without a load. A Response the load returns (a redirect) is not data.
 */
export interface PageProps<L extends ((args: never) => unknown) | RouteKey = () => undefined> {
  /** as it reaches the browser: JSON (a Date a string, see Json) */
  data: L extends (args: never) => infer D ? Wired<Exclude<Awaited<D>, Response>> : undefined;
  params: L extends string ? ParamsOf<L> : L extends (args: { params: infer P }) => unknown ? (unknown extends P ? Params : P) : Params;
  children?: any;
}

/**
 * The data a route file's `load` gives, by its key (`DataOf<"/posts/layout">`),
 * as the browser gets it (JSON: a Date is a string); undefined without a
 * load. A Response it returns (a redirect) is not data.
 */
export type DataOf<K extends RouteKey> = Wired<LoadedOf<K>>;

/** What a route file's `load` returns, on the server (not yet sent: a Date is a Date); what `parent()` gives. */
type LoadedOf<K extends RouteKey> = RouteMap[K & keyof RouteMap] extends { module: { load: (...args: never[]) => infer D } }
  ? Exclude<Awaited<D>, Response>
  : undefined;

/** A value as it crosses the network (JSON, see Json); `unknown` and `any` as they are. */
export type Wired<T> = unknown extends T ? T : Json<T>;

/** What middleware passes on: the fields each returned, merged (the inner one wins). */
export type Locals = Record<string, unknown>;

/**
 * What a folder's `middleware.ts` gets (`MiddlewareArgs<"/admin/middleware">`):
 * the request, its route's parameters, and what the middleware of the
 * folders above returned (`locals`). It runs before every request under its
 * folder; a Response it throws or returns is the answer (a redirect, a 401),
 * and an object it returns is in the `locals` of everything under it.
 */
export interface MiddlewareArgs<K extends RouteKey<"middleware"> = never> {
  params: ParamsOf<K>;
  url: URL;
  request: Request;
  locals: LocalsOf<K>;
  /**
   * Runs `fn` on the way out, with the request's answer: set a cookie or a
   * header on it, time it, or return another Response to replace it. Given
   * the error too when the route threw (the response a 500 then; the error
   * goes on unless `fn` returns a Response). The innermost middleware's
   * first; a streamed page's before its body is sent.
   */
  onResponse(fn: OnResponse): void;
}

/** What `onResponse` runs: the answer (its headers can be changed), and the error the route threw, if any. */
export type OnResponse = (response: Response, error?: unknown) => Response | void | Promise<Response | void>;

/** What a middleware file returns, as locals (nothing for a Response or no value). */
type LocalsFrom<M> = RouteMap[M & keyof RouteMap] extends { module: { default: (...args: never[]) => infer R } }
  ? Exclude<Awaited<R>, Response | void | undefined | null>
  : never;

type Merged<L> = L extends readonly [infer H, ...infer T] ? ([LocalsFrom<H>] extends [never] ? {} : LocalsFrom<H>) & Merged<T> : {};

/**
 * The locals of a route file, by its key (`LocalsOf<"/admin/users">`): what
 * the middleware of the folders above it return, merged; `{}` with none.
 */
export type LocalsOf<K extends string> = [K] extends [never]
  ? Locals
  : string extends K
    ? Locals
    : RouteMap[K & keyof RouteMap] extends { middleware: infer L } ? { [P in keyof Merged<L>]: Merged<L>[P] } : {};

/** What an endpoint's handler gets: what `load` gets but parent (an endpoint has no layout) (`HandlerArgs<"/api/posts/[slug]">`). */
export type HandlerArgs<K extends RouteKey = never> = Omit<LoadArgs<K>, "parent">;

/** A Response whose JSON body is `T` and status `S`, for the caller's types (see error and fk/api). */
export interface TypedResponse<T, S extends number> extends Response {
  readonly status: S;
  json(): Promise<T>;
}

/**
 * What an `error.tsx` gets: the status of what failed and its body, what
 * `error(body, status)` was given (`ErrorProps<{ message: string }>` types
 * it); `undefined` for an unknown path (404) or an Error thrown (500: its
 * message stays in the server's log).
 */
export interface ErrorProps<B = unknown> {
  status: number;
  body: B | undefined;
}

/**
 * An endpoint's handler: a Response, or data sent as JSON (`undefined`: 204
 * No Content).
 */
export type Handler = { bivariance(args: HandlerArgs): unknown }["bivariance"];

/** A route module: a page's or a layout's component and, maybe, its `load`; an endpoint's handlers; a middleware's function; an error page's component. */
export interface RouteModule {
  /** a page's, a layout's or an error page's component; a middleware's function */
  default?: AnyComponent;
  // a method's parameter is bivariant: a load typed by its key's params fits
  load?(args: LoadArgs): unknown;
  GET?: Handler;
  POST?: Handler;
  PUT?: Handler;
  PATCH?: Handler;
  DELETE?: Handler;
  HEAD?: Handler;
  OPTIONS?: Handler;
  /** a router's handler (Hono's `app.fetch`…): every request under the file's path, unchanged (its WebSockets: a socket file of their own) */
  fetch?: (request: Request) => Response | Promise<Response>;
  /** a WebSocket's events, for a connection to the file's path (see Socket) */
  socket?: Socket<any>;
  /** sites (origins) whose writes this endpoint (or router) accepts besides its own; `"*"`: any */
  origins?: readonly string[] | "*";
}

/** A route file, as the CLI writes the manifest (see src/build/routes-scan.ts). */
export interface RouteEntry {
  id: string;
  kind: "page" | "layout" | "endpoint" | "middleware" | "error";
  /** its folder's segments, as patterns ("posts", "[slug]") */
  dir: string[];
  /** a page's own segment ("" for index, "[slug]", "[...rest]") */
  seg: string;
  /** whether it exports load */
  load: boolean;
  /** a page left out of pages() (a sitemap): its own JSX asks not to be indexed, or its load only redirects (read from its code, see src/build/routes-scan.ts) */
  noindex?: boolean;
  /** in the browser's manifest: a page without a load, under a middleware. A navigation to it asks the server all the same, for the middleware's answer (see src/build/routes-scan.ts) */
  guarded?: boolean;
  /** the module (the server imports them all), or its import (the browser loads it when needed) */
  mod: RouteModule | (() => Promise<RouteModule>);
}

/** A route's failure as its error page shows it (sent to the browser with the page, see Fallible). */
export interface RouteFailure extends ErrorProps {
  /** the error page's id */
  at: string;
}

/** What a socket's connection carries, `ws.data`: its path's params and the locals of the middleware above it. */
export interface SocketData<K extends RouteKey = never> {
  params: ParamsOf<K>;
  locals: LocalsOf<K>;
}

/** A message as a browser sends it: text, or bytes. */
export type SocketMessage = string | ArrayBuffer;

/** What a connection sends: text or bytes. */
export type SocketSend = string | ArrayBuffer | Uint8Array<ArrayBuffer>;

/**
 * One connection, as a socket's events get it. Its topics are its room's:
 * the room is the path the browser opened (`/chat/lobby/socket`), so
 * `subscribe("chat")` in one room never hears another's "chat".
 */
export interface SocketPeer<K extends RouteKey = never> {
  /** Its path's params and its middleware's locals: plain data (it is kept with the connection, 2 kB at most). */
  readonly data: SocketData<K>;
  /** To this connection. */
  send(message: SocketSend): void;
  /** Puts it on one of its room's topics. */
  subscribe(topic: string): void;
  unsubscribe(topic: string): void;
  /** To every other connection on one of its room's topics (not this one: `send` for it). */
  publish(topic: string, message: SocketSend): void;
  close(code?: number, reason?: string): void;
}

/**
 * A route file's `socket`, for the connections a browser opens to the file's
 * path (`new WebSocket("/chat/lobby/socket")`), after the folder's
 * middleware. `Socket<"/chat/[room]/socket">`, the file's key, types
 * `ws.data.params` and `ws.data.locals`. The same on every platform fk
 * builds for.
 */
export interface Socket<K extends RouteKey = never> {
  open?(ws: SocketPeer<K>): unknown;
  message?(ws: SocketPeer<K>, message: SocketMessage): unknown;
  close?(ws: SocketPeer<K>, code: number, reason: string): unknown;
  /** The largest message a browser may send, in bytes (1 MB by default): a larger one closes its connection (1009). */
  maxSize?: number;
  /**
   * How much may wait for a browser that reads slower than it is sent to, in
   * bytes (1 MB by default): past it, its connection is closed, so readers
   * that stopped do not fill the server's memory. The app's largest applies to
   * all its sockets. On Cloudflare, the platform's own limit.
   */
  maxQueue?: number;
}

/**
 * What the server an app runs on gives fk/routes (src/platform/: Bun's
 * server, a Cloudflare Worker), which knows no platform itself: its sockets
 * (an app with one), and a disk for large uploads (none: in memory).
 */
export interface Platform {
  /**
   * Opens the connection the request asks for, in `room`, its events to
   * `socket` (the file's key: `key`): the answer to send (Bun: an empty
   * one, its server answers; Workers: the room's 101), or null: not a handshake.
   */
  upgrade?(request: Request, room: string, data: SocketData<any>, socket: Socket<any>, key: string): Response | Promise<Response> | null;
  /** To every connection on `topic` in `room`. */
  publish?(room: string, topic: string, message: SocketSend): void | Promise<void>;
  /** A request's temporary files, for an upload past 1 MB. */
  disk?: () => Disk;
  /** Keeps work running past the response (after()): Workers' and Vercel's waitUntil; Bun's process, which waits for it on SIGTERM. */
  waitUntil?(work: Promise<unknown>): void;
  /** The platform's bindings by name (Cloudflare's env: a D1, a KV namespace), for d1Store() and kvStore(). */
  env?: Record<string, unknown>;
  /** Sessions kept by the platform itself (Cloudflare: a Durable Object per session), for objectStore(). */
  sessions?: SessionStore;
  /** The largest body the platform itself takes, for a 413's message ("Bun's 128 MB" without one). */
  maxBody?: string;
}

/** The folders with a middleware, by their path ("/", "/admin"): each one's middleware and those above it. */
type FolderMap = Register extends { folders: infer F } ? F : {};

/** A folder of routes/ whose locals `locals()` can name: "/" or one with a middleware (with fk's types). */
export type FolderKey = [keyof FolderMap] extends [never] ? string : keyof FolderMap & string;

/** The locals of the server functions in a folder: what its middleware and those above it return. */
export type FolderLocals<F extends string> = string extends F
  ? Locals
  : [keyof FolderMap] extends [never]
    ? Locals
  : FolderMap[F & keyof FolderMap] extends { middleware: infer L } ? { [P in keyof Merged<L>]: Merged<L>[P] } : {};
