// fk dev's terminal: what the app does and what fails, written for whoever
// reads the terminal (a person, an AI assistant that only sees it). Used by
// src/cli/dev.ts in fk dev only: nothing of it reaches a build.
//
// - devErrorOf: an error as fk dev's overlay shows it (fk's message, the
//   app's file and line, the code around it, the app's frames)
// - formatError: the same, as text for the terminal
// - SourceMaps: a browser's stack (the dev bundle's lines) mapped back to the
//   app's files, through the bundle's source map
// - browserLine / requestLine: what the browser logs, and each request
import { readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import type { DevError } from "./overlay";

type Frame = NonNullable<DevError["stack"]>[number];

/** A stack line: V8's and JavaScriptCore's (`at fn (file:1:2)`, `at file:1:2`), and Firefox's (`fn@file:1:2`). */
const V8_LINE = /^\s*at (?:(.*?) \()?(.+?):(\d+):(\d+)\)?$/;
const FIREFOX_LINE = /^\s*(.*?)@(.+?):(\d+):(\d+)$/;

/** The frames of a stack, in order: its function, file (a path or a URL), line and column. */
export function parseStack(stack: string): { fn: string; file: string; line: number; column: number }[] {
  const out: { fn: string; file: string; line: number; column: number }[] = [];
  for (const l of stack.split("\n")) {
    const v8 = V8_LINE.exec(l);
    const m = v8 ?? FIREFOX_LINE.exec(l);
    if (m === null) continue;
    // Firefox names a closure by where it is: `["routes/a.tsx"]</Page/<` is Page's
    const fn = v8 !== null ? (m[1] ?? "") : (m[1] ?? "").replace(/\["[^"]*"\]<\//g, "").replace(/[/<]+$/, "").replace(/\/<?/g, ".");
    out.push({ fn, file: m[2]!, line: Number(m[3]), column: Number(m[4]) });
  }
  return out;
}

/**
 * Sets `out`'s place to `at` (a file of the app), with the lines around it;
 * a position the file does not have (compiled JSX maps loosely): its file
 * only, never the wrong lines.
 */
function place(out: DevError, root: string, at: { file: string; line: number; column: number }) {
  out.file = relative(root, at.file);
  out.line = at.line;
  out.column = at.column;
  try {
    const lines = readFileSync(at.file, "utf8").split("\n");
    if (at.line > lines.length) {
      delete out.line;
      delete out.column;
      return;
    }
    // past the line's end: the compiled code's column (JSX compiled is longer; line 1 holds the
    // compiler's templates and pragma), the line the file's (fk keeps every line where it was)
    if (at.column > lines[at.line - 1]!.length + 1) delete out.column;
    const from = Math.max(1, at.line - 2);
    const to = Math.min(lines.length, at.line + 2);
    out.frame = [];
    for (let n = from; n <= to; n++) out.frame.push({ n, text: lines[n - 1]!.slice(0, 200), ...(n === at.line ? { at: true } : {}) });
  } catch {}
}

/**
 * An error as fk dev's overlay shows it: fk's message, the first frame in the
 * app's files with the lines around it, the stack with the app's frames
 * marked. A Bun build error (a save that does not parse) gives its own
 * position.
 */
export function devErrorOf(error: unknown, kind: DevError["kind"], where: string, root: string, isApp: (file: string) => boolean): DevError {
  const out: DevError = { kind, title: kind === "load" ? "The server's code failed to load" : "Server error", where, message: "" };
  // Bun's build errors: one (BuildMessage, ResolveMessage) or several (AggregateError)
  const first = (error as { errors?: unknown[] })?.errors?.[0] ?? error;
  const pos = (first as { position?: { file: string; line: number; column: number } } | null)?.position;
  if (error instanceof Error || (typeof error === "object" && error !== null && "message" in error)) {
    const e = error as Error;
    out.message = e.message || String(first);
    if (pos?.file) out.message = String((first as { message?: string }).message ?? out.message);
    const cause = (e as { cause?: unknown }).cause;
    if (cause !== undefined) out.cause = cause instanceof Error ? cause.message : String(cause);
  } else out.message = String(error);
  const stack: Frame[] = parseStack(error instanceof Error ? (error.stack ?? "") : "").map((f) => ({
    ...f,
    file: f.file.startsWith(root + sep) ? relative(root, f.file) : f.file,
    app: isApp(f.file),
  }));
  if (stack.length > 0) out.stack = stack;
  const app = stack.find((x) => x.app);
  const at = pos?.file ? { file: resolve(root, pos.file), line: pos.line, column: pos.column } : app === undefined ? null : { file: resolve(root, app.file), line: app.line, column: app.column };
  if (at !== null) place(out, root, at);
  return out;
}

/** An error the browser reported, its stack already mapped to the app's files: as devErrorOf's, for formatError. */
export function browserError(title: string, where: string, message: string, stack: Frame[], root: string): DevError {
  const out: DevError = { kind: "browser", title, where, message };
  if (stack.length > 0) out.stack = stack;
  const app = stack.find((x) => x.app);
  if (app !== undefined) place(out, root, { file: resolve(root, app.file), line: app.line, column: app.column });
  return out;
}

/**
 * Text from a request or a page, for the terminal: its control characters (an ESC that
 * would set the window's title, write the clipboard, clear the screen) shown escaped
 * (`\x1b`), never sent to the terminal; line breaks and tabs kept.
 */
export const safe = (s: string) =>
  s.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (c) => "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0"));

const RED = (s: string) => `\x1b[31m${s}\x1b[0m`;
const DIM = (s: string) => `\x1b[2m${s}\x1b[0m`;

/**
 * An error for the terminal, as the overlay has it: what and where (the
 * request), the message, the app's file and line with the code around it,
 * and the app's frames only (the others counted: fk's, a package's).
 */
export function formatError(e: DevError): string {
  // (each part safe: a message is often made from a URL's, a stack is a page's to write)
  const out = [`${RED("✖ " + safe(e.title))} · ${safe(e.where)}`, `  ${safe(e.message).split("\n").join("\n  ")}`];
  if (e.cause !== undefined) out.push(`  cause: ${safe(String(e.cause))}`);
  if (e.file !== undefined) out.push(`  ${safe(e.file)}${e.line !== undefined ? `:${e.line}${e.column !== undefined ? `:${e.column}` : ""}` : ""}`);
  if (e.frame !== undefined) {
    const w = String(e.frame[e.frame.length - 1]!.n).length;
    for (const l of e.frame) out.push(`  ${l.at ? RED(">") : " "} ${String(l.n).padStart(w)} │ ${safe(l.text)}`);
  }
  const stack = e.stack ?? [];
  const app = stack.filter((f) => f.app);
  for (const f of app.slice(0, 8)) out.push(`  at ${f.fn ? safe(f.fn) + " " : ""}(${safe(f.file)}:${f.line}:${f.column})`);
  const others = stack.length - Math.min(app.length, 8);
  if (others > 0) out.push(DIM(`  … ${others} more frame${others === 1 ? "" : "s"} (fk's, packages', the runtime's)`));
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Source maps: the dev bundle's lines back to the app's files
// ---------------------------------------------------------------------------

const B64 = new Map([..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"].map((c, i) => [c, i]));

/** A source map's mappings, decoded: per generated line, its segments [column, source, line, column] (0-based), by column. */
export function decodeMappings(mappings: string): number[][][] {
  const lines: number[][][] = [];
  let src = 0;
  let srcLine = 0;
  let srcCol = 0;
  for (const text of mappings.split(";")) {
    const segs: number[][] = [];
    let col = 0;
    for (const seg of text.split(",")) {
      if (seg === "") continue;
      const v: number[] = [];
      let n = 0;
      let shift = 0;
      for (const c of seg) {
        const d = B64.get(c);
        if (d === undefined) break;
        n += (d & 31) << shift;
        if (d & 32) shift += 5;
        else {
          v.push(n & 1 ? -(n >>> 1) : n >>> 1);
          n = 0;
          shift = 0;
        }
      }
      col += v[0]!;
      if (v.length >= 4) {
        src += v[1]!;
        srcLine += v[2]!;
        srcCol += v[3]!;
        segs.push([col, src, srcLine, srcCol]);
      }
    }
    lines.push(segs);
  }
  return lines;
}

interface Decoded {
  sources: string[];
  lines: number[][][];
}

/**
 * A browser's stack frames (URLs of the dev bundle) mapped to the files they
 * came from, through each bundle's source map (its `sourceMappingURL`),
 * fetched from fk dev's own server and kept for the bundles of the last saves.
 */
export class SourceMaps {
  private maps = new Map<string, Promise<Decoded | null>>();
  constructor(private origin: () => string) {}

  private load(path: string): Promise<Decoded | null> {
    let p = this.maps.get(path);
    if (p === undefined) {
      p = (async () => {
        try {
          const js = await (await fetch(this.origin() + path)).text();
          const url = /\/\/# sourceMappingURL=(\S+)\s*$/.exec(js)?.[1];
          if (url === undefined || url.startsWith("data:")) return null;
          const map = (await (await fetch(new URL(url, this.origin() + path))).json()) as { sources: string[]; mappings: string };
          return { sources: map.sources, lines: decodeMappings(map.mappings) };
        } catch {
          return null;
        }
      })();
      this.maps.set(path, p);
      // the bundles of the last few saves: a new save names new ones
      if (this.maps.size > 8) this.maps.delete(this.maps.keys().next().value!);
    }
    return p;
  }

  /** `frames` as the files they came from (a path for a file:// source), or as they are when they map to none. */
  async map(frames: { fn: string; file: string; line: number; column: number }[]) {
    return Promise.all(
      frames.map(async (f) => {
        let url: URL;
        try {
          url = new URL(f.file);
        } catch {
          return f;
        }
        if (url.protocol !== "http:" && url.protocol !== "https:") return f;
        const d = await this.load(url.pathname);
        const segs = d?.lines[f.line - 1];
        if (d == null || segs === undefined || segs.length === 0) return f;
        // the last segment at or before the column (both 0-based in the map)
        let s = segs[0]!;
        for (const x of segs) {
          if (x[0]! > f.column - 1) break;
          s = x;
        }
        const source = d.sources[s[1]!] ?? "";
        return { fn: f.fn, file: source.startsWith("file://") ? decodeURIComponent(new URL(source).pathname) : source, line: s[2]! + 1, column: s[3]! + 1 };
      }),
    );
  }
}

// ---------------------------------------------------------------------------
// What the browser logs, and each request
// ---------------------------------------------------------------------------

const LEVELS = ["log", "info", "warn", "error", "debug", "uncaught", "rejection", "caught"] as const;

/** What the page's relay sends (see src/dev/relay.ts). */
export interface BrowserLog {
  level: (typeof LEVELS)[number];
  /** console's arguments as text; for an uncaught error or a rejection, its message */
  args: string[];
  /** where it was logged (warn, error) or thrown */
  stack?: string;
  /** the page's path */
  page: string;
}

/** What a page sent as its log, or undefined when it is not one (with --host, anyone on the network may write it: its level goes to the terminal as it is). */
export function browserLog(text: string): BrowserLog | undefined {
  try {
    const l = JSON.parse(text) as BrowserLog;
    if (LEVELS.includes(l.level) && Array.isArray(l.args) && l.args.every((a) => typeof a === "string") && typeof l.page === "string" && (l.stack === undefined || typeof l.stack === "string")) return l;
  } catch {}
  return undefined;
}

/**
 * A console call from the browser, for the terminal: `[browser]` and its
 * level, its text; a warning's or an error's place in the app's files (its
 * first frame there) under it.
 */
export function browserLine(log: BrowserLog, at: Frame | undefined): string {
  const tag = log.level === "warn" ? "\x1b[33m[browser] warn\x1b[0m" : log.level === "error" ? RED("[browser] error") : `[browser]${log.level === "log" ? "" : " " + log.level}`;
  const text = safe(log.args.join(" "));
  return `${tag} ${text}${at !== undefined ? `\n  at ${safe(at.file)}:${at.line}:${at.column}` : ""}`;
}

/** A URL's part as it reads, its %XX decoded; one with a bad % as it is (a line, never the request's error). */
const readable = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * A request, for the terminal: its method and path, what it was (a page, a
 * navigation's data, a server function's call, a socket's handshake), its
 * status and the time to its first byte. Colored by status.
 */
export function requestLine(request: Request, status: number, ms: number): string {
  const url = new URL(request.url);
  const fn = url.pathname.match(/\/__fk\/fn\/(.+)$/)?.[1];
  // (a navigation's data: its .json URL, or the page's with the route's id in x-fk-data)
  const data = url.pathname.match(/^(.*?)\/__fk\/[\w-]+\.json$/)?.[1] ?? (request.headers.has("x-fk-data") ? url.pathname : undefined);
  // a socket's handshake: Bun answers it (101), not the Response fk gives back
  const socket = request.headers.get("upgrade")?.toLowerCase() === "websocket" && status < 300;
  if (socket) status = 101;
  const what = safe(socket
    ? `WS ${url.pathname}`
    : fn !== undefined
      ? `fn ${readable(fn)}`
      : data !== undefined
        ? `${request.method} ${data || "/"} (data)`
        : `${request.method} ${url.pathname}${url.search}`);
  const code = String(status);
  const colored = status >= 500 ? RED(code) : status >= 400 ? `\x1b[33m${code}\x1b[0m` : code;
  return `${DIM("·")} ${what} ${colored} ${DIM(`${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`)}`;
}
