// fk dev's terminal (src/dev-log.ts): stacks read, source maps decoded, lines written.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browserError, decodeMappings, formatError, parseStack, requestLine } from "../src/dev-log";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

describe("fk dev's terminal lines", () => {
  test("a stack from Chrome, Bun or Firefox: its frames", () => {
    expect(parseStack("Error: x\n    at f (http://h/a.js:3:4)\n    at http://h/b.js:5:6")).toEqual([
      { fn: "f", file: "http://h/a.js", line: 3, column: 4 },
      { fn: "", file: "http://h/b.js", line: 5, column: 6 },
    ]);
    // Firefox's names for closures: the function they are in
    expect(parseStack('["routes/index.tsx"]</$$default/</<@http://h/a.js:1:2\n["../../src/dom.ts"]</onMount4/<@http://h/a.js:3:4').map((f) => f.fn)).toEqual(["$$default", "onMount4"]);
    expect(parseStack("f@http://h/a.js:3:4\n@http://h/b.js:5:6")).toEqual([
      { fn: "f", file: "http://h/a.js", line: 3, column: 4 },
      { fn: "", file: "http://h/b.js", line: 5, column: 6 },
    ]);
  });

  test("a source map's mappings: each segment's column, source, line and column, relative values summed", () => {
    // line 1: col 0 → source 0, 0:0; col 4 → 0:4. Line 2 (";"): col 0 → line 1, col 0 (deltas: the line +1, the column -4)
    expect(decodeMappings("AAAA,IAAI;AACJ")).toEqual([
      [
        [0, 0, 0, 0],
        [4, 0, 0, 4],
      ],
      [[0, 0, 1, 0]],
    ]);
    // a value of several digits (32 and over): 33 is "iC"
    expect(decodeMappings("iCAAA")[0]![0]![0]).toBe(33);
  });

  test("a request: what it was, its status, its time", () => {
    expect(plain(requestLine(new Request("http://localhost/posts/a?x=1"), 200, 3.21))).toBe("· GET /posts/a?x=1 200 3.2 ms");
    expect(plain(requestLine(new Request("http://localhost/posts/a/__fk/data.json"), 200, 12.4))).toBe("· GET /posts/a (data) 200 12 ms");
    expect(plain(requestLine(new Request("http://localhost/__fk/fn/routes%2Fa.ts%23save", { method: "POST" }), 500, 1))).toBe("· fn routes/a.ts#save 500 1.0 ms");
    expect(plain(requestLine(new Request("http://localhost/posts/a", { headers: { "x-fk-data": "2" } }), 200, 1))).toBe("· GET /posts/a (data) 200 1.0 ms");
    expect(plain(requestLine(new Request("http://localhost/chat/socket", { headers: { upgrade: "websocket" } }), 200, 1))).toBe("· WS /chat/socket 101 1.0 ms");
    // a handshake refused: as it is
    expect(plain(requestLine(new Request("http://localhost/chat/socket", { headers: { upgrade: "websocket" } }), 403, 1))).toBe("· GET /chat/socket 403 1.0 ms");
    expect(plain(requestLine(new Request("http://localhost/x"), 404, 150.4))).toBe("· GET /x 404 150 ms");
    // a bad % in a call's id: as it is, never the request's error (#240)
    expect(plain(requestLine(new Request("http://localhost/__fk/fn/%E0%A4", { method: "POST" }), 404, 1))).toBe("· fn %E0%A4 404 1.0 ms");
  });

  test("an error: the app's frames, the others counted", () => {
    const t = plain(
      formatError({
        kind: "request",
        title: "Server error",
        where: "GET /x",
        message: "no",
        file: "routes/x.tsx",
        line: 2,
        column: 3,
        frame: [{ n: 2, text: "  boom()", at: true }],
        stack: [
          { fn: "load", file: "routes/x.tsx", line: 2, column: 3, app: true },
          { fn: "", file: "/fk/src/routes.ts", line: 9, column: 1, app: false },
        ],
      }),
    );
    expect(t).toBe("✖ Server error · GET /x\n  no\n  routes/x.tsx:2:3\n  > 2 │   boom()\n  at load (routes/x.tsx:2:3)\n  … 1 more frame (fk's, packages', the runtime's)");
  });

  test("a browser's error: kind browser; a column past its line's end (the compiled code's: JSX, line 1's templates and pragma): the line kept, not the column", () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-log-"));
    try {
      writeFileSync(join(dir, "a.tsx"), 'export const load = () => { throw new Error("x"); };\nconst b = 1;\n');
      const frame = (line: number, column: number) => [{ fn: "load", file: "a.tsx", line, column, app: true }];
      const first = browserError("Browser error", "/a", "x", frame(1, 90), dir);
      expect(first).toMatchObject({ kind: "browser", file: "a.tsx", line: 1 });
      expect(first.column).toBeUndefined();
      expect(first.frame?.find((l) => l.at)?.n).toBe(1);
      // the terminal: the file and line, no ":undefined"
      expect(plain(formatError(first))).toContain("  a.tsx:1\n");
      const other = browserError("Browser error", "/a", "x", frame(2, 90), dir);
      expect(other).toMatchObject({ line: 2 });
      expect(other.column).toBeUndefined();
      // a line past the file's end: not the file's position at all
      const past = browserError("Browser error", "/a", "x", frame(9, 1), dir);
      expect(past.line).toBeUndefined();
      expect(past.frame).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
