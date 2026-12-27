// What a socket file's connections may send, and keep waiting (its maxSize and maxQueue). Apart from
// sockets.ts: a server's own side (src/platform/, fk dev) reads them without the rest of fk/routes.
import type { RouteModule, Socket, SocketMessage } from "./types";

const DEFAULT = 1024 * 1024;

/** A socket's limits, in bytes, their defaults for those it does not give. */
export const limitsOf = (s: Socket<any>) => ({ size: s.maxSize ?? DEFAULT, queue: s.maxQueue ?? DEFAULT });

/** The largest of the app's sockets' limits: a server has one of each for all of them. A limit that is no size is an error, as the server starts. */
export function socketLimits(routes: readonly { kind: string; dir: string[]; seg: string; mod?: unknown }[]): { size: number; queue: number } {
  const most = { size: 0, queue: 0 };
  for (const e of routes) {
    const s = e.kind === "endpoint" ? (e.mod as RouteModule).socket : undefined;
    if (s === undefined) continue;
    for (const k of ["maxSize", "maxQueue"] as const)
      if (s[k] !== undefined && !(Number.isInteger(s[k]) && s[k]! > 0)) throw new Error(`routes/${[...e.dir, e.seg].filter(Boolean).join("/")}: socket.${k}: fk expected bytes (a whole number above 0: 1024 * 1024 for 1 MB), and found ${s[k]}`);
    const l = limitsOf(s);
    most.size = Math.max(most.size, l.size);
    most.queue = Math.max(most.queue, l.queue);
  }
  return { size: most.size || DEFAULT, queue: most.queue || DEFAULT };
}

/** Whether a message is past its socket's maxSize (a string of at most a third of it needs no count: a character is 3 bytes at most). */
export function pastSize(s: Socket<any>, message: SocketMessage): boolean {
  const { size } = limitsOf(s);
  if (typeof message !== "string") return message.byteLength > size;
  return message.length * 3 > size && new TextEncoder().encode(message).length > size;
}

/** The close of a connection whose message is past it (1009: RFC 6455's "message too big"). */
export const TOO_BIG = [1009, "message too big"] as const;
