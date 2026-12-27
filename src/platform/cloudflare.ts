/**
 * The Worker `fk build --target cloudflare` writes (dist/worker.js): the
 * app's handler behind Workers' fetch, the build's files served by
 * Cloudflare from dist/assets (its compression, its ETags), the static pages
 * prerender() wrote fetched from there through the ASSETS binding after their
 * middleware, and two Durable Object classes: a socket's room (one per path)
 * and a session (objectStore()).
 *
 * The build's entry imports it; `cloudflare:workers` stays an import the
 * platform resolves.
 */
// (Cloudflare's module, resolved by the platform: its types are typed here by what fk uses, not
// declared globally, so an app's own @cloudflare/workers-types meets no second declaration)
// @ts-ignore
import * as workers from "cloudflare:workers";
import type { Platform, RouteEntry, SessionStore, SocketData, SocketPeer, SocketSend } from "../routes";
import { socketOf } from "../routes";
import { pastSize, socketLimits, TOO_BIG } from "../routes/socket-limits";
import { fresh } from "./fresh";

/** A WebSocket in a Durable Object: what it keeps through a sleep. */
interface CfSocket extends WebSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
/** A Durable Object's state, as fk uses it. */
interface ObjectState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(): CfSocket[];
  getTags(ws: WebSocket): string[];
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(at: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
}
const { DurableObject, env, waitUntil } = workers as unknown as {
  DurableObject: new (ctx: ObjectState, env: unknown) => { ctx: ObjectState };
  env: unknown;
  waitUntil(work: Promise<unknown>): void;
};
/** Workers' pair of sockets: the browser's end, and the server's. */
declare const WebSocketPair: new () => { 0: WebSocket; 1: CfSocket };

type Handler = (request: Request, platform?: Platform) => Response | Promise<Response>;

/** Cloudflare's bindings, as fk uses them (the app's own: `import { env } from "cloudflare:workers"`). */
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  FK_ROOMS: Namespace<FkRoom>;
  FK_SESSIONS: Namespace<FkSession>;
}
interface Namespace<T> {
  idFromName(name: string): unknown;
  get(id: unknown): T & { fetch(request: Request): Promise<Response> };
}
const bound = env as unknown as Env;

/** The static pages' manifest the build wrote (prerender()). */
interface Manifest {
  pages: Record<string, string>;
  data: Record<string, string>;
  files: Record<string, [string, Record<string, string>]>;
}

/** What the build's entry passes: the app's server module, and its static pages. */
export interface Worker {
  handler: Handler;
  app: { serving?: (platform: Platform) => void; checkSessions?: () => void };
  /** The static pages (none: an app without prerender()), each file's ETag (made at the build), and where the assets have them ("/_fk/static/"). */
  statics?: { manifest: Manifest; tags: Record<string, string>; at: string };
}

/** A session's Durable Object, by its id: what objectStore() reads and writes. */
const sessionOf = (id: string) => bound.FK_SESSIONS.get(bound.FK_SESSIONS.idFromName(id));
/** A room's Durable Object, by its path. */
const roomOf = (room: string) => bound.FK_ROOMS.get(bound.FK_ROOMS.idFromName(room));

/**
 * The static pages, sent from the assets after their middleware (they are
 * never served at their own URL: the build's run_worker_first sends that to
 * the app, which has no route for it). Cloudflare gives them their ETag.
 */
function staticPages({ manifest: m, tags, at }: NonNullable<Worker["statics"]>) {
  (globalThis as any)[Symbol.for("fk.static")] = {
    pages: new Map(Object.entries(m.pages)),
    data: new Map(Object.entries(m.data)),
    files: new Map(Object.entries(m.files)),
    async send(f: string, request: Request, own?: Record<string, string>) {
      const page = f.endsWith(".html");
      // a page and an endpoint's file: kept by the browser, asked again (a 304); a navigation's data: never kept
      const tagged = page || own !== undefined;
      const headers = new Headers(
        page
          ? { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" }
          : own !== undefined
            ? { "cache-control": "no-cache", ...own }
            : { "content-type": "application/json", "cache-control": "no-store" },
      );
      // (the tag the build made: the browser's copy is current, nothing fetched)
      const tag = tags[f];
      if (tagged && tag !== undefined) {
        headers.set("etag", tag);
        if (fresh(request, tag)) return new Response(null, { status: 304, headers });
      }
      const res = await bound.ASSETS.fetch(new Request(new URL(at + f, request.url)));
      // its fetch failed: that answer as it is, never with the page's tag (a browser would keep the error as the page)
      if (!res.ok) return new Response(res.body, { status: res.status, headers: { "cache-control": "no-store", "content-type": res.headers.get("content-type") ?? "text/plain" } });
      return new Response(res.body, { status: 200, headers });
    },
  };
}

/** The Worker's fetch, around the app's handler. */
export function worker({ handler, app, statics }: Worker) {
  if (statics !== undefined) staticPages(statics);
  const platform: Platform = {
    waitUntil,
    // (no disk: a call's files are in the Worker's memory)
    maxBody: "Cloudflare's 100 MB (its Free and Pro plans), its files held in the Worker's 128 MB of memory",
    env: env as unknown as Record<string, unknown>,
    // a handshake to its room's object, with what the connection keeps (encoded: a header holds bytes)
    upgrade(request, room, data, _socket, key) {
      const headers = new Headers(request.headers);
      headers.set("fk-socket", encodeURIComponent(JSON.stringify([key, data])));
      return roomOf(room).fetch(new Request(request.url, { headers }));
    },
    publish: (room, topic, message) => roomOf(room).publish(topic, message),
    sessions: {
      get: (id) => sessionOf(id).get(),
      set: (id, value, expires) => sessionOf(id).set(value, expires.getTime()),
      delete: (id) => sessionOf(id).delete(),
      replace: (id, was, value, expires) => sessionOf(id).replace(was, value, expires.getTime()),
    } satisfies SessionStore,
  };
  app.serving?.(platform);
  // sessions with the data in the cookie and no secret: the Worker fails as it starts (a deploy says so), not at the first sign-in
  app.checkSessions?.();
  return { fetch: (request: Request) => handler(request, platform) };
}

/** What a connection keeps through its object's sleep (2 kB at most): its data and its topics. */
interface Attachment {
  d: SocketData<any>;
  t: string[];
}

/** A connection as a socket's events get it, in its room's object. */
class Peer implements SocketPeer<any> {
  constructor(
    private room: { publish(topic: string, message: SocketSend, except?: WebSocket): void },
    readonly ws: CfSocket,
    readonly key: string,
    private a: Attachment,
  ) {}
  get data() {
    return this.a.d;
  }
  get topics() {
    return this.a.t;
  }
  send(message: SocketSend) {
    this.ws.send(message);
  }
  subscribe(topic: string) {
    if (this.a.t.includes(topic)) return;
    this.a.t.push(topic);
    this.save();
  }
  unsubscribe(topic: string) {
    const i = this.a.t.indexOf(topic);
    if (i === -1) return;
    this.a.t.splice(i, 1);
    this.save();
  }
  publish(topic: string, message: SocketSend) {
    this.room.publish(topic, message, this.ws);
  }
  close(code?: number, reason?: string) {
    this.ws.close(code, reason);
  }
  save() {
    try {
      this.ws.serializeAttachment(this.a);
    } catch (e) {
      throw new Error(`routes${this.key}: a connection keeps its data and its topics' names in 2 kB on Cloudflare, and they no longer fit (${this.a.t.length} topics): fewer topics, or shorter names`, { cause: e });
    }
  }
}

/** An event's error: logged, the connection kept (as on Bun). */
const report = (what: string, run: () => unknown) => {
  try {
    const r = run();
    if (r instanceof Promise) r.catch((e) => console.error(`fk: socket ${what}:`, e));
  } catch (e) {
    console.error(`fk: socket ${what}:`, e);
  }
};

/**
 * A socket's room: one Durable Object per path the browsers open
 * (`/chat/lobby/socket`), its connections hibernating between messages
 * (no duration billed while they sleep). Its topics are the room's.
 */
export function rooms(routes: RouteEntry[]) {
  // (a limit that is no size: an error as the Worker starts)
  socketLimits(routes);
  return class FkRoom extends DurableObject {
    /** each connection's peer, made again after a sleep from what it kept */
    peers = new WeakMap<WebSocket, Peer>();

    peer(ws: CfSocket): Peer {
      let p = this.peers.get(ws);
      if (p === undefined) this.peers.set(ws, (p = new Peer(this, ws, this.ctx.getTags(ws)[0]!, ws.deserializeAttachment() as Attachment)));
      return p;
    }

    async fetch(request: Request): Promise<Response> {
      const [key, data] = JSON.parse(decodeURIComponent(request.headers.get("fk-socket")!)) as [string, SocketData<any>];
      const socket = socketOf(routes, key);
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      // (the file's key as its tag: which socket's events it gets, after a sleep too)
      this.ctx.acceptWebSocket(server, [key]);
      const p = new Peer(this, server, key, { d: data, t: [] });
      p.save();
      this.peers.set(server, p);
      report("open", () => socket?.open?.(p));
      return new Response(null, { status: 101, webSocket: client } as ResponseInit);
    }

    webSocketMessage(ws: CfSocket, message: string | ArrayBuffer) {
      const p = this.peer(ws);
      const socket = socketOf(routes, p.key);
      if (socket !== undefined && pastSize(socket, message)) return p.close(...TOO_BIG);
      report("message", () => socket?.message?.(p, message));
    }

    webSocketClose(ws: CfSocket, code: number, reason: string) {
      const p = this.peer(ws);
      // (the close answered: the browser's handshake ends)
      try {
        ws.close(code, reason);
      } catch {}
      report("close", () => socketOf(routes, p.key)?.close?.(p, code, reason));
    }

    /** To every connection on `topic` (but `except`): publish() from the app (RPC), and a peer's publish. */
    publish(topic: string, message: SocketSend, except?: WebSocket) {
      for (const ws of this.ctx.getWebSockets()) {
        if (ws === except) continue;
        if (this.peer(ws).topics.includes(topic))
          try {
            ws.send(message);
          } catch {}
      }
    }
  };
}
/** A room's class, as the app's publish reaches it. */
type FkRoom = InstanceType<ReturnType<typeof rooms>>;

/**
 * A session (objectStore()): one Durable Object per session id, its data
 * and its expiry; an alarm deletes it when it expires.
 */
export class FkSession extends DurableObject {
  async get(): Promise<string | undefined> {
    const s = await this.ctx.storage.get<[string, number]>("s");
    return s !== undefined && s[1] > Date.now() ? s[0] : undefined;
  }
  async set(value: string, expires: number) {
    await this.ctx.storage.put("s", [value, expires]);
    await this.ctx.storage.setAlarm(expires);
  }
  /** set(), if what it keeps is still `was` (an object runs one event at a time while its storage is read and written). */
  async replace(was: string, value: string, expires: number): Promise<boolean> {
    if ((await this.get()) !== was) return false;
    await this.set(value, expires);
    return true;
  }
  async delete() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
